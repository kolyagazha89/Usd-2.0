import {parseMinor,validExponent} from './country-tariff-model.ts';

type Row=Record<string,unknown>;
const obj=(value:unknown):value is Row=>!!value&&typeof value==='object'&&!Array.isArray(value);
const id=(value:unknown):value is string=>typeof value==='string'&&value.length>0&&value.length<=256&&value.trim()===value;
const currencyCode=(value:unknown):value is string=>typeof value==='string'&&/^[A-Z]{3}$/.test(value);
export const minor=(value:unknown):value is string=>typeof value==='string'&&/^(?:0|[1-9]\d{0,15})$/.test(value)&&BigInt(value)<=9007199254740991n;
export type OnSiteSelection={stageId:string;carId:string;participantId:string;classIds:string[]};
export function quoteSelection(input:OnSiteSelection):string|null{
 if(!id(input.stageId)||!id(input.carId)||!id(input.participantId)||!Array.isArray(input.classIds)||!input.classIds.length||input.classIds.length>100||input.classIds.some(x=>!id(x))||new Set(input.classIds).size!==input.classIds.length)return null;
 return JSON.stringify([input.stageId,input.carId,input.participantId,[...input.classIds].sort()]);
}
export type FeeQuote={version:number;stageId:string;seasonId:string;carId:string;seriesCode:string;hostCountryCode:string;currency:{code:string;exponent:number};classIds:string[];lines:{kind:'BASE'|'ADDITIONAL_CLASS';quantity:number;unitMinor:string;totalMinor:string}[];totalMinor:string;status:'PAYMENT_REQUIRED'|'NO_PAYMENT_REQUIRED';digest:string};
export type OnSiteQuote={status:'DISABLED'}|{status:'QUOTED';quote:FeeQuote};
export function parseOnSiteQuote(value:unknown,input:OnSiteSelection):OnSiteQuote|null{
 if(!obj(value)||!quoteSelection(input))return null;
 if(value.status==='DISABLED')return {status:'DISABLED'};
 const q=value.quote;
 if(value.status!=='QUOTED'||!obj(q)||q.version!==1||q.stageId!==input.stageId||q.carId!==input.carId||!id(q.seasonId)||!id(q.seriesCode)||typeof q.hostCountryCode!=='string'||!/^[A-Z]{2}$/.test(q.hostCountryCode)||!obj(q.currency)||!currencyCode(q.currency.code)||!validExponent(q.currency.exponent)||!Array.isArray(q.classIds)||q.classIds.some(x=>!id(x))||JSON.stringify([...q.classIds].sort())!==JSON.stringify([...input.classIds].sort())||!Array.isArray(q.lines)||!minor(q.totalMinor)||!['PAYMENT_REQUIRED','NO_PAYMENT_REQUIRED'].includes(String(q.status))||typeof q.digest!=='string'||!/^[a-f0-9]{64}$/.test(q.digest))return null;
 let sum=0n;let count=0;let bases=0;let extras=0;
 for(const line of q.lines){if(!obj(line)||!['BASE','ADDITIONAL_CLASS'].includes(String(line.kind))||typeof line.quantity!=='number'||!Number.isInteger(line.quantity)||line.quantity<1||line.quantity>100||!minor(line.unitMinor)||!minor(line.totalMinor)||BigInt(line.unitMinor)*BigInt(line.quantity)!==BigInt(line.totalMinor))return null;
  if(line.kind==='BASE'){if(line.quantity!==1)return null;bases++}else extras++;
  sum+=BigInt(line.totalMinor);count+=line.quantity;
 }
 if(bases!==1||extras!==(input.classIds.length>1?1:0)||count!==input.classIds.length||sum!==BigInt(q.totalMinor)||(q.totalMinor==='0')!==(q.status==='NO_PAYMENT_REQUIRED'))return null;
 return {status:'QUOTED',quote:q as unknown as FeeQuote};
}
export function feeSubmission(value:OnSiteQuote|null,confirmed:boolean):{feeQuoteDigest?:string}|null{
 if(!value)return null;return value.status==='DISABLED'?{}:confirmed?{feeQuoteDigest:value.quote.digest}:null;
}
export type FeeStatus='UNPAID'|'PARTIALLY_PAID'|'PAID'|'CREDIT'|'NO_PAYMENT_REQUIRED';
export type KnownFee={status:FeeStatus;cycleId:string;assessmentId:string;revision:number;cycleStatus:string;currencyCode:string;currencyExponent:number;assessedMinor:string;collectedMinor:string;dueMinor:string;creditMinor:string};
export type InspectionFee={status:'UNKNOWN'}|KnownFee;
export function parseInspectionSummary(value:unknown):InspectionFee|null{
 if(!obj(value))return null;
 if(value.status==='UNKNOWN')return {status:'UNKNOWN'};
 if(!['UNPAID','PARTIALLY_PAID','PAID','CREDIT','NO_PAYMENT_REQUIRED'].includes(String(value.status))||!id(value.cycleId)||!id(value.assessmentId)||typeof value.revision!=='number'||!Number.isSafeInteger(value.revision)||value.revision<1||!id(value.cycleStatus)||!currencyCode(value.currencyCode)||!validExponent(value.currencyExponent)||!minor(value.assessedMinor)||!minor(value.collectedMinor)||!minor(value.dueMinor)||!minor(value.creditMinor))return null;
 const due=BigInt(value.assessedMinor)-BigInt(value.collectedMinor);
 if(BigInt(value.dueMinor)!==(due>0n?due:0n)||BigInt(value.creditMinor)!==(due<0n?-due:0n))return null;
 const expected=due<0n?'CREDIT':due===0n?(value.assessedMinor==='0'?'NO_PAYMENT_REQUIRED':'PAID'):(value.collectedMinor==='0'?'UNPAID':'PARTIALLY_PAID');
 if(value.status!==expected)return null;
 return value as unknown as KnownFee;
}
export type Receipt={id:string;cycleId:string;assessmentId:string;assessmentRevision:number;kind:'COLLECTION'|'CORRECTION_REVERSAL'|'REFUND';amountMinor:string;currencyCode:string;currencyExponent:number;tender:string|null;occurredAt:string|null;recordedAt:string;remainingAdjustableMinor:string|null;originalCollectionId:string|null;reason:string|null;evidenceRef:string|null;operationId:string};
export type FeeOperation='collect'|'correction-reversal'|'refund';
export type OperationDraft={confirmed:boolean;evidenceRef:string;tender?:string;occurredAt?:string;amount?:string;reason?:string;originalCollection?:{id:string;kind:string;cycleId:string;remainingAdjustableMinor:string|null;currencyCode:string;currencyExponent:number}};
const validIso=(value:unknown):value is string=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)&&!Number.isNaN(Date.parse(value))&&new Date(value).toISOString()===value;
export function localOccurrenceToIso(value:string):string|null{
 if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value))return null;
 const date=new Date(value);
 if(Number.isNaN(date.getTime()))return null;
 const pad=(n:number)=>String(n).padStart(2,'0');
 const actual=date.getFullYear()+'-'+pad(date.getMonth()+1)+'-'+pad(date.getDate())+'T'+pad(date.getHours())+':'+pad(date.getMinutes());
 return actual===value?date.toISOString():null;
}
export function buildInspectionOperation(fee:InspectionFee|null,operationId:string,kind:FeeOperation,input:OperationDraft):Record<string,unknown>|null{
 if(!fee||fee.status==='UNKNOWN'||!id(operationId)||input.confirmed!==true||typeof input.evidenceRef!=='string'||!/^[A-Za-z0-9._:/-]{1,128}$/.test(input.evidenceRef.trim()))return null;
 const common={operationId,cycleId:fee.cycleId,assessmentId:fee.assessmentId,revision:fee.revision,currencyCode:fee.currencyCode,currencyExponent:fee.currencyExponent,evidenceRef:input.evidenceRef.trim(),confirmed:true};
 const actualMoney=kind!=='correction-reversal';
 if(actualMoney&&(!['CASH','CARD','BANK_TRANSFER','OTHER'].includes(String(input.tender))||!validIso(input.occurredAt)))return null;
 const actual=actualMoney?{tender:input.tender,occurredAt:input.occurredAt}:{};
 if(kind==='collect'){if(fee.cycleStatus!=='ACTIVE'||fee.dueMinor==='0')return null;return {...common,amountMinor:fee.dueMinor,...actual}}
 const original=input.originalCollection,amount=parseMinor(input.amount??'',fee.currencyExponent),reason=input.reason?.trim();
 if(!original||original.kind!=='COLLECTION'||original.cycleId!==fee.cycleId||!id(original.id)||original.currencyCode!==fee.currencyCode||original.currencyExponent!==fee.currencyExponent||!minor(original.remainingAdjustableMinor)||amount===null||amount==='0'||BigInt(amount)>BigInt(original.remainingAdjustableMinor)||BigInt(amount)>BigInt(fee.collectedMinor)||!reason||reason.length>500)return null;
 return {...common,amountMinor:amount,...actual,originalCollectionId:original.id,reason};
}

