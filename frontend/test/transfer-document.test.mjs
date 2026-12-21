import test from 'node:test';
import assert from 'node:assert/strict';
import {isPending,writeRequest,confirms,units,validReason} from '../src/market/transfer-document.ts';
const id=n=>String(n).padStart(8,'0')+'-0000-4000-8000-000000000000';
const dispatch={kind:'DISPATCH',fromId:'warehouse-central',toId:'warehouse-event',requestKey:id(3),reason:'На этап',lines:[{skuId:'merch_M-black',quantity:2},{skuId:id(12),quantity:3}]};
const receive={kind:'RECEIVE',documentId:id(4),requestKey:id(5),reason:'Приняли на точке',lines:[{lineId:id(21),quantity:1}]};
const op={id:id(6),documentId:id(4),kind:'DISPATCH',fromId:'warehouse-central',toId:'warehouse-event',sequence:0,reason:'На этап',lines:[
 {skuId:'merch_M-black',lineId:id(21),quantity:2,remainingAfter:2,movementId:id(31)},{skuId:id(12),lineId:id(22),quantity:3,remainingAfter:3,movementId:id(32)}]};
test('rejects duplicate, invalid, mixed and empty operation lines',()=>{
 assert.equal(isPending(dispatch),true);assert.equal(isPending(receive),true);
 for(const p of [{...dispatch,lines:[]},{...dispatch,lines:[...dispatch.lines,dispatch.lines[0]]},{...dispatch,lines:receive.lines},{...receive,kind:'OTHER'},{...dispatch,toId:'warehouse-central'},{...dispatch,reason:' '},{...receive,lines:[{lineId:id(3),quantity:-1}]}])assert.equal(isPending(p),false);
});
test('checks exact line receipts and never overwrites a partial operation after an invalid reply',()=>{
 assert.equal(confirms(dispatch,{...op,lines:[...op.lines].reverse()}),true);
 for(const o of [{...op,id:''},{...op,kind:'RETURN'},{...op,lines:[op.lines[0],op.lines[0]]},{...op,toId:id(9)},{...op,lines:op.lines.map(l=>({...l,quantity:8}))},{...op,lines:[]},{...op,reason:'Другая причина'}])assert.equal(confirms(dispatch,o),false);
 const r={...op,sequence:1,kind:'RECEIVE',reason:receive.reason,lines:[{...op.lines[0],quantity:1,remainingAfter:1}]};assert.equal(confirms(receive,r),true);assert.equal(confirms(receive,{...r,documentId:id(9)}),false);
});
test('strict quantity/short reason and exact route including stable retry key',()=>{
 for(const t of ['0','-1','1.5','2e2','1000001','', ' 3'])assert.equal(units(t),0);assert.equal(units('1000000'),1000000);assert.equal(validReason('Приход\nошибка'),false);
 assert.deepEqual(writeRequest(receive),{path:'/market/admin/sandbox/transfer-documents/'+id(4)+'/operations',body:{requestKey:id(5),kind:'RECEIVE',reason:receive.reason,lines:receive.lines}});
 assert.deepEqual(writeRequest(dispatch),writeRequest(JSON.parse(JSON.stringify(dispatch))));
});
