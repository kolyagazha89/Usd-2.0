import {checkoutPlan,type CheckoutPlan} from './market-provider-test-model.ts';
export type CdekMode='PICKUP_POINT'|'COURIER';
export type CdekPoint={code:string;city:number;address:string};
export type CdekQuote={quoteId:string;environment:'sandbox';goodsMinor:number;deliveryMinor:number;totalMinor:number;currency:'RUB';workingDays:{min:number;max:number};point?:CdekPoint;expiresAt:string};
const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const int=(x:unknown,a:number,b:number):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=a&&x<=b;
const label=(x:unknown,max:number):x is string=>typeof x==='string'&&x.trim().length>0&&x.length<=max&&!/[\x00-\x1f\x7f]/.test(x);
const timestamp=(x:unknown):x is string=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(x)&&Number.isFinite(Date.parse(x));
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(x);
export function cdekAvailability(value:unknown,now=Date.now()){
 if(!object(value)||value.environment!=='sandbox'||!Array.isArray(value.modes)||value.modes.length!==2||!value.modes.includes('PICKUP_POINT')||!value.modes.includes('COURIER')||!timestamp(value.expiresAt)||Date.parse(value.expiresAt)<=now)return null;
 return {expiresAt:value.expiresAt};
}
function cdekPoint(raw:unknown):CdekPoint|null{
 if(!object(raw)||!label(raw.code,50)||!int(raw.city,1,2147483647)||!label(raw.address,300))return null;
 return {code:raw.code,city:raw.city,address:raw.address};
}
export function cdekPoints(raw:unknown):CdekPoint[]|null{
 if(!Array.isArray(raw)||raw.length>100)return null;const rows=raw.map(cdekPoint);if(rows.some(r=>!r)||new Set(rows.map(r=>r?.code)).size!==rows.length)return null;return rows as CdekPoint[];
}
export function cdekQuote(raw:unknown,mode:CdekMode,goodsMinor:number,pointCode?:string,now=Date.now()):CdekQuote|null{
 if(!object(raw)||!uuid(raw.quoteId)||raw.environment!=='sandbox'||raw.currency!=='RUB'||!int(raw.goodsMinor,1,100_000_000)||raw.goodsMinor!==goodsMinor||!int(raw.deliveryMinor,0,100_000_000)||!int(raw.totalMinor,1,200_000_000)||raw.totalMinor!==raw.goodsMinor+raw.deliveryMinor||!timestamp(raw.expiresAt)||Date.parse(raw.expiresAt)<=now||Date.parse(raw.expiresAt)-now>300_000||!object(raw.workingDays)||!int(raw.workingDays.min,0,365)||!int(raw.workingDays.max,raw.workingDays.min,365))return null;
 const point=raw.point===undefined?undefined:cdekPoint(raw.point);if(mode==='PICKUP_POINT'&&(!point||point.code!==pointCode)||mode==='COURIER'&&point!==undefined)return null;
 return {quoteId:raw.quoteId,environment:'sandbox',currency:'RUB',goodsMinor:raw.goodsMinor,deliveryMinor:raw.deliveryMinor,totalMinor:raw.totalMinor,expiresAt:raw.expiresAt,workingDays:{min:raw.workingDays.min,max:raw.workingDays.max},...(point?{point}:{})};
}
export function acceptedCdekPlan(raw:unknown,expected:CdekQuote,priorVersion:number):CheckoutPlan|null{
 if(!object(raw)||raw.quoteId!==expected.quoteId||raw.expiresAt!==expected.expiresAt||!object(raw.workingDays)||raw.workingDays.min!==expected.workingDays.min||raw.workingDays.max!==expected.workingDays.max)return null;
 const actualPoint=raw.point===undefined?undefined:cdekPoint(raw.point);
 if(expected.point?(!actualPoint||actualPoint.code!==expected.point.code||actualPoint.city!==expected.point.city||actualPoint.address!==expected.point.address):raw.point!==undefined)return null;
 const plan=checkoutPlan(raw.plan);if(!plan||plan.method!=='COURIER'||plan.destination!=='CDEK'||plan.version!==priorVersion+1||plan.goodsMinor!==expected.goodsMinor||plan.feeMinor!==expected.deliveryMinor||plan.totalMinor!==expected.totalMinor)return null;
 return plan;
}
export function savedCdekDelivery(raw:unknown,goodsMinor:number,now=Date.now()){
 if(!object(raw)||!uuid(raw.quoteId)||!timestamp(raw.expiresAt)||Date.parse(raw.expiresAt)<=now||Date.parse(raw.expiresAt)-now>300_000||!object(raw.workingDays)||!int(raw.workingDays.min,0,365)||!int(raw.workingDays.max,raw.workingDays.min,365))return null;
 const plan=checkoutPlan(raw.plan);if(!plan||plan.destination!=='CDEK'||plan.method!=='COURIER'||plan.goodsMinor!==goodsMinor)return null;
 const point=raw.point===undefined?undefined:cdekPoint(raw.point);if(raw.point!==undefined&&!point)return null;
 return {quoteId:raw.quoteId,expiresAt:raw.expiresAt,plan,point,workingDays:{min:raw.workingDays.min,max:raw.workingDays.max}};
}
