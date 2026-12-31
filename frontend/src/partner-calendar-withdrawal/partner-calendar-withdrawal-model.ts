import {partnerStagePath,type NationalStage} from '../partner-national-stages/partner-national-stage-model.ts';

export const partnerCalendarWithdrawUiEnabled=(gate:unknown,venue:boolean)=>gate==='partner-calendar-withdraw-v1'&&!venue;
export const calendarWithdrawalPath=(stageId:string)=>partnerStagePath(stageId)+'/calendar-withdrawal';
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const exact=(v:Record<string,unknown>,keys:readonly string[])=>Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);
const digest=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const iso=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const flags=['calendarOnly','registrationAuthorized','resultsAuthorized','financialAuthority','globalAuthority'] as const;
const safeFlags=(v:Record<string,unknown>)=>v.calendarOnly===true&&flags.slice(1).every(k=>v[k]===false);
const blockers=['RELEASE_DISABLED','ALREADY_WITHDRAWN','STAGE_HISTORY_PROTECTED'] as const;
export type WithdrawalBlocker=typeof blockers[number];
export type WithdrawalReceipt={stageId:string;operationId:string;revision:string;publicationReceiptDigest:string;reason:string;receiptDigest:string;replayed:boolean};
export type WithdrawalPreview={stageId:string;status:NationalStage['status'];revision:string;publicationReceiptDigest:string|null;withdrawAuthorized:boolean;blocker:WithdrawalBlocker|null;withdrawal:WithdrawalReceipt|null};
export type WithdrawalCommand={operationId:string;expectedRevision:string;publicationReceiptDigest:string;reason:string};
export const withdrawalBlockerText:Record<WithdrawalBlocker,string>={
 RELEASE_DISABLED:'Отмена календарных этапов пока отключена.',
 ALREADY_WITHDRAWN:'Этап окончательно отменён.',
 STAGE_HISTORY_PROTECTED:'История этапа защищена. Самостоятельная отмена доступна только для опубликованного календарного этапа без связанных операций.'
};
export function withdrawalReason(value:unknown):string|null{
 if(typeof value!=='string'||/[\p{Cc}\p{Bidi_Control}]/u.test(value))return null;
 const canonical=value.trim().normalize('NFC');return canonical.length>=1&&canonical.length<=240?canonical:null;
}
function parseReceipt(raw:unknown,stageId:string):WithdrawalReceipt|null{
 const keys=['stageId','operationId','revision','status','publicationReceiptDigest','reason','receiptDigest','replayed','registrationOpen',...flags];
 if(!record(raw)||!exact(raw,keys)||!safeFlags(raw)||raw.stageId!==stageId||!id(raw.stageId)||raw.status!=='CANCELLED'||raw.registrationOpen!==false||!uuid(raw.operationId)||!iso(raw.revision)||!digest(raw.publicationReceiptDigest)||typeof raw.reason!=='string'||withdrawalReason(raw.reason)!==raw.reason||!digest(raw.receiptDigest)||typeof raw.replayed!=='boolean')return null;
 return {stageId:raw.stageId,operationId:raw.operationId,revision:raw.revision,publicationReceiptDigest:raw.publicationReceiptDigest,reason:raw.reason,receiptDigest:raw.receiptDigest,replayed:raw.replayed};
}
export function parseWithdrawalPreview(raw:unknown,stageId:string):WithdrawalPreview|null{
 if(!id(stageId)||!record(raw)||!exact(raw,['stageId','status','revision','publicationReceiptDigest','withdrawAuthorized','blocker','withdrawal',...flags])||!safeFlags(raw)||raw.stageId!==stageId||!iso(raw.revision)||(raw.publicationReceiptDigest!==null&&!digest(raw.publicationReceiptDigest))||typeof raw.withdrawAuthorized!=='boolean'||(raw.status!=='DRAFT'&&raw.status!=='PUBLISHED'&&raw.status!=='COMPLETED'&&raw.status!=='CANCELLED'))return null;
 const withdrawal=raw.withdrawal===null?null:parseReceipt(raw.withdrawal,stageId);
 if(raw.withdrawal!==null&&(!withdrawal||withdrawal.replayed||withdrawal.publicationReceiptDigest!==raw.publicationReceiptDigest||withdrawal.revision>raw.revision||raw.status!=='CANCELLED'))return null;
 if(raw.withdrawAuthorized){
  if(raw.status!=='PUBLISHED'||raw.blocker!==null||raw.publicationReceiptDigest===null||withdrawal!==null)return null;
 }else if(!blockers.includes(raw.blocker as WithdrawalBlocker)||raw.blocker==='ALREADY_WITHDRAWN'&&(raw.status!=='CANCELLED'||withdrawal===null))return null;
 return {stageId,status:raw.status,revision:raw.revision,publicationReceiptDigest:raw.publicationReceiptDigest as string|null,withdrawAuthorized:raw.withdrawAuthorized,blocker:raw.blocker as WithdrawalBlocker|null,withdrawal};
}
export function withdrawalPreviewMatchesStage(preview:WithdrawalPreview,stage:NationalStage){return preview.stageId===stage.id&&preview.status===stage.status&&preview.revision===stage.revision;}
export function withdrawalCommand(preview:WithdrawalPreview|null,reason:string,operationId:string):WithdrawalCommand|null{
 const canonical=withdrawalReason(reason);
 if(!preview?.withdrawAuthorized||preview.status!=='PUBLISHED'||preview.blocker!==null||preview.withdrawal!==null||!preview.publicationReceiptDigest||!canonical||!uuid(operationId))return null;
 return {operationId,expectedRevision:preview.revision,publicationReceiptDigest:preview.publicationReceiptDigest,reason:canonical};
}
function matchesReceipt(receipt:WithdrawalReceipt,command:WithdrawalCommand){return receipt.operationId===command.operationId&&receipt.revision>command.expectedRevision&&receipt.publicationReceiptDigest===command.publicationReceiptDigest&&receipt.reason===command.reason;}
export function confirmsWithdrawalReceipt(raw:unknown,stageId:string,command:WithdrawalCommand):WithdrawalReceipt|null{
 const receipt=parseReceipt(raw,stageId);return receipt&&!receipt.replayed&&matchesReceipt(receipt,command)?receipt:null;
}
export function confirmsWithdrawalReadback(next:WithdrawalPreview|null,stageId:string,command:WithdrawalCommand,ack:WithdrawalReceipt|null){
 const receipt=next?.withdrawal;
 return !!next&&next.stageId===stageId&&next.status==='CANCELLED'&&next.blocker==='ALREADY_WITHDRAWN'&&!!receipt&&matchesReceipt(receipt,command)&&(!ack||receipt.stageId===ack.stageId&&receipt.receiptDigest===ack.receiptDigest&&receipt.revision===ack.revision);
}