/** Confirmation belongs to the exact authoritative read and visible amount,
 * not simply to the fact a checkbox was previously checked. The operation
 * identifier is generated only when sending; actual confirmed fields remain. */
export function inspectionConfirmationKey(fee:InspectionFee|null,kind:FeeOperation,input:OperationDraft,readKey:string):string|null{
 if(!fee||fee.status==='UNKNOWN'||!readKey)return null;
 const body=buildInspectionOperation(fee,'preview',kind,{...input,confirmed:true});
 if(!body)return null;
 return JSON.stringify([readKey,fee.status,fee.cycleStatus,fee.assessedMinor,fee.collectedMinor,fee.dueMinor,fee.creditMinor,kind,input.originalCollection?.remainingAdjustableMinor??null,body]);
}

export function receiptMatchesOperation(receipt:unknown,kind:FeeOperation,body:Record<string,unknown>):boolean{
 if(!obj(receipt)||!id(receipt.id)||receipt.operationId!==body.operationId||receipt.cycleId!==body.cycleId||receipt.assessmentId!==body.assessmentId||receipt.assessmentRevision!==body.revision||receipt.amountMinor!==body.amountMinor||receipt.currencyCode!==body.currencyCode||receipt.currencyExponent!==body.currencyExponent||receipt.kind!==(kind==='collect'?'COLLECTION':kind==='refund'?'REFUND':'CORRECTION_REVERSAL'))return false;
 if(kind!=='correction-reversal'&&(receipt.tender!==body.tender||receipt.occurredAt!==body.occurredAt))return false;
 if(kind!=='collect'&&(receipt.originalCollectionId!==body.originalCollectionId||receipt.reason!==body.reason))return false;
 return receipt.evidenceRef===body.evidenceRef;
}

