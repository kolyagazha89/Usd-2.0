export {partnerJudgesPath,judgeAssignmentsPath} from './country-judge-ui-routes.ts';
export const partnerJudgeBase='/competition-contexts/partner/judges';
export const partnerJudgeAssignments=partnerJudgeBase+'/assignments';
export const judgeAssignmentsRead='/competition-contexts/judges/me/assignments';
export const judgeCapability='JUDGE_ASSIGNMENT_CALENDAR_V2';
export const countryJudgeUiEnabled=(value:unknown,venue:boolean)=>value==='country-judge-assignments-v2'&&!venue;
const object=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);
const hash=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const release=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{40}$/.test(v);
const integer=(v:unknown,min:number,max:number):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max;
const label=(v:unknown,max=250):v is string=>typeof v==='string'&&v.trim().length>0&&v.length<=max&&!/[\p{Cc}\p{Bidi_Control}]/u.test(v);
const exact=(v:Record<string,unknown>,keys:readonly string[])=>Object.keys(v).length===keys.length&&keys.every(key=>Object.hasOwn(v,key));
const time=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const flagKeys=['capability','calendarReadAuthorized','inspectionAuthorized','resultWriteAuthorized','globalAuthority'] as const;
function flags(v:Record<string,unknown>,read?:boolean){
 return v.capability===judgeCapability&&typeof v.calendarReadAuthorized==='boolean'&&(read===undefined||v.calendarReadAuthorized===read)&&v.inspectionAuthorized===false&&v.resultWriteAuthorized===false&&v.globalAuthority===false;
}
const scopeKeys=['countryCode','seriesCode'] as const;
type Scope={countryCode:string;seriesCode:string};
function scope(v:Record<string,unknown>):Scope|null{
 return typeof v.countryCode==='string'&&/^[A-Z]{2}$/.test(v.countryCode)&&typeof v.seriesCode==='string'&&/^[A-Z][A-Z0-9_-]{1,31}$/.test(v.seriesCode)&&v.seriesCode!=='INT'&&(v.countryCode==='RU')===(v.seriesCode==='RU')?{countryCode:v.countryCode,seriesCode:v.seriesCode}:null;
}
const sameScope=(left:Scope,right:Scope)=>left.countryCode===right.countryCode&&left.seriesCode===right.seriesCode;
export const partnerJudgeScopeMatches=(value:Scope,expected:Scope)=>sameScope(value,expected);

