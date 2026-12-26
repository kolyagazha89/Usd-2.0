// Read contract for the dormant commercial operator board. It never grants issue/refund permission.
// This projection deliberately does not spread database rows or expose provider/owner identifiers.
type Movement={inventoryId:string;kind:string;reservedDelta:number;onHandDelta:number;quarantineDelta:number;operationKey?:string};
type StockLink={kind:string;movement:Movement};
type Line={id?:string;inventoryId:string;skuCode:string;title:string;variant:string;color:string|null;size:string|null;priceMinor:number;quantity:number;subtotalMinor:number;stockLinks:StockLink[]};
type PaymentIntent={state:string;amountMinor:number;currency:string;providerId:string|null;observedAt:Date|null;reviewAt:Date|null;reviewReason:string|null;
 dispatchState?:string|null;claimedAt?:Date|null;notSentAt?:Date|null;lastOutcome?:string|null;shopId?:string;snapshotDigest?:string};
type Receipt={orderId:string;kind:string;shopId:string;paymentId:string;providerReceiptId:string;snapshotDigest:string;amountMinor:number;registeredAt:Date};
type Fulfillment={prepaymentState:string;prepaymentReceipt:Receipt|null;checkedAt:Date;assembledAt:Date|null};
type Handover={id:string;requestKey?:string;amountMinor:number;issuedAt:Date;fiscalState:string;fiscalProviderId:string|null;fiscalObservedProviderId:string|null;fiscalReviewCode:string|null;fiscalReceipt:Receipt|null;
 lines:{orderLineId:string;quantity:number;movementId?:string;movement:Movement}[]};
type CourierShipment={orderId:string;bindingDigest:string;providerId:string|null;trackingNumber:string|null;createClaimedAt:Date|null;cancelClaimedAt:Date|null;
 carrierState:string|null;carrierStatus:string|null;carrierStatusAt:Date|null;carrierCheckedAt:Date|null;dispatchedAt:Date|null;dispatchRequestKey:string|null;reviewCode:string|null;
 lines:{orderId:string;orderLineId:string;quantity:number;movementId:string;movement:Movement}[]};
type CourierReturn={refundId:string;orderId:string;directProviderId:string;bindingDigest:string;reverseProviderId:string;reverseTracking:string;
 kind:string;deliveredAt:Date;checkedAt:Date;receivedAt:Date;quantities:unknown};
type RefundLine={orderLineId:string;quantity:number;disposition:string|null;decidedAt:Date|null;quarantineMovement:Movement|null;dispositionMovement:Movement|null};
type Refund={id:string;sequence:number;kind:string;state:string;amountMinor:number;refundDelivery:boolean;createdAt:Date;observedAt:Date|null;reviewCode:string|null;providerRefundId:string|null;refundReceipt:Receipt|null;lines:RefundLine[];cdekReturn?:CourierReturn|null;externalAdjudicationId?:string|null;externalAdjudication?:{id:string;orderId:string;providerRefundId:string;providerReceiptId:string;amountMinor:number;registeredAt:Date;confirmedAt:Date}|null};
export type CommercialOperatorSource={id:string;state:string;currency:string;goodsMinor:number;feeMinor:number;totalMinor:number;warehouseId:string;warehouseLabel:string;receivingMethod:string;stageId:string|null;locationLabel:string;
 createdAt:Date;expiresAt:Date;paidAt:Date|null;closedAt:Date|null;paymentIntent:PaymentIntent|null;lines:Line[];fulfillment?:Fulfillment|null;handovers?:Handover[];refundIntents?:Refund[];cdekShipment?:CourierShipment|null};
