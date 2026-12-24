// Disposable local acceptance DB only: no import from any application, no production schema or client.
import {DatabaseSync} from 'node:sqlite';
import {randomUUID} from 'node:crypto';
import {snapshot,requestFor,verifyRead,providerId} from './contract.mjs';
const DAY=24*60*60*1000;
const done=s=>s==='SUCCEEDED'||s==='CANCELED'||s==='REVIEW';
export class RehearsalJournal{
 constructor(file,clock=Date.now,shopId='42'){
  this.shopId=shopId;
  this.db=new DatabaseSync(file);this.clock=clock;
  this.db.exec(`PRAGMA foreign_keys=ON;PRAGMA busy_timeout=1000;
   CREATE TABLE IF NOT EXISTS gate(id INTEGER PRIMARY KEY CHECK(id=1), paused INTEGER NOT NULL CHECK(paused IN (0,1)));
   INSERT OR IGNORE INTO gate VALUES(1,1);
   CREATE TABLE IF NOT EXISTS quotes(id TEXT PRIMARY KEY NOT NULL, payload TEXT NOT NULL);
   CREATE TRIGGER IF NOT EXISTS fixed_quote BEFORE UPDATE ON quotes BEGIN SELECT RAISE(ABORT,'immutable quote');END;
   CREATE TABLE IF NOT EXISTS operations(key TEXT PRIMARY KEY NOT NULL,order_id TEXT NOT NULL REFERENCES quotes(id),
    kind TEXT NOT NULL CHECK(kind IN ('payment','refund')),created_at INTEGER NOT NULL,provider_id TEXT UNIQUE,
    state TEXT NOT NULL CHECK(state IN ('OPEN','PENDING','SUCCEEDED','CANCELED','REVIEW','LATE_SUCCESS')),
    UNIQUE(order_id,kind));
   CREATE TRIGGER IF NOT EXISTS fixed_operation BEFORE UPDATE OF key,order_id,kind,created_at ON operations
    BEGIN SELECT RAISE(ABORT,'immutable operation');END;`);
 }
 close(){this.db.close()}
 pause(value){this.db.prepare('UPDATE gate SET paused=? WHERE id=1').run(value?1:0);}
 assertOpen(){if(this.db.prepare('SELECT paused FROM gate WHERE id=1').get().paused)throw Error('storefront paused');}
 atomic(f){this.db.exec('BEGIN IMMEDIATE');try{const result=f();this.db.exec('COMMIT');return result;}catch(e){this.db.exec('ROLLBACK');throw e;}}
 quote(id){const r=this.db.prepare('SELECT payload FROM quotes WHERE id=?').get(id);if(!r)throw Error('unknown quote');return JSON.parse(r.payload);}
 get(id,kind){return this.db.prepare('SELECT * FROM operations WHERE order_id=? AND kind=?').get(id,kind);}
 reserve(order,plan){
  const q=snapshot(order,plan),json=JSON.stringify(q);
  return this.atomic(()=>{
   this.assertOpen();
   const old=this.db.prepare('SELECT payload FROM quotes WHERE id=?').get(q.orderId);
   if(old&&old.payload!==json)throw Error('quote changed');
   if(!old){if(this.clock()>=q.expiresAt)throw Error('reserve expired');this.db.prepare('INSERT INTO quotes VALUES(?,?)').run(q.orderId,json);}
   return q;
  });
 }
 start(orderId,kind){
  if(kind!=='payment'&&kind!=='refund')throw Error('operation kind');
  return this.atomic(()=>{
   const q=this.quote(orderId),old=this.get(orderId,kind);
   if(old)return old;
   this.assertOpen();
   if(kind==='payment'&&this.clock()>=q.expiresAt)throw Error('reserve expired');
   if(kind==='refund'&&!['SUCCEEDED','LATE_SUCCESS'].includes(this.get(orderId,'payment')?.state))throw Error('no verified payment');
   this.db.prepare("INSERT INTO operations(key,order_id,kind,created_at,state) VALUES(?,?,?,?,'OPEN')").run(randomUUID(),orderId,kind,this.clock());
   return this.get(orderId,kind);
  });
 }
 mark(key,state){this.db.prepare('UPDATE operations SET state=? WHERE key=?').run(state,key);}
 async advance(orderId,kind,fixture){
  // The default suite uses an in-memory peer; the isolated operator entry point supplies an attested test shop.
  let op=this.start(orderId,kind);
  if(done(op.state)||op.state==='LATE_SUCCESS')return op;
  const quote=this.quote(orderId),paymentId=this.get(orderId,'payment')?.provider_id;
  if(!op.provider_id){
   this.assertOpen();
   // An unknown ID must NEVER be recreated after the provider's idempotence window or an expired hold.
   const now=this.clock();
   if(now<op.created_at||now-op.created_at>=DAY||kind==='payment'&&now>=quote.expiresAt){
    return this.atomic(()=>{const fresh=this.get(orderId,kind);if(!fresh.provider_id&&!done(fresh.state))this.mark(fresh.key,'REVIEW');return this.get(orderId,kind);});
   }
   const reply=await fixture.exchange(requestFor(op,quote,paymentId));
   const hint=providerId(reply?.id);
   op=this.atomic(()=>{
    const fresh=this.get(orderId,kind);
    if(done(fresh.state)||fresh.state==='LATE_SUCCESS')return fresh;
    const other=this.db.prepare('SELECT key FROM operations WHERE provider_id=?').get(hint);
    if(other&&other.key!==fresh.key||fresh.provider_id&&fresh.provider_id!==hint){this.mark(op.key,'REVIEW');return this.get(orderId,kind);}
    if(!fresh.provider_id&&!done(fresh.state))this.db.prepare('UPDATE operations SET provider_id=? WHERE key=?').run(hint,op.key);
    return this.get(orderId,kind);
   });
   if(done(op.state)||op.state==='LATE_SUCCESS')return op;
  }
  // An incoming event is only a wake-up. Never consume a callback's status/amount as evidence.
  const body=await fixture.exchange({method:'GET',path:'/v3/'+(kind==='payment'?'payments/':'refunds/')+providerId(op.provider_id)});
  return this.applyRead(orderId,kind,op.provider_id,body,false);
 }
 // A notification may supply the locator of a creation whose HTTP response was lost.
 // A hint cannot create an attempt, confirm an amount, change a bound ID, or poison a valid attempt.
 async reconcileHint(orderId,kind,hint,fixture){
  const op=this.get(orderId,kind);
  if(!op)throw Error('unknown operation');
  providerId(hint);
  if(op.provider_id&&op.provider_id!==hint)throw Error('foreign hint');
  // A lost POST can have succeeded after the local retry window. A verified locator can
  // recover an UNBOUND review record, never retry POST or override a bound conflict.
  if((done(op.state)||op.state==='LATE_SUCCESS')&&!(op.state==='REVIEW'&&!op.provider_id))return op;
  const body=await fixture.exchange({method:'GET',path:'/v3/'+(kind==='payment'?'payments/':'refunds/')+hint});
  return this.applyRead(orderId,kind,hint,body,true);
 }
 applyRead(orderId,kind,id,body,hintOnly){
  return this.atomic(()=>{
   const fresh=this.get(orderId,kind);
   if((done(fresh.state)||fresh.state==='LATE_SUCCESS')&&!(hintOnly&&fresh.state==='REVIEW'&&!fresh.provider_id))return fresh;
   const q=this.quote(orderId);
   if(fresh.provider_id&&fresh.provider_id!==id)throw Error('foreign hint');
   let next;try{
    next=verifyRead({...fresh,provider_id:id},q,this.shopId,body,this.get(orderId,'payment')?.provider_id);
   }catch(e){if(hintOnly)throw e;this.mark(fresh.key,'REVIEW');return this.get(orderId,kind);}
   if(!fresh.provider_id){
    const used=this.db.prepare('SELECT key FROM operations WHERE provider_id=?').get(id);if(used)throw Error('foreign hint');
    this.db.prepare('UPDATE operations SET provider_id=? WHERE key=?').run(id,fresh.key);
   }
   if(next==='SUCCEEDED'&&kind==='payment'&&this.clock()>=q.expiresAt)next='LATE_SUCCESS';
   this.mark(fresh.key,next);
   return this.get(orderId,kind);
  });
 }
}
