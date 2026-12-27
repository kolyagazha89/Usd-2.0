// Offline contract bench, NOT imported by Nest, operator UI or a provider client.
// No HTTP client, credentials, worker or external side effect. Input is synthetic or this bench refuses to run.
import {DatabaseSync} from 'node:sqlite';
import {isDeepStrictEqual} from 'node:util';
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(v);
const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const track=v=>typeof v==='string'&&/^\d{5,24}$/.test(v);
const positive=(v,max=2147483647)=>Number.isSafeInteger(v)&&v>0&&v<=max;
const exact=(yes,msg)=>{if(!yes)throw Error(msg);};
const clean=x=>x&&typeof x==='object'&&!Array.isArray(x)&&!('error' in x)&&(!('errors' in x)||Array.isArray(x.errors)&&!x.errors.length);
function basket(lines){
 exact(Array.isArray(lines)&&lines.length>0&&lines.length<=100,'Item composition unavailable');
 const map=new Map();
 for(const x of lines){
  exact(id(x?.sku)&&positive(x.qty,25)&&!map.has(x.sku),'Invalid or duplicate SKU');
  map.set(x.sku,x.qty);
 }
 return [...map.entries()].sort(([a],[b])=>a<b?-1:1);
}
// Three independent line sets: paid goods, physically handed-over goods, and the buyer's request.
// Tracking DELIVERED alone cannot decide this: CDEK can report delivery on a partial purchase.
function fullOrder(source){
 const {orderId,paid,carrier,handover,claim,agreement}=source??{};
 exact(source?.scope==='LOCAL_SYNTHETIC'&&id(orderId)&&id(paid?.attempt)&&paid.orderId===orderId&&paid.state==='VERIFIED_TEST_PAID','Not an independently verified synthetic paid order');
 exact(carrier?.orderId===orderId&&uuid(carrier.uuid)&&track(carrier.number)&&carrier.direct===true&&
  carrier.status==='DELIVERED'&&carrier.partial===false&&carrier.cancellation==='NONE'&&
  Number.isSafeInteger(carrier.at)&&carrier.at>0&&carrier.at<=Date.now(),'Missing unambiguous original delivery');
 exact(id(handover?.document)&&handover.orderId===orderId&&handover.original===carrier.uuid&&
  handover.kind==='ISSUED_TO_CUSTOMER'&&Number.isSafeInteger(handover.at)&&handover.at>0&&handover.at<=Date.now(),'Physical handover evidence required independently of carrier');
 exact(id(claim?.id)&&claim.orderId===orderId&&claim.paidAttempt===paid.attempt,'Unbound return request');
 exact(agreement?.scope==='CDEK_TEST_RETURN_TARIFF'&&positive(agreement.code),'Missing agreed reverse tariff');
 const paidItems=basket(paid.items);
 exact(isDeepStrictEqual(basket(handover.items),paidItems),'Not all purchased goods physically handed over');
 exact(isDeepStrictEqual(basket(claim.items),paidItems),'Partial return requires a different CDEK operation');
 return {orderId,sourceId:carrier.uuid,tracking:carrier.number,payment:paid.attempt,
  handover:handover.document,claim:claim.id,tariff:agreement.code,items:paidItems,originalDeliveredAt:carrier.at,handedOverAt:handover.at};
}
function packItems(pkgs){
 exact(Array.isArray(pkgs)&&pkgs.length&&pkgs.length<=100,'Reverse parcel composition unavailable');
 const totals=new Map(),numbers=new Set();
 for(const p of pkgs){
  exact(id(p?.number)&&!numbers.has(p.number)&&Array.isArray(p.items)&&p.items.length&&p.items.length<=100,'Invalid reverse parcel');
  numbers.add(p.number);
  for(const x of p.items){
   exact(id(x?.ware_key)&&positive(x.amount,25),'Invalid reverse parcel item');
   totals.set(x.ware_key,(totals.get(x.ware_key)??0)+x.amount);
  }
 }
 return basket([...totals].map(([sku,qty])=>({sku,qty})));
}
/** Consumer supplies an independently read specimen (never an unverified webhook/callback).
 * Strict local acceptance profile: do NOT assume a real contract returns these optional relations/history.
 * A missing link is an inconclusive observation, not an instruction to resend. */
