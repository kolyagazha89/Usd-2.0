import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';import {tmpdir} from 'node:os';
import {CdekCustomerReturnBench as Bench} from './cdek-customer-return.mjs';
const direct='a610630c-8e67-4314-a1cf-2d532c587244',reverse='f29709db-fc72-4d4f-9408-58778b3ada3a',req='25a8e8f7-b2ba-483e-932c-c21322a5e797';
const items=[{sku:'BLACK-L',qty:1},{sku:'RED-M',qty:2}];
const source=()=>structuredClone({scope:'LOCAL_SYNTHETIC',orderId:'TEST-1',paid:{orderId:'TEST-1',attempt:'paid-test',state:'VERIFIED_TEST_PAID',items},carrier:{orderId:'TEST-1',uuid:direct,number:'123456789',direct:true,status:'DELIVERED',partial:false,cancellation:'NONE',at:10},
 handover:{document:'issued-test',orderId:'TEST-1',original:direct,kind:'ISSUED_TO_CUSTOMER',at:10,items},claim:{id:'claim-test',paidAttempt:'paid-test',orderId:'TEST-1',items},agreement:{scope:'CDEK_TEST_RETURN_TARIFF',code:999}});
const ack=()=>({entity:{uuid:reverse},requests:[{request_uuid:req,type:'CREATE',state:'ACCEPTED'}]});
const read=()=>({entity:{uuid:reverse,cdek_number:'987654321',is_client_return:true,is_return:false,is_reverse:false,tariff_code:999,
 packages:[{number:'NEW-1',items:[{ware_key:'BLACK-L',amount:1},{ware_key:'RED-M',amount:1}]},{number:'NEW-2',items:[{ware_key:'RED-M',amount:1}]}]},
 related_entities:[{type:'client_direct_order',uuid:direct,cdek_number:'123456789'}],requests:[{request_uuid:req,type:'CREATE',state:'SUCCESSFUL'},{request_uuid:'adde7a00-0e91-43a6-861a-f29c3e87c3d6',type:'GET',state:'SUCCESSFUL'}]});
function setup(){const dir=mkdtempSync(join(tmpdir(),'usd-cdek-contract-')),p=join(dir,'journal.db');let db=new Bench(p);
 return {get db(){return db;},restart(){db.close();db=new Bench(p);},second(){return new Bench(p);},done(){db.close();rmSync(dir,{recursive:true});}};}
test('complete matched purchase only: standalone package plan, durable exactly-once mock envelope; independent GET attribution, no warehouse/refund',()=>{
 const t=setup();try{
  const o=source();assert.equal(t.db.prepare(o).state,'PREPARED');const two=t.second();
  try{const cmds=[t.db.takeMockCommand('TEST-1'),two.takeMockCommand('TEST-1')];
   assert.deepEqual(cmds[0],{state:'FOR_MOCK_ONLY',method:'POST',path:'/v2/orders/'+direct+'/clientReturn',body:{tariff_code:999}});
   assert.equal(cmds[1].state,'READ_ONLY_RECOVERY');}finally{two.close();}
  assert.deepEqual(t.db.recordAck('TEST-1',202,ack()),{state:'ACKNOWLEDGED_ONLY'});t.restart();
  assert.equal(t.db.row('TEST-1').linked_uuid,null);assert.equal(t.db.prepare(o).state,'ACKNOWLEDGED_ONLY');
  assert.deepEqual(t.db.observeRead('TEST-1',reverse,read()),{state:'LINK_CONFIRMED_IN_FIXTURE',warehouseReceived:false,refundIssued:false,resend:false});
  assert.equal(t.db.observeRead('TEST-1',reverse,read()).state,'LINK_CONFIRMED_IN_FIXTURE');
  assert.equal(t.db.takeMockCommand('TEST-1').state,'READ_ONLY_RECOVERY');
  assert.equal(t.db.prepare(o).state,'LINK_CONFIRMED_IN_FIXTURE');
  const moved=read();moved.entity.cdek_number='555555555';assert.throws(()=>t.db.observeRead('TEST-1',reverse,moved),/changed/);
  const changed=source();changed.agreement.code=1000;assert.throws(()=>t.db.prepare(changed),/intent differs/);
  assert.throws(()=>t.db.db.exec("UPDATE reverse_intent SET submitted=0"),/immutable/);
  assert.throws(()=>t.db.db.exec('DELETE FROM reverse_intent'),/immutable/);
 }finally{t.done();}
});
test('lost acknowledgement: no blind replay, matched parent is not authorship',()=>{
 const t=setup();try{t.db.prepare(source());t.db.takeMockCommand('TEST-1');t.restart();assert.equal(t.db.prepare(source()).state,'READ_ONLY_RECOVERY');
  assert.equal(t.db.observeRead('TEST-1',reverse,read()).state,'MATCHED_PARENT_AUTHORSHIP_UNPROVEN');assert.equal(t.db.row('TEST-1').linked_uuid,null);
  assert.equal(t.db.takeMockCommand('TEST-1').state,'READ_ONLY_RECOVERY');
 }finally{t.done();}
});
for(const [name,mutate] of [
 ['unknown payment',o=>delete o.paid.state],['future carrier timestamp',o=>o.carrier.at=Date.now()+1e6],['unknown handover date',o=>delete o.handover.at],
 ['wrong order',o=>o.claim.orderId='other'],['no physical proof',o=>delete o.handover],['partial handover',o=>o.handover.items=[items[0]]],
 ['no positive full delivery',o=>delete o.carrier.partial],['partial delivery',o=>o.carrier.partial=true],['unclaimed shipment',o=>o.carrier.status='NOT_DELIVERED'],
 ['ambiguous removal',o=>o.carrier.cancellation='UNKNOWN'],['missing test agreement',o=>delete o.agreement],['selection subset',o=>o.claim.items=[items[0]]],
 ['duplicate row',o=>o.claim.items=[items[0],items[0]]],['nonfixture',o=>o.scope='production']
])test('no full-return intent: '+name,()=>{const t=setup();try{const x=source();mutate(x);assert.throws(()=>t.db.prepare(x));assert.equal(t.db.row('TEST-1'),undefined);}finally{t.done();}});
for(const [name,mutate] of [
 ['not customer return',x=>x.entity.is_client_return=false],['unclaimed return',x=>x.entity.is_return=true],['exchange reverse',x=>x.entity.is_reverse=true],
 ['original tracking',x=>x.entity.cdek_number='123456789'],['foreign UUID',x=>x.related_entities[0].uuid=reverse],
 ['foreign tracking',x=>x.related_entities[0].cdek_number='123450000'],['untrusted related type',x=>x.related_entities[0].type='return_order'],
 ['missing relation',x=>delete x.related_entities],['ambiguous relations',x=>x.related_entities.push({...x.related_entities[0]})],
 ['missing item',x=>x.entity.packages.pop()],['wrong item',x=>x.entity.packages[1].items[0].ware_key='OTHER'],
 ['wrong tariff',x=>x.entity.tariff_code=1000],['rejected history',x=>x.requests[0].state='REJECTED'],['missing request UUID',x=>delete x.requests[0].request_uuid],
 ['GET missing',x=>x.requests.pop()],['GET failed',x=>x.requests[1].state='REJECTED'],['another operation',x=>x.requests[0].type='DELETE'],
 ['duplicate operation UUID',x=>x.requests[1].request_uuid=req],['unknown request attribution',x=>x.requests[0].request_uuid=direct],
 ['error response',x=>x.errors=[{}]]
])test('inconclusive GET cannot bind: '+name,()=>{const t=setup();try{t.db.prepare(source());t.db.takeMockCommand('TEST-1');t.db.recordAck('TEST-1',202,ack());
 const x=read();mutate(x);assert.throws(()=>t.db.observeRead('TEST-1',reverse,x));assert.equal(t.db.row('TEST-1').linked_uuid,null);
 assert.equal(t.db.takeMockCommand('TEST-1').state,'READ_ONLY_RECOVERY');}finally{t.done();}});

