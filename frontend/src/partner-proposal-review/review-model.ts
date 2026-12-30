export const route='/admin/partner-event-proposals';
export const endpoint='/competition-contexts/admin/partner-event-proposals';
export const statuses=['PENDING','APPROVED_DRAFT','REJECTED','ALL'] as const;
export type Status=typeof statuses[number];
export type Decision='APPROVED_DRAFT'|'REJECTED';
export type Scope={countryCode:string;seriesCode:string;seasonId:string};
export type Receipt={decision:Decision;operationId:string;proposalRevision:string;proposalReceiptDigest:string;receiptDigest:string;stageId:string|null;stageNumber:number|null;reason:string|null;createdAt:string};
export type Item=Scope&{id:string;ownerId:string;name:string;city:string|null;calendarDate:string;revision:string;generation:number;receiptDigest:string;updatedAt:string;review:Receipt|null};
export type Detail=Item&{reviewEnabled:boolean};
export type Queue={items:Item[];nextCursor:string|null;reviewEnabled:boolean};
export type Command={operationId:string;expectedRevision:string;expectedReceiptDigest:string;expectedCountryCode:string;expectedSeriesCode:string;expectedSeasonId:string;decision:Decision;reason:string|null};
const obj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x);
const id=(x:unknown):x is string=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const digest=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const instant=(x:unknown):x is string=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const date=(x:unknown):x is string=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&instant(x+'T00:00:00.000Z');
const text=(x:unknown,max:number):x is string=>typeof x==='string'&&x.trim()===x&&x.length>0&&x.length<=max&&!/[\p{Cc}\p{Bidi_Control}]/u.test(x)&&x.normalize('NFC')===x;
const flags=(x:Record<string,unknown>)=>['publicationAuthorized','financialAuthority','registrationAuthorized','globalAuthority'].every(k=>x[k]===false);
const gate=(x:Record<string,unknown>)=>flags(x)&&x.approvalPreflightRequired===true&&typeof x.reviewEnabled==='boolean';
export function validScope(x:unknown):x is Scope&Record<string,unknown>{return obj(x)&&typeof x.countryCode==='string'&&/^[A-Z]{2}$/.test(x.countryCode)&&x.countryCode!=='RU'&&typeof x.seriesCode==='string'&&/^[A-Z][A-Z0-9_-]{1,31}$/.test(x.seriesCode)&&!['RU','INT'].includes(x.seriesCode)&&id(x.seasonId)}
export const sameScope=(a:Scope,b:Scope)=>a.countryCode===b.countryCode&&a.seriesCode===b.seriesCode&&a.seasonId===b.seasonId;
function receipt(x:unknown):Receipt|null{
 if(!obj(x)||!flags(x)||!uuid(x.operationId)||!uuid(x.proposalRevision)||!digest(x.proposalReceiptDigest)||!digest(x.receiptDigest)||!instant(x.createdAt)||(x.reason!==null&&!text(x.reason,1000)))return null;
 if(x.decision==='APPROVED_DRAFT'){if(!uuid(x.stageId)||typeof x.stageNumber!=='number'||!Number.isInteger(x.stageNumber)||x.stageNumber<1||x.stageNumber>999)return null}
 else if(x.decision!=='REJECTED'||x.stageId!==null||x.stageNumber!==null||!text(x.reason,1000))return null;
 return {decision:x.decision,operationId:x.operationId,proposalRevision:x.proposalRevision,proposalReceiptDigest:x.proposalReceiptDigest,receiptDigest:x.receiptDigest,stageId:x.stageId,stageNumber:x.stageNumber as number|null,reason:x.reason as string|null,createdAt:x.createdAt};
}
function item(x:unknown,scope:Scope):Item|null{
 if(!obj(x)||!validScope(x)||!sameScope(x,scope)||!uuid(x.id)||!id(x.ownerId)||!text(x.name,160)||(x.city!==null&&!text(x.city,120))||!date(x.calendarDate)||!uuid(x.revision)||!digest(x.receiptDigest)||!instant(x.updatedAt)||typeof x.generation!=='number'||!Number.isInteger(x.generation)||x.generation<1||x.generation>256)return null;
 const review=x.review===null?null:receipt(x.review);if(x.review!==null&&(!review||review.proposalRevision!==x.revision||review.proposalReceiptDigest!==x.receiptDigest))return null;
 return {...scope,id:x.id,ownerId:x.ownerId,name:x.name,city:x.city as string|null,calendarDate:x.calendarDate,revision:x.revision,generation:x.generation,receiptDigest:x.receiptDigest,updatedAt:x.updatedAt,review};
}
export function parseQueue(x:unknown,scope:Scope,status:Status):Queue|null{
 if(!obj(x)||!validScope(scope)||!gate(x)||!Array.isArray(x.items)||x.items.length>50||(x.nextCursor!==null&&(typeof x.nextCursor!=='string'||!/^[A-Za-z0-9_-]{1,512}$/.test(x.nextCursor)||x.items.length!==50)))return null;
 const items:Item[]=[],seen=new Set<string>();for(const raw of x.items){const p=item(raw,scope);if(!p||seen.has(p.id)||status!=='ALL'&&(p.review?.decision??'PENDING')!==status)return null;seen.add(p.id);items.push(p)}
 return {items,nextCursor:x.nextCursor as string|null,reviewEnabled:x.reviewEnabled as boolean};
}
export function parseDetail(x:unknown,scope:Scope,proposalId:string):Detail|null{if(!obj(x)||!gate(x))return null;const p=item(x,scope);return p?.id===proposalId?{...p,reviewEnabled:x.reviewEnabled as boolean}:null}
export function queuePath(scope:Scope,status:Status,cursor:string|null=null){if(!validScope(scope)||!statuses.includes(status))throw Error('Invalid scope');return endpoint+'?'+new URLSearchParams({...scope,status,...(cursor?{cursor}:{})})}
export function detailPath(proposalId:string){if(!uuid(proposalId))throw Error('Invalid proposal');return endpoint+'/'+encodeURIComponent(proposalId)}
export function command(p:Detail,decision:Decision,reason:string,op:string):Command|null{
 const value=reason.trim().normalize('NFC')||null;if(!p.reviewEnabled||p.review||!uuid(op)||!['APPROVED_DRAFT','REJECTED'].includes(decision)||(value!==null&&!text(value,1000))||(decision==='REJECTED'&&!value))return null;
 return {operationId:op,expectedRevision:p.revision,expectedReceiptDigest:p.receiptDigest,expectedCountryCode:p.countryCode,expectedSeriesCode:p.seriesCode,expectedSeasonId:p.seasonId,decision,reason:value};
}
export function confirms(r:Receipt|null,c:Command){return !!r&&r.operationId===c.operationId&&r.proposalRevision===c.expectedRevision&&r.proposalReceiptDigest===c.expectedReceiptDigest&&r.decision===c.decision&&r.reason===c.reason}
export function parseWrite(x:unknown,c:Command):Receipt|null{if(!obj(x)||typeof x.replayed!=='boolean')return null;const r=receipt(x);return confirms(r,c)?r:null}
export const uiEnabled=(value:unknown,venue:boolean)=>!venue&&value==='proposal-central-review-v1';

/** An explicit second, GET-only reconciliation is needed before a new operation.
 * A valid write receipt contradicted by a PENDING projection can never release the lock. */
export function reconciliationOutcome(detail:Detail|null,queue:Queue|null,c:Command,postConfirmed:boolean):'CONFIRMED'|'OTHER_TERMINAL'|'FRESH_PENDING'|'HOLD'{
 if(!detail||detail.countryCode!==c.expectedCountryCode||detail.seriesCode!==c.expectedSeriesCode||detail.seasonId!==c.expectedSeasonId)return 'HOLD';
 if(detail.review)return confirms(detail.review,c)?'CONFIRMED':postConfirmed?'HOLD':'OTHER_TERMINAL';
 if(postConfirmed||!detail.reviewEnabled||!queue?.reviewEnabled)return 'HOLD';
 const exact=queue.items.find(p=>p.id===detail.id);
 return exact&&!exact.review&&sameScope(exact,detail)&&exact.revision===detail.revision&&exact.receiptDigest===detail.receiptDigest?'FRESH_PENDING':'HOLD';
}
