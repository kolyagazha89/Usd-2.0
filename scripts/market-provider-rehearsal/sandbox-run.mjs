// Run only on an isolated operator machine with a verified test shop. No production app/DB imports.
import {randomUUID} from 'node:crypto';
import {closeSync,constants as fs,openSync,lstatSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {RehearsalJournal} from './journal.mjs';
import {testShop,confirmationLink} from './sandbox-provider.mjs';
import {verifyRead} from './contract.mjs';
const fail=message=>{throw Error(message);};
function initOrOpen(dir,init){
 // Require the operator to provide an empty/private directory. Do not open an existing untrusted DB as our journal.
 const base=resolve(dir),st=lstatSync(base);if(!st.isDirectory()||st.uid!==process.getuid()||(st.mode&0o077)!==0)fail('use a private directory owned by this user (mode 0700)');
 const file=join(base,'usd-yookassa-test-v1.sqlite');
 if(init){const fd=openSync(file,fs.O_CREAT|fs.O_EXCL|fs.O_WRONLY|fs.O_NOFOLLOW,0o600);closeSync(fd);}
 const f=lstatSync(file);if(!f.isFile()||f.nlink!==1||f.uid!==process.getuid()||(f.mode&0o077)!==0)fail('private journal required');return file;
}
function initialize(j,policy){
 const orderId=randomUUID();const order={id:orderId,warehouseId:'TEST-ONLY',state:'HELD',currency:'RUB',totalMinor:15000,expiresAt:j.clock()+2*3600000,lines:[{skuId:'DEMO-STICKER',unitMinor:7500,qty:2}]};
 const plan={orderId,warehouseId:order.warehouseId,method:'PICKUP',locationLabel:'Тестовый склад',feeMinor:0,version:1,goodsMinor:15000,totalMinor:15000,currency:'RUB'};
 j.pause(false);j.reserve(order,plan);
 j.db.exec('CREATE TABLE sandbox_run (id INTEGER PRIMARY KEY CHECK(id=1),order_id TEXT NOT NULL REFERENCES quotes(id),policy TEXT NOT NULL)');
 j.db.prepare('INSERT INTO sandbox_run VALUES(1,?,?)').run(orderId,JSON.stringify(policy));return orderId;
}
async function verified(j,shop,cfg,orderId,kind){
 const op=j.get(orderId,kind);if(!op)return {operation:'NOT_STARTED'};
 if(!op.provider_id)return {operation:op.state,requiresReconciliation:true};
 const q=j.quote(orderId),pid=j.get(orderId,'payment')?.provider_id;
 const object=await shop.exchange({method:'GET',path:`/v3/${kind==='payment'?'payments':'refunds'}/${op.provider_id}`});
 const state=verifyRead(op,q,cfg.shopId,object,pid);
 if((op.state==='SUCCEEDED'||op.state==='LATE_SUCCESS')&&state!=='SUCCEEDED'||op.state==='CANCELED'&&state!=='CANCELED'||op.state==='REVIEW')return {operation:'REVIEW'};
 // A webhook/body cannot attest fiscalization or mark fulfillment. Only this authenticated GET and independent receipt list count.
 const result={operation:state==='SUCCEEDED'&&kind==='payment'&&(op.state==='LATE_SUCCESS'||op.state!=='SUCCEEDED'&&j.clock()>=q.expiresAt)?'LATE_SUCCESS':state};
 if(state==='SUCCEEDED')result.receipt=await shop.receipts(kind,op.provider_id,pid,q);
 if(kind==='payment'&&state==='PENDING'){const link=confirmationLink(object);if(link)result.testCheckoutUrl=link;}
 return result;
}
const verbs=new Set(['preflight','init','pay','refund','status','recover-payment','recover-refund']);
export async function run(cmd,dir,hint,env,fetchImpl,clock=Date.now){
 if(!verbs.has(cmd)||cmd!=='preflight'&&!dir||cmd.startsWith('recover-')!==Boolean(hint))fail('usage: sandbox-run.mjs preflight | (init|pay|refund|status) PRIVATE_DIR | recover-(payment|refund) PRIVATE_DIR PROVIDER_ID');
 if(env.USD_SYNTHETIC_CANDIDATE!=='true'||env.NODE_ENV==='production'||env.USD_VENUE_LAN_MODE==='true')fail('requires isolated synthetic environment');
 const cfg={shopId:env.USD_YK_TEST_SHOP_ID,key:env.USD_YK_TEST_SECRET,vat:Number(env.USD_YK_TEST_VAT),tax:Number(env.USD_YK_TEST_TAX_SYSTEM),email:env.USD_YK_TEST_RECEIPT_EMAIL};
 const shop=testShop(cfg,fetchImpl);await shop.attest();if(cmd==='preflight')return {shop:cfg.shopId,test:true,fiscalization:true};
 const j=new RehearsalJournal(initOrOpen(dir,cmd==='init'),clock,cfg.shopId);
 try{
  const policy={shopId:cfg.shopId,vat:cfg.vat,tax:cfg.tax,email:cfg.email,wire:1};
  if(cmd==='init')return {orderId:initialize(j,policy),state:'LOCAL_SYNTHETIC_HOLD'};
  const saved=j.db.prepare('SELECT * FROM sandbox_run WHERE id=1').get();if(saved?.policy!==JSON.stringify(policy))fail('shop or fiscal settings differ from immutable journal');
  const id=saved.order_id,q=j.quote(id),peer=shop.forQuote(q);
  if(cmd==='pay')await j.advance(id,'payment',peer);
  if(cmd==='refund'){
   const p=j.get(id,'payment');if(!p?.provider_id)fail('no verified payment');
   await j.reconcileHint(id,'payment',p.provider_id,peer);const v=await verified(j,shop,cfg,id,'payment');
   if(!['LATE_SUCCESS','SUCCEEDED'].includes(v.operation)||v.receipt!=='REGISTERED')fail('verified test payment and registered receipt required');
   await j.advance(id,'refund',peer);
  }
  if(cmd.startsWith('recover-'))await j.reconcileHint(id,cmd.slice(8),hint,peer);
  // status never creates an operation nor retries a POST, even after losing its response.
  if(cmd==='status')for(const kind of ['payment','refund']){const op=j.get(id,kind);if(op?.provider_id)await j.reconcileHint(id,kind,op.provider_id,peer);}
  return {orderId:id,payment:await verified(j,shop,cfg,id,'payment'),refund:await verified(j,shop,cfg,id,'refund')};
 }finally{j.close();}
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 run(process.argv[2],process.argv[3],process.argv[4],process.env).then(result=>console.log(JSON.stringify(result,null,2))).catch(error=>{console.error(error.message);process.exitCode=1;});
}
