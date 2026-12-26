export type ProviderAttemptState='SUBMITTED'|'PENDING'|'SUCCEEDED'|'CANCELED'|'LATE_SUCCESS'|'REVIEW';
export type ProviderFiscalState='UNVERIFIED'|'AWAITING'|'REGISTERED'|'REVIEW';
export type ProviderAvailability={available:boolean;existing:boolean};
export type ProviderAttempt={test:true;orderId:string;version:number;state:ProviderAttemptState;fiscalState:ProviderFiscalState;confirmationUrl?:string;fulfillmentAvailable?:true};
const states:ProviderAttemptState[]=['SUBMITTED','PENDING','SUCCEEDED','CANCELED','LATE_SUCCESS','REVIEW'];
const fiscalStates:ProviderFiscalState[]=['UNVERIFIED','AWAITING','REGISTERED','REVIEW'];
const record=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
export function providerAvailability(raw:unknown):ProviderAvailability|null{
 if(!record(raw)||typeof raw.available!=='boolean'||typeof raw.existing!=='boolean'||raw.available&&raw.existing)return null;
 return {available:raw.available,existing:raw.existing};
}
export function providerConfirmationUrl(value:unknown):string|null{
 if(typeof value!=='string')return null;
 try{const u=new URL(value);return u.protocol==='https:'&&['yoomoney.ru','yookassa.ru'].includes(u.hostname)&&!u.port&&!u.username&&!u.password&&u.pathname.startsWith('/checkout/')?u.href:null;}catch{return null;}
}
export function providerAttempt(raw:unknown,orderId:string,version?:number):ProviderAttempt|null{
 if(!record(raw)||raw.test!==true||raw.orderId!==orderId||typeof raw.version!=='number'||!Number.isSafeInteger(raw.version)||raw.version<1||raw.version>2147483647||version!==undefined&&raw.version!==version||!states.includes(raw.state as ProviderAttemptState)||!fiscalStates.includes(raw.fiscalState as ProviderFiscalState))return null;
 const link=raw.state==='PENDING'?providerConfirmationUrl(raw.confirmationUrl):null;
 return {test:true,orderId,version:raw.version,state:raw.state as ProviderAttemptState,fiscalState:raw.fiscalState as ProviderFiscalState,...(link?{confirmationUrl:link}:{}),...(raw.fulfillmentAvailable===true&&raw.state==='SUCCEEDED'&&raw.fiscalState==='REGISTERED'?{fulfillmentAvailable:true as const}:{})};
}
export function providerCaption(a:ProviderAttempt){
 return {SUBMITTED:'Попытка зарегистрирована, результат ещё не подтверждён.',PENDING:'Тестовая оплата ожидает подтверждения в ЮKassa.',SUCCEEDED:'ЮKassa подтвердила тестовую операцию. Заказ USD и остатки не изменены.',CANCELED:'ЮKassa отменила тестовую операцию. Заказ USD не считается оплаченным.',LATE_SUCCESS:'Успех обнаружен после срока резерва. Требуется сверка, товар не выдан.',REVIEW:'Данные требуют ручной сверки. Товар не выдан.'}[a.state];
}
export const providerFiscalCaption=(state:ProviderFiscalState)=>({UNVERIFIED:'Чек ещё не проверен',AWAITING:'Чек ожидает сверки',REGISTERED:'Тестовый чек подтверждён',REVIEW:'Чек требует ручной сверки'}[state]);

export type CheckoutQuote={method:'PICKUP'|'EVENT'|'COURIER';destination:string|null;eventId?:string|null;locationLabel:string;goodsMinor:number;feeMinor:number;totalMinor:number;currency:'RUB'};
export type CheckoutPlan=CheckoutQuote&{id:string;version:number};
export type CheckoutChoices={enabled:boolean;options:CheckoutQuote[];plan:CheckoutPlan|null;state?:'HELD'|'CANCELLED'|'EXPIRED'|'TEST_PAID';providerTest?:boolean;deliveryTest?:boolean;acceptedDelivery?:unknown};
const money=(n:unknown,min:number,max:number):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=min&&n<=max;
const label=(v:unknown,max:number):v is string=>typeof v==='string'&&v.trim().length>0&&v.length<=max&&!/[\x00-\x1f\x7f]/.test(v);
function checkoutQuote(raw:unknown):CheckoutQuote|null{
 if(!record(raw)||!['PICKUP','EVENT','COURIER'].includes(raw.method as string)||raw.currency!=='RUB'||!label(raw.locationLabel,300)||!money(raw.goodsMinor,1,100_000_000)||!money(raw.feeMinor,0,100_000_000)||!money(raw.totalMinor,1,200_000_000)||raw.goodsMinor+raw.feeMinor!==raw.totalMinor)return null;
 if(raw.destination!=null&&!label(raw.destination,128)||raw.eventId!=null&&!label(raw.eventId,128))return null;
 if(raw.method==='EVENT'&&!label(raw.eventId,128)||raw.method==='COURIER'&&!label(raw.destination,128)||raw.method!=='EVENT'&&raw.eventId!=null||raw.method!=='COURIER'&&raw.destination!=null)return null;
 return {method:raw.method as CheckoutQuote['method'],destination:(raw.destination??null) as string|null,eventId:(raw.eventId??null) as string|null,locationLabel:raw.locationLabel,goodsMinor:raw.goodsMinor,feeMinor:raw.feeMinor,totalMinor:raw.totalMinor,currency:'RUB'};
}
export function checkoutPlan(raw:unknown):CheckoutPlan|null{
 const quote=checkoutQuote(raw);if(!quote||!record(raw)||!label(raw.id,128)||!money(raw.version,1,2147483647))return null;
 return {...quote,id:raw.id,version:raw.version};
}
/** An invalid or downgraded authenticated reply must never expose legacy payment actions. */
export function checkoutChoices(raw:unknown,knownProvider=false):CheckoutChoices|null{
 if(!record(raw)||typeof raw.enabled!=='boolean'||!Array.isArray(raw.options)||!Object.hasOwn(raw,'plan')||Object.hasOwn(raw,'providerTest')&&typeof raw.providerTest!=='boolean'||Object.hasOwn(raw,'deliveryTest')&&typeof raw.deliveryTest!=='boolean'||knownProvider&&raw.providerTest!==true)return null;
 if(raw.state!==undefined&&!['HELD','CANCELLED','EXPIRED','TEST_PAID'].includes(raw.state as string))return null;
 const options=raw.options.map(checkoutQuote);if(options.some(q=>!q))return null;
 const plan=raw.plan===null?null:checkoutPlan(raw.plan);if(raw.plan!==null&&!plan)return null;
 return {enabled:raw.enabled,options:options as CheckoutQuote[],plan,state:raw.state as CheckoutChoices['state'],...(typeof raw.providerTest==='boolean'?{providerTest:raw.providerTest}:{}),...(typeof raw.deliveryTest==='boolean'?{deliveryTest:raw.deliveryTest}:{}),...(Object.hasOwn(raw,'acceptedDelivery')?{acceptedDelivery:raw.acceptedDelivery}:{})};
}

export function confirmedProviderFulfillment(raw:unknown,orderId:string):boolean{
 return record(raw)&&raw.test===true&&raw.orderId===orderId&&label(raw.eventId,128)&&raw.state==='TEST_PAID'&&typeof raw.replay==='boolean';
}