for(const [name,mutate] of [
 ['wrong order identity',x=>x.entity.uuid=direct],['read is not a creation',x=>x.requests[0].type='GET'],['absent request ID',x=>delete x.requests[0].request_uuid],
 ['ambiguous receipt',x=>x.requests.push({...x.requests[0]})]
])test('no attributed ACK: '+name,()=>{const t=setup();try{t.db.prepare(source());t.db.takeMockCommand('TEST-1');
 const x=ack();mutate(x);assert.throws(()=>t.db.recordAck('TEST-1',202,x));assert.equal(t.db.row('TEST-1').ack_id,null);
 assert.equal(t.db.takeMockCommand('TEST-1').state,'READ_ONLY_RECOVERY');}finally{t.done();}});
test('different claim cannot reuse an original, ACK request or returned order',()=>{
 const t=setup();try{t.db.prepare(source());t.db.takeMockCommand('TEST-1');t.db.recordAck('TEST-1',202,ack());
  const s=source();s.orderId=s.paid.orderId=s.carrier.orderId=s.handover.orderId=s.claim.orderId='TEST-2';
  s.claim.id='claim-other';assert.throws(()=>t.db.prepare(s),/UNIQUE/);
  s.carrier.uuid=s.handover.original='d823d08c-fa9f-465b-976c-e182c79a970e';s.carrier.number='222222222';t.db.prepare(s);t.db.takeMockCommand('TEST-2');
  const x=ack();assert.throws(()=>t.db.recordAck('TEST-2',202,x),/UNIQUE/);x.entity.uuid='223286c0-d8d6-4f4a-9079-c51e4c25e495';
  assert.throws(()=>t.db.recordAck('TEST-2',202,x),/UNIQUE/);assert.equal(t.db.row('TEST-2').ack_id,null);
 }finally{t.done();}
});

function other(uuid,number){
 const s=source();s.orderId=s.paid.orderId=s.carrier.orderId=s.handover.orderId=s.claim.orderId='TEST-2';
 s.claim.id='claim-other';s.carrier.uuid=s.handover.original=uuid;s.carrier.number=number;return s;
}
for(const [what,sourceId,tracking] of [
 ['UUID',reverse,'777777777'],['tracking','d823d08c-fa9f-465b-976c-e182c79a970e','987654321']
])for(const sequence of ['source first','reverse first'])test('disallow cross-role '+what+' when '+sequence,()=>{
 const t=setup();try{
  t.db.prepare(source());t.db.takeMockCommand('TEST-1');const b=other(sourceId,tracking);
  if(sequence==='reverse first'){
   t.db.recordAck('TEST-1',202,ack());t.db.observeRead('TEST-1',reverse,read());
   assert.throws(()=>t.db.prepare(b),/already attributed/);assert.equal(t.db.row('TEST-2'),undefined);
  }else{
   t.db.prepare(b);
   if(what==='UUID')assert.throws(()=>t.db.recordAck('TEST-1',202,ack()),/already attributed/);
   else {t.db.recordAck('TEST-1',202,ack());assert.throws(()=>t.db.observeRead('TEST-1',reverse,read()),/already attributed/);}
   assert.equal(t.db.row('TEST-1').linked_uuid,null);
  }
 }finally{t.done();}
});
