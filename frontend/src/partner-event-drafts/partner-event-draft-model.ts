import type {RegionalStaffAssignment} from '../admin/regional-staff-draft-model.ts';
export const partnerEventDraftPath='/participant/partner-event-drafts';
export const partnerProposalBase='/competition-contexts/partner/event-drafts';
export const partnerEventDraftUiEnabled=(gate:unknown,venue:boolean)=>gate==='partner-event-draft-v1'&&!venue;
export const partnerCapability='OWN_NATIONAL_EVENT_PROPOSAL_DRAFT_V1';
const flags=['capability','stageCreationAuthorized','publishAuthorized','financialAuthority','globalAuthority'] as const;
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const exact=(v:Record<string,unknown>,keys:readonly string[])=>Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const hasFlags=(v:Record<string,unknown>)=>v.capability===partnerCapability&&flags.slice(1).every(k=>v[k]===false);
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);
const digest=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const release=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{40}$/.test(v);
const country=(v:unknown):v is string=>typeof v==='string'&&v!=='RU'&&/^[A-Z]{2}$/.test(v);
const series=(v:unknown):v is string=>typeof v==='string'&&v!=='RU'&&v!=='INT'&&/^[A-Z][A-Z0-9_-]{1,31}$/.test(v);
const integer=(v:unknown,min:number,max:number):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max;
const instant=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const text=(v:unknown,max:number):string|null=>typeof v==='string'&&!/[\p{Cc}\p{Bidi_Control}]/u.test(v)&&v.trim().normalize('NFC').length>0&&v.trim().normalize('NFC').length<=max?v.trim().normalize('NFC'):null;
const canonicalText=(v:unknown,max:number):v is string=>typeof v==='string'&&text(v,max)===v;
const civil=(v:unknown,year:number):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number(v.slice(0,4))===year&&Number.isFinite(Date.parse(v+'T12:00:00Z'))&&new Date(v+'T12:00:00Z').toISOString().slice(0,10)===v;
export const civilDateLabel=(value:unknown,year:number)=>civil(value,year)?new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(value+'T12:00:00Z')):null;
type Scope={countryCode:string;seriesCode:string};
type Preparation=Scope&{calendarOperationId:string;calendarReceiptDigest:string;draftRevision:string;policyDigest:string};
export type AuthorityKind='ACTIVE_DRAFT_ONLY'|'REVOKED_DRAFT_ONLY';
type AuthorityReceipt=Preparation&{status:AuthorityKind;userId:string;operationId:string;generation:1|2;previousOperationId:string|null;previousReceiptDigest:string|null;activationReleaseSha:string;receiptDigest:string;revokedSessionCount:number;replayed:boolean;releaseEnabled:boolean;source:'GET'|'POST'};
export type PartnerAuthority={status:'NONE';userId:string;releaseEnabled:boolean;preparation:Preparation|null;source:'GET'}|AuthorityReceipt;
export type AuthorityCommand={kind:AuthorityKind;operationId:string;expectedGeneration:0|1;previousOperationId:string|null;previousReceiptDigest:string|null;calendarOperationId:string;calendarReceiptDigest:string;draftRevision:string;policyDigest:string};
const prepKeys=['calendarOperationId','calendarReceiptDigest','countryCode','seriesCode','draftRevision','policyDigest'];
function readPreparation(v:unknown):Preparation|null{
 if(!object(v)||!uuid(v.calendarOperationId)||!digest(v.calendarReceiptDigest)||!country(v.countryCode)||!series(v.seriesCode)||!uuid(v.draftRevision)||!digest(v.policyDigest))return null;
 return {calendarOperationId:v.calendarOperationId,calendarReceiptDigest:v.calendarReceiptDigest,countryCode:v.countryCode,seriesCode:v.seriesCode,draftRevision:v.draftRevision,policyDigest:v.policyDigest};
}
export function parsePartnerAuthority(raw:unknown,userId:string,source:'GET'|'POST'):PartnerAuthority|null{
 if(!object(raw)||!id(userId)||raw.userId!==userId||!hasFlags(raw)||typeof raw.releaseEnabled!=='boolean')return null;
 if(raw.status==='NONE'){
  if(source!=='GET'||!exact(raw,['status','userId','releaseEnabled','preparation',...flags]))return null;
  const preparation=raw.preparation===null?null:readPreparation(raw.preparation);
  if(raw.preparation!==null&&(!preparation||!object(raw.preparation)||!exact(raw.preparation,prepKeys)||!raw.releaseEnabled))return null;
  return {status:'NONE',userId,releaseEnabled:raw.releaseEnabled,preparation,source};
 }
 if(raw.status!=='ACTIVE_DRAFT_ONLY'&&raw.status!=='REVOKED_DRAFT_ONLY')return null;
 const keys=['status','userId','operationId','generation','previousOperationId','previousReceiptDigest',...prepKeys,'activationReleaseSha','receiptDigest','revokedSessionCount','replayed','releaseEnabled','currentDraftAuthority',...flags];
 if(!exact(raw,source==='GET'?[...keys,'preparation']:keys)||(source==='GET'&&raw.preparation!==null)||raw.currentDraftAuthority!=='NOT_EVALUATED')return null;
 const p=readPreparation(raw),active=raw.status==='ACTIVE_DRAFT_ONLY';
 if(!p||!uuid(raw.operationId)||raw.generation!==(active?1:2)||!release(raw.activationReleaseSha)||!digest(raw.receiptDigest)||
    !integer(raw.revokedSessionCount,0,Number.MAX_SAFE_INTEGER)||typeof raw.replayed!=='boolean'||(source==='GET'&&raw.replayed!==false)||
    (active?(raw.previousOperationId!==null||raw.previousReceiptDigest!==null):(!uuid(raw.previousOperationId)||!digest(raw.previousReceiptDigest)||raw.previousOperationId===raw.operationId)))return null;
 return {...p,status:raw.status,userId,operationId:raw.operationId,generation:raw.generation as 1|2,previousOperationId:raw.previousOperationId as string|null,previousReceiptDigest:raw.previousReceiptDigest as string|null,activationReleaseSha:raw.activationReleaseSha,receiptDigest:raw.receiptDigest,revokedSessionCount:raw.revokedSessionCount,replayed:raw.replayed,releaseEnabled:raw.releaseEnabled,source};
}
function matchesAssignment(p:Preparation,a:RegionalStaffAssignment|null){return !!a&&a.role==='PARTNER'&&a.stageId===null&&a.countryCode===p.countryCode&&a.seriesCode===p.seriesCode&&a.revision===p.draftRevision;}
export function authorityActionAvailable(data:PartnerAuthority|null,a:RegionalStaffAssignment|null,kind:AuthorityKind,gate:boolean){
 if(!data||data.source!=='GET')return false;
 if(kind==='ACTIVE_DRAFT_ONLY')return gate&&data.status==='NONE'&&data.releaseEnabled&&!!data.preparation&&matchesAssignment(data.preparation,a);
 return kind==='REVOKED_DRAFT_ONLY'&&data.status==='ACTIVE_DRAFT_ONLY';
}
export function authorityCommand(data:PartnerAuthority|null,a:RegionalStaffAssignment|null,kind:AuthorityKind,operationId:string,gate:boolean):AuthorityCommand|null{
 if(!data||!uuid(operationId)||!authorityActionAvailable(data,a,kind,gate)||(data.status!=='NONE'&&data.operationId===operationId))return null;
 const p=data.status==='NONE'?data.preparation:data;if(!p)return null;
 return {kind,operationId,expectedGeneration:data.status==='NONE'?0:1,previousOperationId:data.status==='NONE'?null:data.operationId,previousReceiptDigest:data.status==='NONE'?null:data.receiptDigest,calendarOperationId:p.calendarOperationId,calendarReceiptDigest:p.calendarReceiptDigest,draftRevision:p.draftRevision,policyDigest:p.policyDigest};
}
const samePreparation=(a:Preparation,b:Preparation)=>prepKeys.every(k=>a[k as keyof Preparation]===b[k as keyof Preparation]);
export function confirmsAuthorityCommand(receipt:PartnerAuthority|null,body:AuthorityCommand|null,prior:PartnerAuthority|null){
 if(!receipt||receipt.status==='NONE'||!body||!prior)return false;
 const preparation=prior.status==='NONE'?prior.preparation:prior;
 return !!preparation&&receipt.userId===prior.userId&&receipt.status===body.kind&&receipt.operationId===body.operationId&&receipt.generation===body.expectedGeneration+1&&
  receipt.previousOperationId===body.previousOperationId&&receipt.previousReceiptDigest===body.previousReceiptDigest&&samePreparation(receipt,preparation)&&
  (prior.status==='NONE'||(receipt.activationReleaseSha===prior.activationReleaseSha&&receipt.receiptDigest!==prior.receiptDigest));
}
export function confirmsAuthorityHistory(previous:AuthorityReceipt|null,next:PartnerAuthority){
 if(!previous)return true;
 if(next.status==='NONE'||next.userId!==previous.userId||!samePreparation(previous,next)||next.activationReleaseSha!==previous.activationReleaseSha)return false;
 return next.generation===previous.generation?next.operationId===previous.operationId&&next.receiptDigest===previous.receiptDigest:
  previous.status==='ACTIVE_DRAFT_ONLY'&&next.status==='REVOKED_DRAFT_ONLY'&&next.generation===2&&next.previousOperationId===previous.operationId&&next.previousReceiptDigest===previous.receiptDigest;
}
export type PartnerSeason={id:string;year:number;name:string};
export type RecipientReview={decision:'APPROVED_DRAFT'|'REJECTED';stageId:string|null;reason:string|null};
export type Proposal=Scope&{id:string;seasonId:string;name:string;city:string|null;calendarDate:string;revision:string;generation:number;operationId:string;receiptDigest:string;updatedAt:string;status:'PROPOSAL_DRAFT';replayed:boolean;review:RecipientReview|null;reviewKnown:boolean};
export const recipientProposalEditable=(p:Proposal,requireReviewProof:boolean,terminalSeen=false)=>!p.review&&!terminalSeen&&(!requireReviewProof||p.reviewKnown);
export type PartnerPortfolio=Scope&{seasons:PartnerSeason[];items:Proposal[];limit:128};
export const portfolioScopeMatches=(a:Scope,b:Scope)=>a.countryCode===b.countryCode&&a.seriesCode===b.seriesCode;
const proposalKeys=['id','seasonId','countryCode','seriesCode','name','city','calendarDate','revision','generation','operationId','receiptDigest','updatedAt','status','replayed',...flags];
export function parsePartnerProposal(raw:unknown,scope:Pick<PartnerPortfolio,'countryCode'|'seriesCode'|'seasons'>):Proposal|null{
 if(!object(raw)||!(exact(raw,proposalKeys)||exact(raw,[...proposalKeys,'review']))||!hasFlags(raw)||!uuid(raw.id)||!id(raw.seasonId)||raw.countryCode!==scope.countryCode||raw.seriesCode!==scope.seriesCode||
   !canonicalText(raw.name,160)||(raw.city!==null&&!canonicalText(raw.city,120))||!uuid(raw.revision)||!integer(raw.generation,1,256)||!uuid(raw.operationId)||!digest(raw.receiptDigest)||!instant(raw.updatedAt)||raw.status!=='PROPOSAL_DRAFT'||typeof raw.replayed!=='boolean')return null;
 const reviewKnown=Object.hasOwn(raw,'review');let review:RecipientReview|null=null;
 if(reviewKnown&&raw.review!==null){
  const r=raw.review;if(!object(r)||!exact(r,['decision','stageId','reason'])||(r.reason!==null&&!canonicalText(r.reason,1000)))return null;
  if(r.decision==='APPROVED_DRAFT'){if(!uuid(r.stageId))return null}
  else if(r.decision!=='REJECTED'||r.stageId!==null||!canonicalText(r.reason,1000))return null;
  review={decision:r.decision,stageId:r.stageId as string|null,reason:r.reason as string|null};
 }
 const season=scope.seasons.find(s=>s.id===raw.seasonId);if(!season||!civil(raw.calendarDate,season.year))return null;
 return {id:raw.id,seasonId:raw.seasonId,countryCode:scope.countryCode,seriesCode:scope.seriesCode,name:raw.name,city:raw.city as string|null,calendarDate:raw.calendarDate,revision:raw.revision,generation:raw.generation,operationId:raw.operationId,receiptDigest:raw.receiptDigest,updatedAt:raw.updatedAt,status:'PROPOSAL_DRAFT',replayed:raw.replayed,review,reviewKnown};
}
export function parsePartnerPortfolio(raw:unknown):PartnerPortfolio|null{
 if(!object(raw)||!exact(raw,['countryCode','seriesCode','seasons','items','limit',...flags])||!hasFlags(raw)||!country(raw.countryCode)||!series(raw.seriesCode)||raw.limit!==128||
    !Array.isArray(raw.seasons)||raw.seasons.length>128||!Array.isArray(raw.items)||raw.items.length>128)return null;
 const seasons:PartnerSeason[]=[],seasonIds=new Set<string>(),years=new Set<number>();
 for(const v of raw.seasons){
  if(!object(v)||!exact(v,['id','year','name'])||!id(v.id)||!integer(v.year,2000,3000)||!text(v.name,160)||seasonIds.has(v.id)||years.has(v.year))return null;
  seasonIds.add(v.id);years.add(v.year);seasons.push({id:v.id,year:v.year,name:v.name as string});
 }
 const scope={countryCode:raw.countryCode,seriesCode:raw.seriesCode,seasons};
 const items:Proposal[]=[],ids=new Set<string>(),ops=new Set<string>();
 for(const v of raw.items){const p=parsePartnerProposal(v,scope);if(!p||p.replayed||ids.has(p.id)||ops.has(p.operationId))return null;ids.add(p.id);ops.add(p.operationId);items.push(p)}
 return {...scope,items,limit:128};
}
export function partnerProposalPath(proposalId:string|null=null){if(proposalId===null)return partnerProposalBase;if(!uuid(proposalId))throw Error('Invalid proposal');return partnerProposalBase+'/'+encodeURIComponent(proposalId);}
export type ProposalForm={seasonId:string;name:string;city:string;calendarDate:string};
export type ProposalCommand={operationId:string;name:string;city:string|null;calendarDate:string}&({seasonId:string}|{expectedRevision:string});
export function proposalCommand(data:PartnerPortfolio|null,prior:Proposal|null,form:ProposalForm,operationId:string):ProposalCommand|null{
 if(!data||!uuid(operationId)||!object(form)||!id(form.seasonId)||typeof form.city!=='string')return null;
 const season=data.seasons.find(s=>s.id===form.seasonId);const name=text(form.name,160),city=form.city.trim()?text(form.city,120):null;
 if(!season||!name||(form.city.trim()&&!city)||!civil(form.calendarDate,season.year))return null;
 if(prior){
  if(prior.review||!portfolioScopeMatches(prior,data)||prior.seasonId!==season.id||prior.generation>=256||!uuid(prior.revision)||(prior.name===name&&prior.city===city&&prior.calendarDate===form.calendarDate))return null;
  return {operationId,expectedRevision:prior.revision,name,city,calendarDate:form.calendarDate};
 }
 if(data.items.length>=data.limit)return null;
 return {operationId,seasonId:season.id,name,city,calendarDate:form.calendarDate};
}
export function confirmsProposalCommand(receipt:Proposal|null,body:ProposalCommand|null,prior:Proposal|null,data:PartnerPortfolio|null){
 if(!receipt||!body||!data||!portfolioScopeMatches(receipt,data)||receipt.operationId!==body.operationId||receipt.name!==body.name||receipt.city!==body.city||receipt.calendarDate!==body.calendarDate)return false;
 if(prior)return 'expectedRevision' in body&&body.expectedRevision===prior.revision&&receipt.id===prior.id&&receipt.seasonId===prior.seasonId&&receipt.generation===prior.generation+1&&receipt.revision!==prior.revision&&receipt.receiptDigest!==prior.receiptDigest&&receipt.updatedAt>prior.updatedAt;
 return 'seasonId' in body&&receipt.seasonId===body.seasonId&&receipt.generation===1&&!data.items.some(item=>item.id===receipt.id);
}
