import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readExternalRefundDiagnosis} from '../src/market/market-external-refund-evidence-model.ts';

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