const offlineJournalWarning='Есть незавершённый офлайн-журнал. Завершите сверку до фиксации оплаты.';
export function collectionBlockMessage(reason:unknown):string{
 if(reason==='FEE_VENUE_RECONCILIATION_REQUIRED'||reason==='VENUE_V1_FEE_STAGE')return offlineJournalWarning;
 return reason===undefined||reason===null||reason===''?'':'Фиксация оплаты временно недоступна. Обновите данные и проверьте состояние начисления.';
}
function feeErrorHasCode(error:unknown,code:string):boolean{
 if(!obj(error))return false;
 const body=obj(error.responseBody)?error.responseBody:null;
 return body?.code===code||body?.message===code||(typeof error.message==='string'&&error.message.includes(code));
}
export function inspectionConflictMessage(error:unknown):string{
 if(feeErrorHasCode(error,'FEE_VENUE_RECONCILIATION_REQUIRED')||feeErrorHasCode(error,'VENUE_V1_FEE_STAGE'))return offlineJournalWarning;
 if(feeErrorHasCode(error,'ENTRY_FEE_EVIDENCE_ALREADY_RECORDED'))return 'Этот документ/референс уже зарегистрирован. Проверьте историю платежей; не создавайте новый номер для той же операции.';
 return '';
}
export function onsiteQuoteConflictMessage(error:unknown):string{
 if(!obj(error)||error.status!==409)return '';
 if(feeErrorHasCode(error,'FEE_VENUE_RECONCILIATION_REQUIRED')||feeErrorHasCode(error,'VENUE_V1_FEE_STAGE'))return offlineJournalWarning;
 if(feeErrorHasCode(error,'FEE_TARIFF_UNAVAILABLE'))return 'Тариф участия временно недоступен. Дождитесь актуального расчёта перед новой отправкой регистрации.';
 if(feeErrorHasCode(error,'FEE_QUOTE_CHANGED')||feeErrorHasCode(error,'FEE_QUOTE_REQUIRED'))return 'Тариф изменился или требует нового расчёта. Проверьте обновлённую сумму и подтвердите регистрацию ещё раз.';
 return '';
}