const orderLabels={HELD:'Заказ в резерве',FUNDS_CONFIRMED:'Поступление средств подтверждено',CANCELLED:'Заказ отменён',EXPIRED:'Срок резерва истёк',REFUNDED:'Возврат завершён',UNKNOWN:'Состояние заказа требует сверки'} as const;
const receivingLabels={PICKUP:'Самовывоз',EVENT:'Получение на этапе',COURIER:'Курьер',PVZ:'Пункт выдачи',UNKNOWN:'Способ получения требует сверки'} as const;
const paymentLabels={NOT_STARTED:'Оплата не начиналась',PREPARED:'Платёж подготовлен, ещё не отправлен',AWAITING_EVIDENCE:'Оплата не подтверждена',VERIFIED_PAID:'Средства поступили',VERIFIED_UNPAID:'Провайдер подтвердил отмену без оплаты',NOT_SENT:'Подтверждено, что платёж не отправлен',UNKNOWN:'Платёж требует ручной сверки'} as const;
const dispatchLabels={PREPARED:'Подготовлен',CLAIMED:'Начата отправка, результат проверяется отдельно',NOT_SENT:'Не отправлен',UNKNOWN:'Отправка не подтверждена'} as const;
const outcomeLabels={UNKNOWN:'Ответ не подтверждён',PENDING:'Платёж ожидает подтверждения',SUCCEEDED:'Поступление средств подтверждено',LATE_SUCCESS:'Позднее подтверждение платежа',CANCELED:'Отмена без оплаты подтверждена',REVIEW:'Ответ требует сверки',NOT_SENT:'Отправка не состоялась'} as const;
const fiscalLabels={NOT_STARTED:'Подтверждённой оплаты нет',AWAITING_PAYMENT:'Ожидается подтверждение оплаты',AWAITING_CONFIRMATION:'Чек ещё не подтверждён',REVIEW:'Состояние чека требует сверки',PREPAYMENT_REGISTERED:'Чек предоплаты подтверждён',SETTLEMENT_PENDING:'Чек передачи ещё не подтверждён',REGISTERED:'Чеки подтверждены'} as const;
const stockLabels={RESERVED:'Резерв учтён',RELEASED:'Резерв снят',ISSUED:'Товар списан при выдаче',CARRIER_TRANSFERRED:'Товар списан при передаче СДЭК',REVIEW:'Складские движения требуют сверки'} as const;
const reconciliationLabels={PAYMENT_UNCONFIRMED:'Уточнить состояние платежа',PAYMENT_CONFLICT:'Проверить противоречие платёжных данных',LATE_PAYMENT:'Проверить позднее поступление средств',FISCAL_UNCONFIRMED:'Подтвердить фискальный чек',RESERVE_EXPIRED:'Проверить просроченный резерв',STOCK_REVIEW:'Проверить складские движения заказа',FULFILLMENT_REVIEW:'Проверить данные сборки и выдачи',REFUND_REVIEW:'Проверить подтверждение возврата',RETURN_DISPOSITION:'Определить судьбу товара в карантине',CARRIER_REVIEW:'Проверить отправление СДЭК'} as const;
const reviewLabels={PROVIDER_BINDING_CONFLICT:'Не совпадает привязка платежа',CONTRADICTORY_TERMINAL_READ:'Противоречащие итоговые статусы платежа',ORDER_NOT_HELD:'Новый ответ платежа по закрытому резерву',PROVIDER_REVIEW:'Ответ провайдера требует проверки',LATE_SUCCESS:'Средства поступили после допустимого срока',PAID_STOCK_REVIEW:'Складской резерв требует проверки после оплаты',UNKNOWN:'Платёжные данные требуют ручной сверки'} as const;
const receiptLabels={NOT_REQUIRED:'Пока не требуется',AWAITING:'Чек не подтверждён',REVIEW:'Чек требует сверки',REGISTERED:'Чек подтверждён'} as const;
const settlementLabels={NOT_REQUIRED:'Нет передачи товара',PREPARED:'Подготовлен, не отправлен',CLAIMED:'Начата отправка, результат не подтверждён',AWAITING:'Чек ожидает подтверждения',NOT_SENT:'Подтверждено, что чек не отправлен',REVIEW:'Чек передачи требует сверки',REGISTERED:'Чек передачи подтверждён'} as const;
const fiscalReviewLabels={STATUS_UNKNOWN:'Нет подтверждённого ответа',PROVIDER_PENDING:'Регистрация чека ожидается',DISPATCH_NOT_SENT:'Чек не отправлен',CONFLICTING_EVIDENCE:'Противоречащие данные чека',UNATTRIBUTED_RECEIPT:'Найден чек без подтверждённой привязки',UNKNOWN:'Требуется ручная сверка чека'} as const;
const fulfillmentLabels={AWAITING_PAYMENT:'Ожидает подтверждения оплаты',AWAITING_PREPAYMENT:'Ожидает подтверждения чека предоплаты',WAITING_ASSEMBLY:'Ожидает сборки',ASSEMBLED:'Заказ собран',ISSUED:'Товар передан',CLOSED:'Выдача не требуется',DELIVERY_PENDING:'Отправка ещё не подтверждена',CARRIER_TRANSFERRED:'Заказ передан СДЭК',REVIEW:'Сборка или выдача требуют сверки'} as const;
const refundLabels={NONE:'Возвратов нет',IN_PROGRESS:'Возврат требует подтверждения',REVIEW:'Возврат требует сверки',PARTIAL_REGISTERED:'Частичный возврат подтверждён',FULL_REGISTERED:'Полный возврат подтверждён'} as const;
const refundStateLabels={PREPARED:'Подготовлен, не отправлен',CLAIMED:'Начата отправка, результат не подтверждён',AWAITING:'Ожидает подтверждения',REVIEW:'Требуется сверка',NOT_SENT:'Подтверждено, что возврат не отправлен',EXTERNAL_FISCAL_RECONCILIATION:'Требуется внешняя фискальная сверка',REGISTERED:'Возврат и его чек подтверждены'} as const;
const refundReviewLabels={FULL_AFTER_ISSUE_UNSUPPORTED:'Полный возврат после выдачи: требуется подтверждённая фискальная сверка',NATIVE_REFUND_LIMIT:'Операция вне поддерживаемых кассовых параметров',PAYMENT_REVIEW:'Проверить состояние исходного платежа',PREPAYMENT_REVIEW:'Проверить чек предоплаты',PREPAYMENT_CONFLICT:'Противоречащие данные чека предоплаты',STATUS_UNKNOWN:'Нет подтверждённого ответа',PROVIDER_PENDING:'Провайдер ещё не подтвердил операцию',CONFLICTING_EVIDENCE:'Противоречащие данные возврата',DISPATCH_NOT_SENT:'Отправка возврата не состоялась',UNKNOWN:'Требуется ручная сверка возврата'} as const;
type ReconciliationCode=keyof typeof reconciliationLabels;
type Labeled<K extends string>={code:K;label:string};
const labelOf=<T extends Record<string,string>>(dictionary:T,key:keyof T&string):Labeled<keyof T&string>=>({code:key,label:dictionary[key]});
function known<T extends Record<string,string>>(dictionary:T,key:unknown,fallback:keyof T&string){
 return labelOf(dictionary,typeof key==='string'&&Object.hasOwn(dictionary,key)?key as keyof T&string:fallback);
}
const time=(d:Date|null|undefined)=>d?.toISOString()??null;
const closed=(state:string)=>state==='CANCELLED'||state==='EXPIRED';

const carrierUuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const carrierTracking=/^\d{5,24}$/;
const carrierDigest=/^[0-9a-f]{64}$/;
const carrierCustodyStates=['IN_TRANSIT','AT_PICKUP','DELIVERED','NOT_DELIVERED'];

export function commercialOperatorCourierCancelable(row:CommercialOperatorSource,now?:Date){
 const s=row.cdekShipment;
 if(row.receivingMethod!=='COURIER')return true;
 if(!s?.createClaimedAt&&!s?.dispatchedAt)return !s?.lines.length;
 return !!s&&!s.dispatchedAt&&!s.lines.length&&s.carrierState==='REMOVED'&&s.carrierStatus==='REMOVED'&&
  !!s.cancelClaimedAt&&!!s.carrierStatusAt&&s.carrierStatusAt>s.cancelClaimedAt&&!!s.carrierCheckedAt&&
  carrierUuid.test(s.providerId??'')&&carrierTracking.test(s.trackingNumber??'')&&
  (!now||s.carrierCheckedAt.getTime()<=now.getTime()+5000&&now.getTime()-s.carrierCheckedAt.getTime()<=120_000);
}
/** Mirrors the verified reverse-document link without exposing the carrier's IDs. */
export function commercialOperatorCourierReturnMatches(row:CommercialOperatorSource,refund:Refund){
 const s=row.cdekShipment,r=refund.cdekReturn;
 if(row.receivingMethod!=='COURIER'||!s?.dispatchedAt||!r||r.refundId!==refund.id||r.orderId!==row.id||
  !s.providerId||r.directProviderId!==s.providerId||r.bindingDigest!==s.bindingDigest||
  !carrierUuid.test(r.reverseProviderId)||r.reverseProviderId===s.providerId||!carrierTracking.test(r.reverseTracking)||r.reverseTracking===s.trackingNumber||
  r.receivedAt.getTime()!==refund.createdAt.getTime()||r.checkedAt.getTime()>r.receivedAt.getTime()+5000||
  r.deliveredAt.getTime()>r.checkedAt.getTime()+5000||!Array.isArray(r.quantities)||r.quantities.length!==refund.lines.length)return false;
 const refusal=r.kind==='REFUSAL_RETURN';
 if(refusal&&(refund.kind!=='PRE_ISSUE_FULL'||s.carrierState!=='NOT_DELIVERED'||!!row.handovers?.length)||
    !refusal&&(r.kind!=='CUSTOMER_RETURN'||refund.kind!=='POST_ISSUE_RETURN'||s.carrierState!=='DELIVERED'||row.handovers?.length!==1))return false;
 const expected=new Map(refund.lines.map(line=>[line.orderLineId,line.quantity])),seen=new Set<string>();
 for(const q of r.quantities){
  if(typeof q!=='object'||!q||!Object.hasOwn(q,'lineId')||!Object.hasOwn(q,'quantity')||Object.keys(q).length!==2||
   typeof q.lineId!=='string'||seen.has(q.lineId)||!expected.has(q.lineId)||expected.get(q.lineId)!==q.quantity)return false;
  seen.add(q.lineId);
 }
 return true;
}

