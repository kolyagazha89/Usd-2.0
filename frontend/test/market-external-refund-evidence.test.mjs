import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readExternalRefundDiagnosis,readExternalRefundReceipt,freshExternalRefundObservation,EXTERNAL_EVIDENCE_FRESH_MS} from '../src/market/market-external-refund-evidence-model.ts';

const base={orderId:'local-order',refundId:'local-refund',ledgerState:'EXTERNAL_FISCAL_RECONCILIATION',canDispatch:false,canRestock:false,checkedAt:'2026-12-26T08:03:00.000Z'};
test('exact observation and review explain quarantine and unchanged refund ledger explicitly',()=>{
 const ok=readExternalRefundDiagnosis({...base,state:'EXACT_EXTERNAL_EVIDENCE',amountMinor:22500,receiptRegisteredAt:'2026-12-26T08:02:00.000Z'},base.orderId,base.refundId);
 assert.equal(ok.kind,'info');assert.match(ok.text,/225/);assert.match(ok.text,/Карантин и состояние возврата в USD не изменены/);
 const waiting=readExternalRefundDiagnosis({...base,state:'PENDING',reason:'FISCAL_PENDING'},base.orderId,base.refundId);
 assert.equal(waiting.kind,'warning');assert.match(waiting.text,/ещё не зарегистрирован/);
 const bad=readExternalRefundDiagnosis({...base,state:'REVIEW',reason:'FISCAL_MISMATCH'},base.orderId,base.refundId);
 assert.equal(bad.kind,'warning');assert.match(bad.text,/возврат после выдачи/);
});
test('wrong-order response or unsafe permission/unknown state is not displayed as evidence',()=>{
 const ok={...base,state:'EXACT_EXTERNAL_EVIDENCE',amountMinor:25500,receiptRegisteredAt:'2026-12-26T08:02:00.000Z'};
 for(const value of [null,{...ok,refundId:'another'},{...ok,orderId:'another'},{...ok,canDispatch:true},{...ok,canRestock:true},
  {...ok,ledgerState:'REGISTERED'},{...ok,amountMinor:'25500'},{...ok,providerRefundId:'secret'},
  {...ok,receiptRegisteredAt:'2026-12-27T08:02:00.000Z'},{...base,state:'REVIEW',reason:'UNCONFIRMED_TOKEN'}])
  assert.equal(readExternalRefundDiagnosis(value,base.orderId,base.refundId),null);
});

test('only exact fresh observation for full current order total opens deliberate ledger action',()=>{
 const raw={...base,state:'EXACT_EXTERNAL_EVIDENCE',amountMinor:22500,receiptRegisteredAt:'2026-12-26T08:02:00.000Z'};
 const result=readExternalRefundDiagnosis(raw,base.orderId,base.refundId);assert.equal(result.exact,true);assert.equal(result.amountMinor,22500);
 assert.equal(readExternalRefundDiagnosis({...base,state:'PENDING',reason:'FISCAL_PENDING'},base.orderId,base.refundId).exact,false);
 const at=1798270000000,observation={orderId:base.orderId,refundId:base.refundId,amountMinor:22500,observedAt:at};
 assert.ok(freshExternalRefundObservation(observation,base.orderId,base.refundId,22500,at+EXTERNAL_EVIDENCE_FRESH_MS-1));
 assert.ok(!freshExternalRefundObservation(observation,base.orderId,base.refundId,22500,at+EXTERNAL_EVIDENCE_FRESH_MS));
 for(const [order,refund,total,now] of [['wrong',base.refundId,22500,at],[base.orderId,'wrong',22500,at],[base.orderId,base.refundId,1,at],[base.orderId,base.refundId,22500,at-1]])
  assert.ok(!freshExternalRefundObservation(observation,order,refund,total,now));
});
test('durable readback is distinct, redacted, matched by exact order/refund/amount and registered proof',()=>{
 const {orderId,refundId}=base,receipt={orderId,refundId,state:'REGISTERED',proofKind:'EXTERNAL',amountMinor:22500,registeredAt:'2026-12-26T08:02:00.000Z',confirmedAt:'2026-12-26T08:03:00.000Z',canDispatch:false,canRestock:false};
 assert.deepEqual(readExternalRefundReceipt(receipt,orderId,refundId,22500),receipt);
 for(const change of [{orderId:'wrong'},{refundId:'wrong'},{state:'PENDING'},{proofKind:'NATIVE'},{amountMinor:1},{canDispatch:true},{canRestock:true},{registeredAt:'2026-12-26T08:04:00.000Z'},{providerRefundId:'secret'}])
  assert.equal(readExternalRefundReceipt({...receipt,...change},orderId,refundId,22500),null);
 assert.equal(readExternalRefundReceipt(base,orderId,refundId,22500),null);
 assert.equal(readExternalRefundReceipt(receipt,orderId,refundId,1),null);
});
