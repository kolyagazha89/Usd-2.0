import {partnerStagePath,type NationalStage} from '../partner-national-stages/partner-national-stage-model.ts';

export const partnerCalendarZonePolicyUiEnabled=(gate:unknown,venue:boolean)=>gate==='partner-calendar-zone-policy-v1'&&!venue;
export const partnerCalendarPublishUiEnabled=(gate:unknown,venue:boolean)=>gate==='partner-calendar-publish-v1'&&!venue;
export const calendarPublicationPath=(stageId:string)=>partnerStagePath(stageId)+'/calendar-publication';
export const calendarPublicationOptionsPath=(stageId:string)=>calendarPublicationPath(stageId)+'/options';
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const exact=(v:Record<string,unknown>,keys:readonly string[])=>Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);
const digest=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const iso=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const day=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T12:00:00Z'))&&new Date(v+'T12:00:00Z').toISOString().slice(0,10)===v;
const hhmm=(v:unknown):v is string=>typeof v==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(v);
const zone=(v:unknown):v is string=>typeof v==='string'&&v.length<=128&&(v==='UTC'||/^[A-Za-z][A-Za-z0-9._+-]*(?:\/[A-Za-z0-9._+-]+){1,2}$/.test(v));
const flags=['calendarOnly','registrationAuthorized','resultsAuthorized','financialAuthority','globalAuthority'] as const;
const safeFlags=(v:Record<string,unknown>)=>v.calendarOnly===true&&flags.slice(1).every(k=>v[k]===false);
const blockers=['RELEASE_DISABLED','STAGE_HISTORY_PROTECTED','COUNTRY_ZONE_POLICY_UNAVAILABLE','ALREADY_PUBLISHED','ALREADY_WITHDRAWN'] as const;
export type PublicationBlocker=typeof blockers[number];
type Scope={countryCode:string;seriesCode:string};
export type CalendarPublicationReceipt={stageId:string;operationId:string;revision:string;calendarDate:string;localTime:string;timeZone:string;startsAt:string;zonePolicyRevision:string;receiptDigest:string;replayed:boolean};
export type PublicationPreview={stageId:string;status:NationalStage['status'];revision:string;calendarDate:string;zonePolicyRevision:string|null;zones:string[];publishAuthorized:boolean;blocker:PublicationBlocker|null;publication:CalendarPublicationReceipt|null};
export type PublicationOptionsBody={expectedRevision:string;zonePolicyRevision:string;timeZone:string;localTime:string};
export type CalendarOffsetOption={startsAt:string;utcInstant:string;utcOffsetSeconds:number};
export type PublicationOptions={stageId:string;revision:string;zonePolicyRevision:string;timeZone:string;calendarDate:string;localTime:string;options:CalendarOffsetOption[]};
export type PublicationCommand=PublicationOptionsBody&{operationId:string;startsAt:string};
export const publicationBlockerText:Record<PublicationBlocker,string>={
 RELEASE_DISABLED:'Публикация календаря пока отключена.',
 STAGE_HISTORY_PROTECTED:'История этапа защищена. Публикация недоступна для этого состояния.',
 COUNTRY_ZONE_POLICY_UNAVAILABLE:'Для страны не настроены разрешённые часовые пояса. Обратитесь к главному администратору.',
 ALREADY_PUBLISHED:'Этап уже опубликован.',
 ALREADY_WITHDRAWN:'Этап окончательно отменён. Сохранена история первоначальной публикации.'
};
function readZones(v:unknown):string[]|null{
 if(!Array.isArray(v)||v.length>64||!v.every(zone)||new Set(v).size!==v.length)return null;
 const sorted=[...v].sort();return sorted.every((z,i)=>z===v[i])?sorted:null;
}
function parseReceipt(raw:unknown,stageId:string):CalendarPublicationReceipt|null{
 const keys=['stageId','operationId','revision','status','calendarDate','localTime','timeZone','startsAt','zonePolicyRevision','receiptDigest','replayed','registrationOpen',...flags];
 if(!record(raw)||!exact(raw,keys)||!safeFlags(raw)||raw.stageId!==stageId||!id(raw.stageId)||raw.status!=='PUBLISHED'||raw.registrationOpen!==false||!uuid(raw.operationId)||!iso(raw.revision)||!day(raw.calendarDate)||!hhmm(raw.localTime)||!zone(raw.timeZone)||!iso(raw.startsAt)||!uuid(raw.zonePolicyRevision)||!digest(raw.receiptDigest)||typeof raw.replayed!=='boolean')return null;
 return {stageId:raw.stageId,operationId:raw.operationId,revision:raw.revision,calendarDate:raw.calendarDate,localTime:raw.localTime,timeZone:raw.timeZone,startsAt:raw.startsAt,zonePolicyRevision:raw.zonePolicyRevision,receiptDigest:raw.receiptDigest,replayed:raw.replayed};
}
export function parsePublicationPreview(raw:unknown,stageId:string):PublicationPreview|null{
 if(!id(stageId)||!record(raw)||!exact(raw,['stageId','status','revision','calendarDate','zonePolicyRevision','zones','publishAuthorized','blocker','publication',...flags])||!safeFlags(raw)||raw.stageId!==stageId||!iso(raw.revision)||!day(raw.calendarDate)||(raw.zonePolicyRevision!==null&&!uuid(raw.zonePolicyRevision))||typeof raw.publishAuthorized!=='boolean'||(raw.status!=='DRAFT'&&raw.status!=='PUBLISHED'&&raw.status!=='COMPLETED'&&raw.status!=='CANCELLED'))return null;
 const zones=readZones(raw.zones);if(!zones||raw.zonePolicyRevision===null&&zones.length>0)return null;
 const publication=raw.publication===null?null:parseReceipt(raw.publication,stageId);
 if(raw.publication!==null&&(!publication||publication.replayed||publication.calendarDate!==raw.calendarDate||publication.revision>raw.revision||raw.status==='DRAFT'))return null;
 if(raw.publishAuthorized){
  if(raw.status!=='DRAFT'||raw.blocker!==null||raw.zonePolicyRevision===null||zones.length===0||publication!==null)return null;
 }else if(!blockers.includes(raw.blocker as PublicationBlocker))return null;
 return {stageId,status:raw.status,revision:raw.revision,calendarDate:raw.calendarDate,zonePolicyRevision:raw.zonePolicyRevision as string|null,zones,publishAuthorized:raw.publishAuthorized,blocker:raw.blocker as PublicationBlocker|null,publication};
}
export function previewMatchesStage(preview:PublicationPreview,stage:NationalStage){return preview.stageId===stage.id&&preview.status===stage.status&&preview.revision===stage.revision&&preview.calendarDate===stage.calendarDate;}
export function publicationOptionsBody(preview:PublicationPreview|null,timeZone:string,localTime:string):PublicationOptionsBody|null{
 if(!preview?.publishAuthorized||!preview.zonePolicyRevision||!preview.zones.includes(timeZone)||!hhmm(localTime))return null;
 return {expectedRevision:preview.revision,zonePolicyRevision:preview.zonePolicyRevision,timeZone,localTime};
}
function option(v:unknown,calendarDate:string,localTime:string):CalendarOffsetOption|null{
 if(!record(v)||!exact(v,['startsAt','utcInstant','utcOffsetSeconds'])||typeof v.startsAt!=='string'||!iso(v.utcInstant)||typeof v.utcOffsetSeconds!=='number'||!Number.isInteger(v.utcOffsetSeconds)||Math.abs(v.utcOffsetSeconds)>14*3600||v.utcOffsetSeconds%60!==0)return null;
 const sec=v.utcOffsetSeconds,absolute=Math.abs(sec),hour=Math.floor(absolute/3600),minute=Math.floor(absolute%3600/60);
 const suffix=sec===0?'Z':(sec>0?'+':'-')+String(hour).padStart(2,'0')+':'+String(minute).padStart(2,'0');
 const explicit=calendarDate+'T'+localTime+':00'+suffix;
 if(v.startsAt!==explicit||Date.parse(explicit)!==Date.parse(v.utcInstant))return null;
 return {startsAt:v.startsAt,utcInstant:v.utcInstant,utcOffsetSeconds:sec};
}
export function parsePublicationOptions(raw:unknown,preview:PublicationPreview,body:PublicationOptionsBody):PublicationOptions|null{
 const canonical=publicationOptionsBody(preview,body.timeZone,body.localTime);
 if(!canonical||canonical.expectedRevision!==body.expectedRevision||canonical.zonePolicyRevision!==body.zonePolicyRevision||!record(raw)||!exact(raw,['stageId','revision','zonePolicyRevision','timeZone','calendarDate','localTime','options',...flags])||!safeFlags(raw)||raw.stageId!==preview.stageId||raw.revision!==body.expectedRevision||raw.zonePolicyRevision!==body.zonePolicyRevision||raw.timeZone!==body.timeZone||raw.calendarDate!==preview.calendarDate||raw.localTime!==body.localTime||!Array.isArray(raw.options)||raw.options.length>2)return null;
 const options:CalendarOffsetOption[]=[],seen=new Set<string>();
 for(const candidate of raw.options){const parsed=option(candidate,preview.calendarDate,body.localTime);if(!parsed||seen.has(parsed.utcInstant))return null;seen.add(parsed.utcInstant);options.push(parsed)}
 options.sort((a,b)=>a.utcInstant.localeCompare(b.utcInstant));
 return {stageId:preview.stageId,revision:preview.revision,zonePolicyRevision:body.zonePolicyRevision,timeZone:body.timeZone,calendarDate:preview.calendarDate,localTime:body.localTime,options};
}
export function publicationCommand(preview:PublicationPreview,options:PublicationOptions|null,selected:string,operationId:string):PublicationCommand|null{
 if(!options||!uuid(operationId)||options.stageId!==preview.stageId||options.calendarDate!==preview.calendarDate)return null;
 const body=publicationOptionsBody(preview,options.timeZone,options.localTime);
 if(!body||options.revision!==body.expectedRevision||options.zonePolicyRevision!==body.zonePolicyRevision||!options.options.some(row=>row.startsAt===selected&&option(row,options.calendarDate,options.localTime)))return null;
 return {...body,operationId,startsAt:selected};
}
function matchesReceipt(receipt:CalendarPublicationReceipt,stageId:string,command:PublicationCommand,preview:PublicationPreview){
 return receipt.stageId===stageId&&receipt.operationId===command.operationId&&receipt.revision>command.expectedRevision&&receipt.calendarDate===preview.calendarDate&&receipt.localTime===command.localTime&&receipt.timeZone===command.timeZone&&receipt.zonePolicyRevision===command.zonePolicyRevision&&Date.parse(receipt.startsAt)===Date.parse(command.startsAt);
}
export function confirmsPublicationReceipt(raw:unknown,stageId:string,command:PublicationCommand,preview:PublicationPreview):CalendarPublicationReceipt|null{
 const receipt=parseReceipt(raw,stageId);return receipt&&!receipt.replayed&&matchesReceipt(receipt,stageId,command,preview)?receipt:null;
}
export function confirmsPublicationReadback(next:PublicationPreview|null,command:PublicationCommand,prior:PublicationPreview,ack:CalendarPublicationReceipt|null){
 const receipt=next?.publication;
 return !!next&&next.stageId===prior.stageId&&next.status==='PUBLISHED'&&!!receipt&&matchesReceipt(receipt,prior.stageId,command,prior)&&(!ack||receipt.receiptDigest===ack.receiptDigest&&receipt.revision===ack.revision);
}
export function formatUtcOffset(seconds:number){const a=Math.abs(seconds);return 'UTC'+(seconds<0?'−':'+')+String(Math.floor(a/3600)).padStart(2,'0')+':'+String(Math.floor(a%3600/60)).padStart(2,'0')}
export function zonePolicyPath(countryCode:string){if(!/^[A-Z]{2}$/.test(countryCode)||countryCode==='RU')throw Error('Invalid country');return '/competition-contexts/admin/countries/'+encodeURIComponent(countryCode)+'/partner-calendar-zone-policy'}
type ZonePolicy=Scope&{revision:string|null;receiptDigest:string|null;generation:number;zones:string[];releaseEnabled:boolean;calendarPublicationEnabled:boolean;replayed:boolean;source:'GET'|'POST'};
export type CountryZonePolicy=ZonePolicy;
export type ZonePolicyCommand={operationId:string;expectedRevision:string|null;expectedReceiptDigest:string|null;zones:string[]};
export function parseZonePolicy(raw:unknown,scope:Scope,source:'GET'|'POST'):ZonePolicy|null{
 if(!record(raw)||!exact(raw,['countryCode','seriesCode','revision','receiptDigest','generation','zones','releaseEnabled','calendarPublicationEnabled','replayed'])||raw.countryCode!==scope.countryCode||raw.countryCode==='RU'||typeof raw.countryCode!=='string'||!/^[A-Z]{2}$/.test(raw.countryCode)||raw.seriesCode!==scope.seriesCode||raw.seriesCode==='RU'||raw.seriesCode==='INT'||typeof raw.seriesCode!=='string'||!/^[A-Z][A-Z0-9_-]{1,31}$/.test(raw.seriesCode)||typeof raw.generation!=='number'||!Number.isSafeInteger(raw.generation)||raw.generation<0||typeof raw.releaseEnabled!=='boolean'||typeof raw.calendarPublicationEnabled!=='boolean'||typeof raw.replayed!=='boolean'||source==='GET'&&raw.replayed)return null;
 const zones=readZones(raw.zones);
 if(!zones||(raw.generation===0?(raw.revision!==null||raw.receiptDigest!==null||zones.length!==0):(!uuid(raw.revision)||!digest(raw.receiptDigest))))return null;
 return {countryCode:raw.countryCode,seriesCode:raw.seriesCode,revision:raw.revision as string|null,receiptDigest:raw.receiptDigest as string|null,generation:raw.generation,zones,releaseEnabled:raw.releaseEnabled,calendarPublicationEnabled:raw.calendarPublicationEnabled,replayed:raw.replayed,source};
}
export function parseZoneInput(text:string):string[]|null{
 const lines=text.split(/[\n,]/).map(s=>s.trim()).filter(Boolean),sorted=lines.sort();
 return readZones(sorted);
}
export function zonePolicyCommand(prior:ZonePolicy|null,zones:string[],operationId:string):ZonePolicyCommand|null{
 const sorted=readZones([...zones].sort());
 if(!prior||prior.source!=='GET'||!prior.releaseEnabled||!uuid(operationId)||!sorted||sorted.length===prior.zones.length&&sorted.every((z,i)=>z===prior.zones[i]))return null;
 return {operationId,expectedRevision:prior.revision,expectedReceiptDigest:prior.receiptDigest,zones:sorted};
}
export function confirmsZonePolicy(next:ZonePolicy|null,prior:ZonePolicy,command:ZonePolicyCommand){
 return !!next&&next.countryCode===prior.countryCode&&next.seriesCode===prior.seriesCode&&next.generation===prior.generation+1&&next.revision!==null&&next.revision!==prior.revision&&next.receiptDigest!==null&&next.receiptDigest!==prior.receiptDigest&&next.zones.length===command.zones.length&&next.zones.every((z,i)=>z===command.zones[i])&&command.expectedRevision===prior.revision&&command.expectedReceiptDigest===prior.receiptDigest&&!next.replayed;
}