function verifyLinkedCandidate(s,candidate,r){
 exact(uuid(candidate)&&candidate!==s.sourceId&&clean(r)&&clean(r.entity),'Invalid reverse candidate');
 const e=r.entity,rels=r.related_entities;
 exact(e.uuid===candidate&&track(e.cdek_number)&&e.cdek_number!==s.tracking&&e.is_client_return===true&&
  e.is_reverse===false&&e.is_return===false&&e.tariff_code===s.tariff,'Unbound reverse direction/tariff/identity');
 exact(Array.isArray(rels)&&rels.length<=100,'Missing direct-order relationship');
 const direct=rels.filter(x=>x?.type==='client_direct_order');
 exact(direct.length===1&&direct[0].uuid===s.sourceId&&direct[0].cdek_number===s.tracking,'Unbound original order');
 exact(isDeepStrictEqual(packItems(e.packages),s.items),'Reverse basket mismatch');
 return {uuid:e.uuid,number:e.cdek_number};
}
export class CdekCustomerReturnBench{
 constructor(file){
  this.db=new DatabaseSync(file);
  this.db.exec(`PRAGMA busy_timeout=1000;
   CREATE TABLE IF NOT EXISTS reverse_intent(order_id TEXT PRIMARY KEY, source_uuid TEXT UNIQUE NOT NULL, claim_id TEXT UNIQUE NOT NULL,
    snapshot TEXT NOT NULL, submitted INTEGER NOT NULL DEFAULT 0 CHECK(submitted IN(0,1)),
    ack_id TEXT, ack_request TEXT, linked_uuid TEXT UNIQUE, linked_track TEXT UNIQUE,
    CHECK((ack_id IS NULL)=(ack_request IS NULL)),CHECK((linked_uuid IS NULL)=(linked_track IS NULL)),
    CHECK(ack_id IS NULL OR submitted=1),CHECK(linked_uuid IS NULL OR linked_uuid=ack_id));
   CREATE UNIQUE INDEX IF NOT EXISTS reverse_ack_entity ON reverse_intent(ack_id) WHERE ack_id IS NOT NULL;
   CREATE UNIQUE INDEX IF NOT EXISTS reverse_ack_request ON reverse_intent(ack_request) WHERE ack_request IS NOT NULL;
   CREATE UNIQUE INDEX IF NOT EXISTS reverse_direct_track ON reverse_intent(json_extract(snapshot,'$.tracking'));
   CREATE TRIGGER IF NOT EXISTS reverse_disjoint_insert BEFORE INSERT ON reverse_intent
   WHEN EXISTS(SELECT 1 FROM reverse_intent WHERE ack_id=NEW.source_uuid OR linked_track=json_extract(NEW.snapshot,'$.tracking'))
   BEGIN SELECT RAISE(ABORT,'original carrier identity already attributed to a reverse order'); END;
   CREATE TRIGGER IF NOT EXISTS reverse_disjoint_ack BEFORE UPDATE OF ack_id,linked_uuid,linked_track ON reverse_intent
   WHEN EXISTS(SELECT 1 FROM reverse_intent WHERE source_uuid=NEW.ack_id OR json_extract(snapshot,'$.tracking')=NEW.linked_track)
   BEGIN SELECT RAISE(ABORT,'reverse carrier identity already attributed to an original order'); END;
   CREATE TRIGGER IF NOT EXISTS reverse_frozen BEFORE UPDATE ON reverse_intent
   WHEN NEW.order_id<>OLD.order_id OR NEW.source_uuid<>OLD.source_uuid OR NEW.claim_id<>OLD.claim_id OR NEW.snapshot<>OLD.snapshot
    OR NEW.submitted<OLD.submitted OR (OLD.ack_id IS NOT NULL AND (NEW.ack_id IS NOT OLD.ack_id OR NEW.ack_request IS NOT OLD.ack_request))
    OR (OLD.linked_uuid IS NOT NULL AND (NEW.linked_uuid IS NOT OLD.linked_uuid OR NEW.linked_track IS NOT OLD.linked_track))
   BEGIN SELECT RAISE(ABORT,'immutable CDEK return attribution'); END;
   CREATE TRIGGER IF NOT EXISTS reverse_nodelete BEFORE DELETE ON reverse_intent BEGIN SELECT RAISE(ABORT,'immutable CDEK return intent');END;`);
 }
 close(){this.db.close();}
 atomic(fn){this.db.exec('BEGIN IMMEDIATE');try{const x=fn();this.db.exec('COMMIT');return x;}catch(e){this.db.exec('ROLLBACK');throw e;}}
 row(id){return this.db.prepare('SELECT * FROM reverse_intent WHERE order_id=?').get(id);}
 prepare(source){
  const s=fullOrder(source),value=JSON.stringify(s);
  return this.atomic(()=>{const old=this.row(s.orderId);
   if(old)exact(old.snapshot===value,'Local return intent differs');
   else this.db.prepare('INSERT INTO reverse_intent(order_id,source_uuid,claim_id,snapshot) VALUES(?,?,?,?)').run(s.orderId,s.sourceId,s.claim,value);
   const state=old?.linked_uuid?'LINK_CONFIRMED_IN_FIXTURE':old?.ack_id?'ACKNOWLEDGED_ONLY':old?.submitted?'READ_ONLY_RECOVERY':'PREPARED';
   return {state,orderId:s.orderId,items:s.items};
  });
 }
 // At most one command for the in-memory simulator. Database claim precedes delivery of the command.
 // A crash between those instructions is intentionally not retried.
 takeMockCommand(orderId){
  return this.atomic(()=>{const r=this.row(orderId);exact(r,'No local return intent');
   if(r.submitted)return {state:'READ_ONLY_RECOVERY'};
   this.db.prepare('UPDATE reverse_intent SET submitted=1 WHERE order_id=?').run(orderId);
   const s=JSON.parse(r.snapshot);
   return {state:'FOR_MOCK_ONLY',method:'POST',path:'/v2/orders/'+s.sourceId+'/clientReturn',body:{tariff_code:s.tariff}};
  });
 }
 recordAck(orderId,status,r){
  return this.atomic(()=>{const a=this.row(orderId);exact(a?.submitted,'No submitted local intent');
   exact(status===202&&clean(r)&&clean(r.entity)&&uuid(r.entity.uuid)&&r.entity.uuid!==a.source_uuid&&
    Array.isArray(r.requests)&&r.requests.length===1&&clean(r.requests[0])&&uuid(r.requests[0].request_uuid)&&
    r.requests[0].type==='CREATE'&&['ACCEPTED','WAITING','SUCCESSFUL'].includes(r.requests[0].state),'Unconfirmed or ambiguous ACK');
   const [key,req]=[r.entity.uuid,r.requests[0].request_uuid];exact(!a.ack_id||a.ack_id===key&&a.ack_request===req,'Conflicting ACK');
   this.db.prepare('UPDATE reverse_intent SET ack_id=?,ack_request=? WHERE order_id=?').run(key,req,orderId);
   return {state:'ACKNOWLEDGED_ONLY'};
  });
 }
 observeRead(orderId,candidate,specimen){
  return this.atomic(()=>{const a=this.row(orderId);exact(a?.submitted,'No submitted local intent');
   const s=JSON.parse(a.snapshot),v=verifyLinkedCandidate(s,candidate,specimen);
   const history=specimen.requests;
   exact(Array.isArray(history)&&history.length>0&&history.length<=100&&history.every(x=>clean(x)&&uuid(x.request_uuid))&&
    new Set(history.map(x=>x.request_uuid)).size===history.length,'Ambiguous provider request history');
   const reads=history.filter(x=>x.type==='GET');
   exact(reads.length>0&&reads.every(x=>x.state==='SUCCESSFUL'),'Independent GET was not confirmed');
   // tariff+composition+parent alone cannot distinguish our lost POST from a matching manual cabinet order.
   if(!a.ack_id)return {state:'MATCHED_PARENT_AUTHORSHIP_UNPROVEN',resend:false};
   exact(a.ack_id===v.uuid,'Foreign return identifier');
   const ack=history.filter(x=>x.request_uuid===a.ack_request);
   exact(ack.length===1&&ack[0].type==='CREATE'&&ack[0].state==='SUCCESSFUL','No independent confirmation of the acknowledged request');
   if(a.linked_uuid)exact(a.linked_uuid===v.uuid&&a.linked_track===v.number,'Reverse tracking number changed');
   this.db.prepare('UPDATE reverse_intent SET linked_uuid=?,linked_track=? WHERE order_id=?').run(v.uuid,v.number,orderId);
   return {state:'LINK_CONFIRMED_IN_FIXTURE',warehouseReceived:false,refundIssued:false,resend:false};
  });
 }
}