function stockSummary(row:CommercialOperatorSource){
 const orderedUnits=row.lines.reduce((sum,line)=>sum+line.quantity,0),handovers=row.handovers??[],h=handovers[0],s=row.cdekShipment;
 const review=()=>({...labelOf(stockLabels,'REVIEW'),orderedUnits,reservedUnits:null,releasedUnits:null,issuedUnits:null,carrierTransferredUnits:null});
 if(!row.lines.length||row.lines.reduce((sum,line)=>sum+line.subtotalMinor,0)!==row.goodsMinor||row.goodsMinor+row.feeMinor!==row.totalMinor)return review();
 if(handovers.length>1||h&&(h.amountMinor!==row.totalMinor||h.lines.length!==row.lines.length||!['FUNDS_CONFIRMED','REFUNDED'].includes(row.state)))return review();
 const carrier=!!s?.dispatchedAt;
 if(s&&(row.receivingMethod!=='COURIER'||s.orderId!==row.id||!carrier&&s.lines.length))return review();
 if(carrier&&(!s||!['FUNDS_CONFIRMED','REFUNDED'].includes(row.state)||!s.createClaimedAt||s.cancelClaimedAt||
  !carrierUuid.test(s.providerId??'')||!carrierTracking.test(s.trackingNumber??'')||!carrierUuid.test(s.dispatchRequestKey??'')||
  !carrierDigest.test(s.bindingDigest)||!s.carrierStatusAt||!s.carrierCheckedAt||!carrierCustodyStates.includes(s.carrierState??'')||
  s.lines.length!==row.lines.length||h&&(s.carrierState!=='DELIVERED'||s.carrierStatus!=='DELIVERED'||h.requestKey!==s.dispatchRequestKey||h.issuedAt.getTime()!==s.carrierStatusAt.getTime())))return review();
 if(h&&row.receivingMethod==='COURIER'&&!carrier)return review();
 let releasedUnits=0,issuedUnits=0,carrierTransferredUnits=0;
 for(const line of row.lines){
  if(!Number.isSafeInteger(line.quantity)||line.quantity<1||line.quantity*line.priceMinor!==line.subtotalMinor)return review();
  const reserve=line.stockLinks.filter(link=>link.kind==='RESERVE'),release=line.stockLinks.filter(link=>link.kind==='RELEASE');
  const matches=(link:StockLink,kind:'RESERVE'|'RELEASE',delta:number)=>link.movement.inventoryId===line.inventoryId&&link.movement.kind===kind&&link.movement.onHandDelta===0&&link.movement.quarantineDelta===0&&link.movement.reservedDelta===delta;
  if(reserve.length!==1||!matches(reserve[0],'RESERVE',line.quantity)||release.length>1||reserve.length+release.length!==line.stockLinks.length||release.some(l=>!matches(l,'RELEASE',-line.quantity)))return review();
  if(release.length)releasedUnits+=line.quantity;
  const exactMovement=(m:Movement,kind:string,key:string)=>m.inventoryId===line.inventoryId&&m.kind===kind&&m.operationKey===key&&
   m.onHandDelta===-line.quantity&&m.reservedDelta===-line.quantity&&m.quarantineDelta===0;
  if(carrier){
   const transfer=s?.lines.filter(x=>x.orderLineId===line.id)??[];
   if(release.length||!line.id||transfer.length!==1||transfer[0].orderId!==row.id||transfer[0].quantity!==line.quantity||
    !transfer[0].movementId||!exactMovement(transfer[0].movement,'COURIER_SEND',row.id))return review();
   if(h){
    const issue=h.lines.filter(link=>link.orderLineId===line.id);
    if(issue.length!==1||issue[0].movementId!==transfer[0].movementId||issue[0].quantity!==line.quantity||
     !exactMovement(issue[0].movement,'COURIER_SEND',row.id))return review();
    issuedUnits+=line.quantity;
   }else carrierTransferredUnits+=line.quantity;
  }else if(h){
   const issue=h.lines.filter(link=>link.orderLineId===line.id);
   if(release.length||issue.length!==1||!line.id||issue[0].quantity!==line.quantity||!exactMovement(issue[0].movement,'ISSUE',h.id))return review();
   issuedUnits+=line.quantity;
  }
 }
 const reservedUnits=orderedUnits-releasedUnits-issuedUnits-carrierTransferredUnits;
 // A mixed/inconsistent journal is not a physical balance or authorization to transact.
 if(h?issuedUnits!==orderedUnits||reservedUnits!==0:carrier?carrierTransferredUnits!==orderedUnits||reservedUnits!==0:
    (closed(row.state)||row.state==='REFUNDED')?reservedUnits!==0:['HELD','FUNDS_CONFIRMED'].includes(row.state)?releasedUnits!==0:true)return review();
 return {...labelOf(stockLabels,h?'ISSUED':carrier?'CARRIER_TRANSFERRED':releasedUnits===orderedUnits?'RELEASED':'RESERVED'),
  orderedUnits,reservedUnits,releasedUnits,issuedUnits,carrierTransferredUnits};
}
function receiptMatches(row:CommercialOperatorSource,receipt:Receipt|null|undefined,kind:string,amountMinor=row.totalMinor){
 const intent=row.paymentIntent;
 return !!receipt&&!!intent&&intent.state==='VERIFIED_PAID'&&!!intent.providerId&&!!intent.shopId&&!!intent.snapshotDigest&&receipt.orderId===row.id&&receipt.kind===kind&&receipt.paymentId===intent.providerId&&receipt.shopId===intent.shopId&&receipt.snapshotDigest===intent.snapshotDigest&&receipt.amountMinor===amountMinor&&!!receipt.providerReceiptId&&receipt.providerReceiptId!==intent.providerId;
}
function fulfillmentFacts(row:CommercialOperatorSource,stock:ReturnType<typeof stockSummary>,paid:boolean,reviewRequired:boolean){
 const f=row.fulfillment,handovers=row.handovers??[],h=handovers[0],currentPrepayment=receiptMatches(row,f?.prepaymentReceipt,'PREPAYMENT');
 const preCode=!f?paid?'AWAITING':'NOT_REQUIRED':f.prepaymentState==='REGISTERED'?currentPrepayment?'REGISTERED':'REVIEW':f.prepaymentState==='AWAITING'?'AWAITING':'REVIEW';
 const prepayment={...labelOf(receiptLabels,preCode),registeredAt:preCode==='REGISTERED'?time(f?.prepaymentReceipt?.registeredAt):null,checkedAt:time(f?.checkedAt)};
 const settlementBound=!!h&&receiptMatches(row,h.fiscalReceipt,'SETTLEMENT')&&h.fiscalProviderId===h.fiscalReceipt?.providerReceiptId&&h.fiscalReceipt?.providerReceiptId!==f?.prepaymentReceipt?.providerReceiptId;
 const settlementCode=!h?'NOT_REQUIRED':handovers.length!==1||stock.code!=='ISSUED'?'REVIEW':h.fiscalState==='REGISTERED'?settlementBound?'REGISTERED':'REVIEW':known(settlementLabels,h.fiscalState,'REVIEW').code;
 const settlement={...labelOf(settlementLabels,settlementCode),registeredAt:settlementCode==='REGISTERED'?time(h?.fiscalReceipt?.registeredAt):null,
  review:h?.fiscalReviewCode?known(fiscalReviewLabels,h.fiscalReviewCode,'UNKNOWN'):null,unboundReceiptObserved:Boolean(h?.fiscalObservedProviderId)};
 const receiptReady=paid&&!reviewRequired&&preCode==='REGISTERED';
 const status=handovers.length?stock.code==='ISSUED'?'ISSUED':'REVIEW':closed(row.state)||row.state==='REFUNDED'?'CLOSED':
  stock.code==='CARRIER_TRANSFERRED'?receiptReady?'CARRIER_TRANSFERRED':'REVIEW':f?.assembledAt?receiptReady?'ASSEMBLED':'REVIEW':
  !paid?'AWAITING_PAYMENT':row.receivingMethod==='COURIER'&&receiptReady?'DELIVERY_PENDING':receiptReady?'WAITING_ASSEMBLY':'AWAITING_PREPAYMENT';
 return {prepayment,settlement,fulfillment:{...labelOf(fulfillmentLabels,status),assembledAt:time(f?.assembledAt),issuedAt:stock.code==='ISSUED'?time(h?.issuedAt):null}};
}

