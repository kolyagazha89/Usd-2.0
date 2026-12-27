const rawObject=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const iso=(x:unknown):x is string=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const diagnosis={
 LOCAL_SCOPE:'Не совпадают исходная оплата и возврат.',
 MERCHANT_MISMATCH:'Проверьте соответствие магазина и кассовой политики.',
 CHARGE_MISMATCH:'Исходный платёж требует сверки.',
 MONEY_MISMATCH:'Сумма или история возврата не совпадает.',
 FISCAL_MISMATCH:'Кассовый чек не подтверждает корректный возврат после выдачи.',
 PROVIDER_UNAVAILABLE:'Не удалось получить подтверждение ЮKassa.',
 MONEY_NOT_OBSERVED:'Внешний возврат средств пока не найден.',
 MONEY_PENDING:'Провайдер ещё не подтвердил возврат средств.',
 FISCAL_PENDING:'Кассовый чек ещё не зарегистрирован.',
 LOCAL_SCOPE_CHANGED:'Данные заказа изменились во время сверки.',
 LOCAL_EVIDENCE_CONFLICT:'Доказательство уже связано с другой записью или не совпадает.',
} as const;
const limitation='Карантин и состояние возврата в USD не изменены.';
const details=['orderId','refundId','ledgerState','canDispatch','canRestock','checkedAt','state'];

// A provider observation is NEVER an operator command or monetary/warehouse ledger authority.
export type ExternalRefundDiagnosis={kind:'info';text:string;exact:true;amountMinor:number}|{kind:'warning';text:string;exact:false};
export function readExternalRefundDiagnosis(raw:unknown,orderId:string,refundId:string):ExternalRefundDiagnosis|null{
 if(!rawObject(raw)||raw.orderId!==orderId||raw.refundId!==refundId||raw.ledgerState!=='EXTERNAL_FISCAL_RECONCILIATION'||
  raw.canDispatch!==false||raw.canRestock!==false)return null;
 if(raw.state==='EXACT_EXTERNAL_EVIDENCE'){
  if(!Object.keys(raw).every(key=>[...details,'amountMinor','receiptRegisteredAt'].includes(key))||!iso(raw.checkedAt)||
   !iso(raw.receiptRegisteredAt)||Date.parse(raw.receiptRegisteredAt)>Date.parse(raw.checkedAt)||
   typeof raw.amountMinor!=='number'||!Number.isSafeInteger(raw.amountMinor)||raw.amountMinor<=0)return null;
  const amount=new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB'}).format(raw.amountMinor/100);
  return {kind:'info',exact:true,amountMinor:raw.amountMinor,text:`В ЮKassa найдены совпадающие внешний возврат (${amount}) и чек полного расчёта. Нужна отдельная фискальная сверка. ${limitation}`};
 }
 if(!['REVIEW','PENDING','UNAVAILABLE'].includes(String(raw.state))||
  !Object.keys(raw).every(key=>[...details,'reason'].includes(key))||
  typeof raw.reason!=='string'||!Object.hasOwn(diagnosis,raw.reason)||
  (raw.checkedAt===undefined?!(raw.state==='REVIEW'&&raw.reason==='LOCAL_SCOPE_CHANGED'):!iso(raw.checkedAt)))return null;
 return {kind:'warning',exact:false,text:`${diagnosis[raw.reason as keyof typeof diagnosis]} ${limitation}`};
}

const receiptFields=['orderId','refundId','state','proofKind','amountMinor','registeredAt','confirmedAt','canDispatch','canRestock'];
export type ExternalRefundReceipt={orderId:string;refundId:string;state:'REGISTERED';proofKind:'EXTERNAL';amountMinor:number;registeredAt:string;confirmedAt:string;canDispatch:false;canRestock:false};
// A durable readback is a different contract from a provider diagnosis. Strictly
// bind the original order, refund and total; do not retain provider identifiers.
export function readExternalRefundReceipt(raw:unknown,orderId:string,refundId:string,amountMinor:number):ExternalRefundReceipt|null{
 if(!rawObject(raw)||Object.keys(raw).length!==receiptFields.length||!Object.keys(raw).every(key=>receiptFields.includes(key))||
  raw.orderId!==orderId||raw.refundId!==refundId||raw.state!=='REGISTERED'||raw.proofKind!=='EXTERNAL'||
  !Number.isSafeInteger(amountMinor)||amountMinor<=0||raw.amountMinor!==amountMinor||raw.canDispatch!==false||raw.canRestock!==false||
  !iso(raw.registeredAt)||!iso(raw.confirmedAt)||Date.parse(raw.registeredAt)>Date.parse(raw.confirmedAt))return null;
 return raw as ExternalRefundReceipt;
}
export const EXTERNAL_EVIDENCE_FRESH_MS=60_000;
export type ExactExternalRefundObservation={orderId:string;refundId:string;amountMinor:number;observedAt:number};
export function freshExternalRefundObservation(observation:ExactExternalRefundObservation|null,orderId:string,refundId:string,totalMinor:number,now:number){
 return observation!==null&&observation.orderId===orderId&&observation.refundId===refundId&&observation.amountMinor===totalMinor&&
  Number.isFinite(now)&&Number.isFinite(observation.observedAt)&&now>=observation.observedAt&&now-observation.observedAt<EXTERNAL_EVIDENCE_FRESH_MS;
}