/** Only exact profile ID/link. No email, search by name, or arbitrary web fetch. */
export function parseJudgeCandidateInput(raw:string):string|null{
 if(typeof raw!=='string')return null;const value=raw.trim();
 if(/^[A-Za-z0-9_-]{1,128}$/.test(value))return value;
 if(value.length>400)return null;
 const match=/^(?:https:\/\/(?:app\.)?usd-russia\.ru)?\/participants\/([A-Za-z0-9_-]{1,128})\/?$/.exec(value);
 return match?.[1]??null;
}
export type JudgeCandidate={participantId:string;displayName:string};
export function parseJudgeCandidate(raw:unknown,expected:string):JudgeCandidate|null{
 return object(raw)&&exact(raw,['participantId','displayName'])&&id(raw.participantId)&&raw.participantId===expected&&label(raw.displayName,250)?{participantId:raw.participantId,displayName:raw.displayName}:null;
}
export function candidatePath(profileId:string){return partnerJudgeBase+'/candidates/'+encodeURIComponent(profileId)}
export function revokePath(assignmentId:string){return partnerJudgeAssignments+'/'+encodeURIComponent(assignmentId)+'/revoke'}
export function judgeCalendarPath(assignmentId:string){return judgeAssignmentsRead+'/'+encodeURIComponent(assignmentId)+'/calendar'}
export type JudgeStageChoice={id:string;seasonId:string;name:string;status:'DRAFT'|'PUBLISHED'};
export type JudgeStatus='ACTIVE_JUDGE_CALENDAR'|'REVOKED_JUDGE_CALENDAR';
export type JudgeAssignmentRow=Scope&{assignmentId:string;operationId:string;generation:number;receiptDigest:string;seasonId:string|null;stageId:string|null;status:JudgeStatus;participantId:string|null;displayName:string|null;stageName:string|null;editable:boolean};
export type PartnerJudgeRoster=Scope&{items:JudgeAssignmentRow[];stages:JudgeStageChoice[];limit:128;nextCursor:string|null;release:string};
function stageScope(raw:Record<string,unknown>,historical=false){
 if(raw.stageId===null)return raw.seasonId===null&&raw.stageName===null?{stageId:null,seasonId:null,stageName:null}:null;
 return id(raw.stageId)&&id(raw.seasonId)&&(label(raw.stageName,250)||historical&&raw.stageName===null)?{stageId:raw.stageId,seasonId:raw.seasonId,stageName:raw.stageName as string|null}:null;
}
export function parsePartnerJudgeRoster(raw:unknown):PartnerJudgeRoster|null{
 if(!object(raw)||!exact(raw,[...scopeKeys,...flagKeys,'items','limit','stages','nextCursor','release'])||!flags(raw,false)||raw.limit!==128||!release(raw.release)||(raw.nextCursor!==null&&!uuid(raw.nextCursor))||!Array.isArray(raw.items)||raw.items.length>raw.limit||!Array.isArray(raw.stages)||raw.stages.length>128)return null;
 const s=scope(raw);if(!s)return null;
 const stages:JudgeStageChoice[]=[],stageIds=new Set<string>(),items:JudgeAssignmentRow[]=[],assignments=new Set<string>(),operations=new Set<string>(),tuples=new Set<string>();
 for(const v of raw.stages){
  if(!object(v)||!exact(v,['id','seasonId','name','status'])||!id(v.id)||stageIds.has(v.id)||!id(v.seasonId)||!label(v.name)||!(v.status==='DRAFT'||v.status==='PUBLISHED'))return null;
  stageIds.add(v.id);stages.push({id:v.id,seasonId:v.seasonId,name:v.name,status:v.status});
 }
 for(const v of raw.items){
  if(!object(v)||!exact(v,[...scopeKeys,...flagKeys,'assignmentId','operationId','generation','receiptDigest','seasonId','stageId','stageName','status','participantId','displayName','editable','createdAt','replayed'])||!flags(v,false)||!time(v.createdAt)||v.replayed!==false||!uuid(v.assignmentId)||assignments.has(v.assignmentId)||!uuid(v.operationId)||operations.has(v.operationId)||!integer(v.generation,1,256)||!hash(v.receiptDigest)||typeof v.editable!=='boolean'||(v.status!=='ACTIVE_JUDGE_CALENDAR'&&v.status!=='REVOKED_JUDGE_CALENDAR')||(v.status==='ACTIVE_JUDGE_CALENDAR')!==(v.generation%2===1)||(v.participantId===null?v.displayName!==null:(!id(v.participantId)||!label(v.displayName))))return null;
  const rowScope=scope(v),st=stageScope(v,true);
  if(!rowScope||!sameScope(s,rowScope)||!st)return null;
  if(items.length&&items.at(-1)!.assignmentId>=v.assignmentId)return null;
  if(st.stageId&&stageIds.has(st.stageId)&&!stages.some(choice=>choice.id===st.stageId&&choice.seasonId===st.seasonId&&choice.name===st.stageName))return null;
  if(v.participantId!==null){const tuple=JSON.stringify([v.participantId,st.stageId]);if(tuples.has(tuple))return null;tuples.add(tuple)}
  assignments.add(v.assignmentId);operations.add(v.operationId);
  items.push({...rowScope,...st,assignmentId:v.assignmentId,operationId:v.operationId,generation:v.generation,receiptDigest:v.receiptDigest,status:v.status,participantId:v.participantId as string|null,displayName:v.displayName as string|null,editable:v.editable});
 }
 if(raw.nextCursor!==null&&(items.length!==raw.limit||items.at(-1)?.assignmentId!==raw.nextCursor))return null;
 return {...s,limit:128,stages,items,release:raw.release,nextCursor:raw.nextCursor as string|null};
}
/** Each page is independently scoped. Reject a mixed release, replayed cursor
 * or duplicate tuple rather than joining a stale/foreign grant list. */