function refundFacts(row:CommercialOperatorSource,stock:ReturnType<typeof stockSummary>){
 const refunds=row.refundIntents??[],original=new Map(row.lines.map(line=>[line.id,line])),returned=new Map<string,number>();
 let confirmedMinor=0,review=false,financialReview=false,physicalReview=false,pending=false,requiresDisposition=false,requestedMinor=0;
 let quarantinedUnits=0,restockedUnits=0,scrappedUnits=0;
 const items=refunds.map(refund=>{
  const post=refund.kind==='POST_ISSUE_RETURN',pre=refund.kind==='PRE_ISSUE_FULL';
  const refused=pre&&refund.cdekReturn?.kind==='REFUSAL_RETURN',physical=post||refused;
  const carrierProof=commercialOperatorCourierReturnMatches(row,refund);
  let valid=(post||pre)&&refund.lines.length>0&&refund.amountMinor>0&&refund.amountMinor<=row.totalMinor&&
   (row.receivingMethod==='COURIER'?(physical?carrierProof:!refund.cdekReturn&&commercialOperatorCourierCancelable(row)):!refund.cdekReturn);
  let amount=pre?row.feeMinor:refund.refundDelivery?row.feeMinor:0,quantity=0,pendingDisposition=false;
  const seen=new Set<string>();
  for(const line of refund.lines){
   const origin=original.get(line.orderLineId);if(!origin||seen.has(line.orderLineId)||line.quantity<1||line.quantity>origin.quantity){valid=false;if(physical)physicalReview=true;continue;}seen.add(line.orderLineId);quantity+=line.quantity;amount+=origin.priceMinor*line.quantity;
   if(refused&&line.quantity!==origin.quantity)valid=false;
   if(pre&&!refused){if(line.quantity!==origin.quantity||line.quarantineMovement||line.dispositionMovement||line.disposition||refund.state==='REGISTERED'&&!origin.stockLinks.some(link=>link.kind==='RELEASE'&&link.movement.operationKey===refund.id))valid=false;continue;}
   const count=(returned.get(line.orderLineId)??0)+line.quantity;returned.set(line.orderLineId,count);if(count>origin.quantity){valid=false;physicalReview=true;}
   const q=line.quarantineMovement,d=line.dispositionMovement;
   if(!q||q.kind!=='QUARANTINE'||q.operationKey!==refund.id||q.inventoryId!==origin.inventoryId||q.onHandDelta!==0||q.reservedDelta!==0||q.quarantineDelta!==line.quantity){valid=false;physicalReview=true;continue;}
   if(!line.disposition){if(d||line.decidedAt){valid=false;physicalReview=true;}quarantinedUnits+=line.quantity;pendingDisposition=true;}
   else if(refund.state!=='REGISTERED'||!d||!line.decidedAt||d.operationKey!==refund.id||d.inventoryId!==origin.inventoryId||d.reservedDelta!==0||d.quarantineDelta!==-line.quantity||
       (line.disposition==='RESTOCK'?d.kind!=='RETURN_RESTOCK'||d.onHandDelta!==line.quantity:line.disposition==='SCRAP'?d.kind!=='RETURN_SCRAP'||d.onHandDelta!==0:true)){valid=false;physicalReview=true;}
   else if(line.disposition==='RESTOCK')restockedUnits+=line.quantity;else scrappedUnits+=line.quantity;
  }
  if(amount!==refund.amountMinor||pre&&(seen.size!==row.lines.length||refund.amountMinor!==row.totalMinor||!!row.handovers?.length))valid=false;
  if(post&&stock.code!=='ISSUED'||refused&&(stock.code!=='CARRIER_TRANSFERRED'||!carrierProof)){valid=false;physicalReview=true;}
  const external=refund.externalAdjudication;
  const externalValid=!!external&&refund.externalAdjudicationId===refund.id&&external.id===refund.id&&external.orderId===row.id&&external.providerRefundId===refund.providerRefundId&&
   external.providerReceiptId===refund.refundReceipt?.providerReceiptId&&external.amountMinor===refund.amountMinor&&
   external.registeredAt.getTime()===refund.refundReceipt?.registeredAt.getTime()&&external.confirmedAt.getTime()===refund.observedAt?.getTime()&&
   external.confirmedAt.getTime()===row.closedAt?.getTime()&&post&&refund.sequence===1&&refund.amountMinor===row.totalMinor&&row.state==='REFUNDED'&&['PICKUP','EVENT'].includes(row.receivingMethod);
  const externalConsistent=(refund.externalAdjudicationId==null&&!external)||externalValid;
  const registered=externalConsistent&&refund.state==='REGISTERED'&&row.paymentIntent?.state==='VERIFIED_PAID'&&!!refund.providerRefundId&&!!refund.observedAt&&receiptMatches(row,refund.refundReceipt,'REFUND',refund.amountMinor)&&refund.refundReceipt?.providerReceiptId!==refund.providerRefundId;
  if(refund.state==='REGISTERED'&&(!registered||pre&&!refused&&stock.code!=='RELEASED'))valid=false;
  if(!valid||!Object.hasOwn(refundStateLabels,refund.state)||['REVIEW','NOT_SENT','EXTERNAL_FISCAL_RECONCILIATION'].includes(refund.state)||refund.reviewCode)review=true;
  if(!registered)pending=true;
  if(refund.state==='REGISTERED'&&(!registered||!valid)||!Object.hasOwn(refundStateLabels,refund.state))financialReview=true;
  if(registered&&valid){confirmedMinor+=refund.amountMinor;if(pendingDisposition)requiresDisposition=true;}requestedMinor+=refund.amountMinor;
  return {sequence:refund.sequence,kind:refused?'Возврат невручённой посылки':pre?'Полный до выдачи':post?'Возврат после выдачи':'Вид требует сверки',amountMinor:refund.amountMinor,quantity,
   state:valid&& (refund.state!=='REGISTERED'||registered)?known(refundStateLabels,refund.state,'REVIEW'):labelOf(refundStateLabels,'REVIEW'),createdAt:time(refund.createdAt),observedAt:time(refund.observedAt),
   fiscalRegisteredAt:registered&&valid?time(refund.refundReceipt?.registeredAt):null,...(registered&&valid&&externalValid?{proofKind:'EXTERNAL' as const}:{}),review:refund.reviewCode?known(refundReviewLabels,refund.reviewCode,'UNKNOWN'):null};
 });
 if(confirmedMinor>row.totalMinor||requestedMinor>row.totalMinor||row.state==='REFUNDED'&&(confirmedMinor!==row.totalMinor||pending)||row.state!=='REFUNDED'&&confirmedMinor===row.totalMinor){review=true;financialReview=true;}
 const code=review?'REVIEW':pending?'IN_PROGRESS':confirmedMinor===row.totalMinor?'FULL_REGISTERED':confirmedMinor>0?'PARTIAL_REGISTERED':'NONE';
 return {...labelOf(refundLabels,code),confirmedMinor:financialReview?null:confirmedMinor,requestedMinor,reviewRequired:review||pending,requiresDisposition,
  physical:{quarantinedUnits:physicalReview?null:quarantinedUnits,restockedUnits:physicalReview?null:restockedUnits,scrappedUnits:physicalReview?null:scrappedUnits},items};
}

