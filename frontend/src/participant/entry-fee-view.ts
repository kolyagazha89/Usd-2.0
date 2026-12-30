import {formatMinor,minorToInput,validExponent} from '../admin/country-tariff-model.ts';
export type FeeSelection={stageId:string;carId:string;classIds:string[]};
export function feeSelection(stageId:string|undefined,carId:string,classIds:readonly string[]):FeeSelection|null{
 if(!stageId||!carId||!classIds.length||classIds.some(id=>!id))return null;
 return {stageId,carId,classIds:[...new Set(classIds)].sort()};
}
export type FeeLine={kind:'BASE'|'ADDITIONAL_CLASS';quantity:number;unitMinor:string;totalMinor:string};
export type ParticipantFeeQuote={version:1;stageId:string;seasonId:string;carId:string;seriesCode:string;hostCountryCode:string;currency:{code:string;exponent:number};classIds:string[];lines:FeeLine[];totalMinor:string;status:'PAYMENT_REQUIRED'|'NO_PAYMENT_REQUIRED';digest:string};
export type FeeQuoteState={kind:'idle'|'loading'|'disabled'|'error'}|{kind:'quoted';quote:ParticipantFeeQuote};
const invalid={kind:'error'} as const;
const money=(value:unknown):value is string=>minorToInput(value,0)!==null;
const currency=(code:unknown,exponent:unknown)=>typeof code==='string'&&/^[A-Z]{3}$/.test(code)&&validExponent(exponent);
const text=(value:unknown):value is string=>typeof value==='string'&&value.length>0;
export function readFeeQuote(value:unknown,selection:FeeSelection):FeeQuoteState{
 if(!value||typeof value!=='object')return invalid;
 const answer=value as {status?:unknown;quote?:unknown};
 if(answer.status==='DISABLED'&&answer.quote===undefined)return {kind:'disabled'};
 if(answer.status!=='QUOTED'||!answer.quote||typeof answer.quote!=='object')return invalid;
 const q=answer.quote as ParticipantFeeQuote;
 if(q.version!==1||q.stageId!==selection.stageId||q.carId!==selection.carId||!text(q.seasonId)||!text(q.seriesCode)||!text(q.hostCountryCode)||!currency(q.currency?.code,q.currency?.exponent)||!Array.isArray(q.classIds)||q.classIds.some(id=>!text(id))||JSON.stringify([...q.classIds].sort())!==JSON.stringify(selection.classIds)||!Array.isArray(q.lines)||!money(q.totalMinor)||typeof q.digest!=='string'||!(/^[a-f0-9]{64}$/.test(q.digest)))return invalid;
 if(q.status!==(q.totalMinor==='0'?'NO_PAYMENT_REQUIRED':'PAYMENT_REQUIRED'))return invalid;
 let base=0,additional=0,total=0n;
 for(const line of q.lines){
  if(!line||!Number.isSafeInteger(line.quantity)||line.quantity<1||line.quantity>selection.classIds.length||!money(line.unitMinor)||!money(line.totalMinor)||BigInt(line.unitMinor)*BigInt(line.quantity)!==BigInt(line.totalMinor))return invalid;
  if(line.kind==='BASE')base+=line.quantity;else if(line.kind==='ADDITIONAL_CLASS')additional+=line.quantity;else return invalid;
  total+=BigInt(line.totalMinor);
 }
 if(base!==1||additional!==selection.classIds.length-1||q.lines.length!==(additional?2:1)||total!==BigInt(q.totalMinor))return invalid;
 return {kind:'quoted',quote:q};
}
export const feeQuoteDigest=(state:FeeQuoteState)=>state.kind==='quoted'?state.quote.digest:undefined;
export const feeQuoteReady=(state:FeeQuoteState)=>state.kind==='quoted'||state.kind==='disabled';
export type EntryFeeSummary={status:'UNKNOWN'|'UNPAID'|'PARTIALLY_PAID'|'PAID'|'CREDIT'|'NO_PAYMENT_REQUIRED';cycleStatus?:string;currencyCode?:string;currencyExponent?:number;assessedMinor?:string;collectedMinor?:string;dueMinor?:string;creditMinor?:string};
const unknownFee={label:'Нет подтверждённых данных об оплате',tone:'neutral',hint:'Уточните у организатора на площадке'} as const;
export function feeSummaryView(value:unknown):{label:string;tone:string;hint:string;due?:string;assessed?:string;collected?:string;credit?:string}{
 if(!value||typeof value!=='object')return unknownFee;
 const f=value as EntryFeeSummary;
 if(f.status==='UNKNOWN'||!['ACTIVE','CANCELLED','ARCHIVED'].includes(f.cycleStatus??'')||!currency(f.currencyCode,f.currencyExponent)||!money(f.assessedMinor)||!money(f.collectedMinor)||!money(f.dueMinor)||!money(f.creditMinor))return unknownFee;
 const a=BigInt(f.assessedMinor),c=BigInt(f.collectedMinor),due=BigInt(f.dueMinor),credit=BigInt(f.creditMinor);
 if(due!==(a>c?a-c:0n)||credit!==(c>a?c-a:0n))return unknownFee;
 const expected=credit>0n?'CREDIT':a===0n?'NO_PAYMENT_REQUIRED':due===0n?'PAID':c>0n?'PARTIALLY_PAID':'UNPAID';
 if(f.status!==expected)return unknownFee;
 const fmt=(n:string)=>formatMinor(n,f.currencyExponent,f.currencyCode);
 const label={UNPAID:'Ожидает оплаты',PARTIALLY_PAID:'Частично оплачено',PAID:'Оплачено',CREDIT:'Переплата',NO_PAYMENT_REQUIRED:'Оплата не требуется'}[expected];
 if(f.cycleStatus==='CANCELLED'||f.cycleStatus==='ARCHIVED')return {label:'Расчёт закрыт',tone:'neutral',hint:'История расчёта. Новая оплата не требуется.',assessed:fmt(f.assessedMinor),collected:fmt(f.collectedMinor),credit:credit>0n?fmt(f.creditMinor):undefined};
 return {label,tone:due>0n?'due':credit>0n?'neutral':'paid',hint:due>0n?'Оплата на инспекции':credit>0n?'Уточните переплату у организатора':'',assessed:fmt(f.assessedMinor),collected:fmt(f.collectedMinor),due:due>0n?fmt(f.dueMinor):undefined,credit:credit>0n?fmt(f.creditMinor):undefined};
}