export function appendJudgeRosterPage(left:PartnerJudgeRoster,right:PartnerJudgeRoster):PartnerJudgeRoster|null{
 if(!left.nextCursor||!sameScope(left,right)||left.release!==right.release||left.nextCursor===right.nextCursor||right.items.some(row=>row.assignmentId<=left.nextCursor!)||
   JSON.stringify(left.stages)!==JSON.stringify(right.stages)||left.items.length+right.items.length>2048)return null;
 const ids=new Set(left.items.map(row=>row.assignmentId)),ops=new Set(left.items.map(row=>row.operationId));
 const tuples=new Set(left.items.filter(row=>row.participantId!==null).map(row=>JSON.stringify([row.participantId,row.stageId])));
 if(right.items.some(row=>ids.has(row.assignmentId)||ops.has(row.operationId)||row.participantId!==null&&tuples.has(JSON.stringify([row.participantId,row.stageId]))))return null;
 return {...left,items:[...left.items,...right.items],nextCursor:right.nextCursor};
}
export type GrantJudgeCommand={operationId:string;participantId:string;stageId:string|null;expectedGeneration:number;previousOperationId:string|null;previousReceiptDigest:string|null};
export type RevokeJudgeCommand={operationId:string;expectedGeneration:number;previousOperationId:string;previousReceiptDigest:string};
export function grantJudgeCommand(roster:PartnerJudgeRoster,candidate:JudgeCandidate,stageId:string|null,operationId:string):GrantJudgeCommand|null{
 if(!uuid(operationId)||!id(candidate.participantId)||!label(candidate.displayName)||stageId!==null&&!roster.stages.some(row=>row.id===stageId))return null;
 const prior=roster.items.find(row=>row.participantId===candidate.participantId&&row.stageId===stageId);
 if(prior&&(prior.status!=='REVOKED_JUDGE_CALENDAR'||prior.generation>=255||!prior.editable||prior.operationId===operationId)||!prior&&roster.nextCursor!==null)return null;
 return {operationId,participantId:candidate.participantId,stageId,expectedGeneration:prior?.generation??0,previousOperationId:prior?.operationId??null,previousReceiptDigest:prior?.receiptDigest??null};
}
export function revokeJudgeCommand(roster:PartnerJudgeRoster,assignmentId:string,operationId:string):RevokeJudgeCommand|null{
 const prior=roster.items.find(row=>row.assignmentId===assignmentId);
 if(!prior||prior.status!=='ACTIVE_JUDGE_CALENDAR'||!prior.editable||prior.generation>=256||!uuid(operationId)||prior.operationId===operationId)return null;
 return {operationId,expectedGeneration:prior.generation,previousOperationId:prior.operationId,previousReceiptDigest:prior.receiptDigest};
}
export type JudgeAssignmentReceipt={assignmentId:string;operationId:string;generation:number;receiptDigest:string;status:JudgeStatus;replayed:boolean};
export function parseJudgeReceipt(raw:unknown):JudgeAssignmentReceipt|null{
 if(!object(raw)||!exact(raw,['assignmentId','operationId','generation','receiptDigest','status','replayed','createdAt','countryCode','seriesCode','seasonId','stageId',...flagKeys])||!flags(raw,false)||!scope(raw)||!time(raw.createdAt)||(raw.stageId===null?raw.seasonId!==null:(!id(raw.stageId)||!id(raw.seasonId)))||!uuid(raw.assignmentId)||!uuid(raw.operationId)||!hash(raw.receiptDigest)||!integer(raw.generation,1,256)||typeof raw.replayed!=='boolean'||(raw.status!=='ACTIVE_JUDGE_CALENDAR'&&raw.status!=='REVOKED_JUDGE_CALENDAR')||(raw.status==='ACTIVE_JUDGE_CALENDAR')!==(raw.generation%2===1))return null;
 return {assignmentId:raw.assignmentId,operationId:raw.operationId,generation:raw.generation,receiptDigest:raw.receiptDigest,status:raw.status,replayed:raw.replayed};
}
export type JudgeAssignment=Scope&{assignmentId:string;countryName:string;seasonId:string|null;stageId:string|null;stageName:string|null;status:'ACTIVE_JUDGE_CALENDAR'};
export function parseJudgeAssignments(raw:unknown):JudgeAssignment[]|null{
 if(!object(raw)||!exact(raw,[...flagKeys,'items'])||!flags(raw,true)||!Array.isArray(raw.items)||raw.items.length>64)return null;
 const items:JudgeAssignment[]=[],seen=new Set<string>(),tuples=new Set<string>(),countries=new Map<string,string>(),series=new Map<string,string>();
 for(const v of raw.items){
  if(!object(v)||!exact(v,[...scopeKeys,...flagKeys,'assignmentId','operationId','generation','receiptDigest','createdAt','replayed','countryName','seasonId','stageId','stageName','status'])||!flags(v,true)||!uuid(v.operationId)||!integer(v.generation,1,255)||v.generation%2!==1||!hash(v.receiptDigest)||!time(v.createdAt)||v.replayed!==false||!uuid(v.assignmentId)||seen.has(v.assignmentId)||!label(v.countryName,120)||v.status!=='ACTIVE_JUDGE_CALENDAR')return null;
  const s=scope(v),st=stageScope(v);if(!s||!st)return null;
  const tuple=JSON.stringify([s.countryCode,s.seriesCode,st.stageId]),countryIdentity=JSON.stringify([s.seriesCode,v.countryName]);
  if(tuples.has(tuple)||countries.has(s.countryCode)&&countries.get(s.countryCode)!==countryIdentity||series.has(s.seriesCode)&&series.get(s.seriesCode)!==s.countryCode)return null;
  countries.set(s.countryCode,countryIdentity);series.set(s.seriesCode,s.countryCode);tuples.add(tuple);seen.add(v.assignmentId);items.push({...s,...st,assignmentId:v.assignmentId,countryName:v.countryName,status:v.status});
 }
 return items;
}
export type JudgeCalendarStage={id:string;seasonId:string;seasonName:string;year:number;stageNumber:number;name:string;city:string|null;date:string;status:'PUBLISHED'|'COMPLETED'};
export type JudgeCalendar=Scope&{assignmentId:string;stageId:string|null;stages:JudgeCalendarStage[]};
export function parseJudgeCalendar(raw:unknown,assignment:JudgeAssignment):JudgeCalendar|null{
 if(!object(raw)||!exact(raw,[...flagKeys,...scopeKeys,'assignmentId','stageId','stages'])||!flags(raw,true)||raw.assignmentId!==assignment.assignmentId||raw.stageId!==assignment.stageId||!Array.isArray(raw.stages)||raw.stages.length>500)return null;
 const s=scope(raw);if(!s||!sameScope(s,assignment))return null;
 const stages:JudgeCalendarStage[]=[],seen=new Set<string>(),numbers=new Set<string>(),seasons=new Map<string,string>();
 for(const row of raw.stages){
  if(!object(row)||!exact(row,['id','seasonId','seasonName','year','stageNumber','name','city','date','status'])||!id(row.id)||seen.has(row.id)||!id(row.seasonId)||!label(row.seasonName)||!integer(row.year,2000,3000)||!integer(row.stageNumber,1,2147483647)||!label(row.name)||(row.city!==null&&!(typeof row.city==='string'&&row.city.length<=200&&!/[\p{Cc}\p{Bidi_Control}]/u.test(row.city)))||!time(row.date)||(row.status!=='PUBLISHED'&&row.status!=='COMPLETED'))return null;
  if(assignment.stageId!==null&&(row.id!==assignment.stageId||row.seasonId!==assignment.seasonId))return null;
  const number=JSON.stringify([row.seasonId,row.stageNumber]),identity=JSON.stringify([row.year,row.seasonName]);
  if(numbers.has(number)||seasons.has(row.seasonId)&&seasons.get(row.seasonId)!==identity)return null;
  seen.add(row.id);numbers.add(number);seasons.set(row.seasonId,identity);stages.push({id:row.id,seasonId:row.seasonId,seasonName:row.seasonName,year:row.year,stageNumber:row.stageNumber,name:row.name,city:row.city as string|null,date:row.date,status:row.status});
 }
 return {...s,assignmentId:assignment.assignmentId,stageId:assignment.stageId,stages};
}