export function projectCommercialOperatorOrder(row:CommercialOperatorSource,now:Date){
 const intent=row.paymentIntent,order=known(orderLabels,row.state,'UNKNOWN');
 const dispatch=intent?known(dispatchLabels,intent.dispatchState,'UNKNOWN'):null;
 const outcome=intent?.lastOutcome?known(outcomeLabels,intent.lastOutcome,'UNKNOWN'):null;
 const paymentCode=!intent?'NOT_STARTED':intent.state==='AWAITING_EVIDENCE'&&intent.dispatchState==='PREPARED'?'PREPARED':
  ['AWAITING_EVIDENCE','VERIFIED_PAID','VERIFIED_UNPAID','NOT_SENT'].includes(intent.state)?intent.state:'UNKNOWN';
 const paymentState=known(paymentLabels,paymentCode,'UNKNOWN');
 const paid=intent?.state==='VERIFIED_PAID';
 const terminalUnpaid=intent?.state==='VERIFIED_UNPAID'||intent?.state==='NOT_SENT';
 const reviewRequired=Boolean(intent?.reviewAt||intent?.reviewReason||outcome?.code==='REVIEW'||outcome?.code==='LATE_SUCCESS'||
  (['FUNDS_CONFIRMED','REFUNDED'].includes(row.state)&&!paid)||(paid&&!['FUNDS_CONFIRMED','REFUNDED'].includes(row.state))||(terminalUnpaid&&!closed(row.state))||
  (intent&&(intent.amountMinor!==row.totalMinor||intent.currency!==row.currency||
   (['VERIFIED_PAID','VERIFIED_UNPAID'].includes(intent.state)&&(!intent.providerId||!intent.observedAt))||
   (!intent.dispatchState||!['PREPARED','CLAIMED','NOT_SENT'].includes(intent.dispatchState))||
   (intent.lastOutcome&&!Object.hasOwn(outcomeLabels,intent.lastOutcome))||
   (intent.dispatchState==='PREPARED'&&intent.state!=='AWAITING_EVIDENCE')||
   (intent.state==='NOT_SENT'&&intent.dispatchState!=='NOT_SENT')||(intent.dispatchState==='NOT_SENT'&&intent.state!=='NOT_SENT'))));
 const paymentLabel=row.state==='REFUNDED'&&paid?'Средства поступили до возврата':paymentState.label;
 const payment={...paymentState,label:reviewRequired?`${paymentLabel} — требуется сверка`:paymentLabel,dispatch,outcome,providerReferencePresent:Boolean(intent?.providerId),observedAt:time(intent?.observedAt),claimedAt:time(intent?.claimedAt),notSentAt:time(intent?.notSentAt),reviewAt:time(intent?.reviewAt),reviewRequired,
  review:reviewRequired?known(reviewLabels,intent?.reviewReason,'UNKNOWN'):null};
 const stock=stockSummary(row),{prepayment,settlement,fulfillment}=fulfillmentFacts(row,stock,paid,reviewRequired),refund=refundFacts(row,stock);
 const fiscalConflict=reviewRequired&&!paid&&(terminalUnpaid||row.state==='FUNDS_CONFIRMED'||outcome?.code==='SUCCEEDED'||outcome?.code==='LATE_SUCCESS');
 const fiscalCode=fiscalConflict||prepayment.code==='REVIEW'||settlement.code==='REVIEW'?'REVIEW':
  paid||row.state==='FUNDS_CONFIRMED'?prepayment.code!=='REGISTERED'?'AWAITING_CONFIRMATION':settlement.code==='REGISTERED'?'REGISTERED':settlement.code==='NOT_REQUIRED'?'PREPAYMENT_REGISTERED':'SETTLEMENT_PENDING':intent&&!terminalUnpaid?'AWAITING_PAYMENT':'NOT_STARTED';
 const fiscal={...labelOf(fiscalLabels,fiscalCode),prepayment,settlement};
 const reconciliation:ReconciliationCode[]=[];
 if(payment.code==='AWAITING_EVIDENCE'||payment.code==='UNKNOWN')reconciliation.push('PAYMENT_UNCONFIRMED');
 if(reviewRequired)reconciliation.push('PAYMENT_CONFLICT');
 if(outcome?.code==='LATE_SUCCESS'||intent?.reviewReason==='LATE_SUCCESS'||(row.paidAt&&row.paidAt>row.expiresAt))reconciliation.push('LATE_PAYMENT');
 if(['AWAITING_CONFIRMATION','REVIEW','SETTLEMENT_PENDING'].includes(fiscal.code))reconciliation.push('FISCAL_UNCONFIRMED');
 if(row.state==='HELD'&&row.expiresAt<=now)reconciliation.push('RESERVE_EXPIRED');
 if(stock.code==='REVIEW')reconciliation.push('STOCK_REVIEW');
 if(fulfillment.code==='REVIEW')reconciliation.push('FULFILLMENT_REVIEW');
 if(refund.reviewRequired)reconciliation.push('REFUND_REVIEW');
 if(refund.requiresDisposition)reconciliation.push('RETURN_DISPOSITION');
 const s=row.cdekShipment;
 if(row.receivingMethod==='COURIER'&&s&&(s.reviewCode||s.createClaimedAt&&!s.providerId||
   s.cancelClaimedAt&&s.carrierState!=='REMOVED'||s.carrierState==='DELIVERED'&&!row.handovers?.length||
   s.carrierState==='NOT_DELIVERED'&&!row.refundIntents?.some(r=>r.cdekReturn?.kind==='REFUSAL_RETURN'&&commercialOperatorCourierReturnMatches(row,r))))
  reconciliation.push('CARRIER_REVIEW');
 return {orderRef:row.id,shortRef:row.id.slice(0,8),order,payment,fiscal,stock,
  warehouse:{id:row.warehouseId,label:row.warehouseLabel},receiving:{...known(receivingLabels,row.receivingMethod,'UNKNOWN'),locationLabel:row.locationLabel,stageId:row.stageId},
  amounts:{currency:row.currency,goodsMinor:row.goodsMinor,feeMinor:row.feeMinor,totalMinor:row.totalMinor},
  createdAt:row.createdAt.toISOString(),reservedUntil:row.expiresAt.toISOString(),paidAt:time(row.paidAt),closedAt:time(row.closedAt),
  lineCount:row.lines.length,reconciliation:reconciliation.map(code=>labelOf(reconciliationLabels,code)),
  fulfillment,refund:{code:refund.code,label:refund.label,confirmedMinor:refund.confirmedMinor,requestedMinor:refund.requestedMinor,reviewRequired:refund.reviewRequired,requiresDisposition:refund.requiresDisposition,physical:refund.physical}};
}
export type CommercialOperatorOrderRow=ReturnType<typeof projectCommercialOperatorOrder>;
export type CommercialOperatorOrderDetail=CommercialOperatorOrderRow&{refundItems:ReturnType<typeof refundFacts>['items'];lines:{skuCode:string;title:string;variant:string;color:string|null;size:string|null;priceMinor:number;quantity:number;subtotalMinor:number}[]};
export function projectCommercialOperatorDetail(row:CommercialOperatorSource,now:Date):CommercialOperatorOrderDetail{
 return {...projectCommercialOperatorOrder(row,now),refundItems:refundFacts(row,stockSummary(row)).items,lines:row.lines.map(({skuCode,title,variant,color,size,priceMinor,quantity,subtotalMinor})=>({skuCode,title,variant,color,size,priceMinor,quantity,subtotalMinor}))};
}
