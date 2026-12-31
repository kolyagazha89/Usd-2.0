export const partnerSeasonPath='/participant/partner-seasons';
export const partnerSeasonBase='/competition-contexts/partner/seasons';
export const partnerSeasonUiEnabled=(gate:unknown,venue:boolean)=>gate==='partner-national-season-admin-v1'&&!venue;
export type SeasonScope={countryCode:string;seriesCode:string};
type Availability={schemaContractObserved:boolean;operationsEnabled:boolean;activationReleaseEnabled:boolean;activationRequiresEmptySeason:true;closureRequiresEmptySeason:true};
export type PartnerSeasonStatus='DRAFT'|'ACTIVE'|'ARCHIVED';
export type PartnerSeason=SeasonScope&Availability&{id:string;year:number;name:string;description:string|null;status:PartnerSeasonStatus;isActive:boolean;updatedAt:string;revision:string;historyEmpty:boolean;canEdit:boolean;canActivate:boolean;canClose:boolean};
export type PartnerSeasonPortfolio=SeasonScope&Availability&{items:PartnerSeason[]};
export type PartnerSeasonForm={year:string;name:string;description:string};
export type PartnerSeasonCommand={operationId:string;year:number;name:string;description:string|null}|{operationId:string;expectedRevision:string;name:string;description:string|null}|{operationId:string;expectedRevision:string};
export type SeasonAction='create'|'edit'|'activate'|'close';

const object=(raw:unknown):raw is Record<string,unknown>=>!!raw&&typeof raw==='object'&&!Array.isArray(raw);
const exact=(raw:Record<string,unknown>,keys:readonly string[])=>Object.keys(raw).length===keys.length&&keys.every(k=>Object.hasOwn(raw,k));
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);
const digest=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const timestamp=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const year=(v:unknown):v is number=>typeof v==='number'&&Number.isInteger(v)&&v>=2000&&v<=3000;
const country=(v:unknown):v is string=>typeof v==='string'&&/^[A-Z]{2}$/.test(v)&&v!=='RU';
const series=(v:unknown):v is string=>typeof v==='string'&&/^[A-Z][A-Z0-9_-]{1,31}$/.test(v)&&v!=='RU'&&v!=='INT';
const status=(v:unknown):v is PartnerSeasonStatus=>v==='DRAFT'||v==='ACTIVE'||v==='ARCHIVED';
const name=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=160&&v.trim().length>0&&!/[\p{Cc}\p{Bidi_Control}]/u.test(v);
const description=(v:unknown):v is string|null=>v===null||typeof v==='string'&&v.length<=2000&&!/[\p{Bidi_Control}]/u.test(v)&&!/[\p{Cc}]/u.test(v.replace(/[\n\t]/g,''));
const normalizeName=(v:string)=>v.trim().normalize('NFC');
const normalizeDescription=(v:string)=>v.trim().normalize('NFC').replace(/\r\n?/g,'\n')||null;
const scopeKeys=['countryCode','seriesCode'];
const availabilityKeys=['schemaContractObserved','operationsEnabled','activationReleaseEnabled','activationRequiresEmptySeason','closureRequiresEmptySeason'] as const;
const rowKeys=['id',...scopeKeys,...availabilityKeys,'year','name','description','status','isActive','revision','updatedAt','historyEmpty','canEdit','canActivate','canClose','replayed','registrationAuthorized','resultsAuthorized','globalAuthority'];
function scope(raw:Record<string,unknown>):SeasonScope|null{
 return country(raw.countryCode)&&series(raw.seriesCode)?{countryCode:raw.countryCode,seriesCode:raw.seriesCode}:null;
}
function availability(raw:Record<string,unknown>):Availability|null{
 if(typeof raw.schemaContractObserved!=='boolean'||typeof raw.operationsEnabled!=='boolean'||typeof raw.activationReleaseEnabled!=='boolean'||raw.activationRequiresEmptySeason!==true||raw.closureRequiresEmptySeason!==true||
 raw.operationsEnabled&&!raw.schemaContractObserved||raw.activationReleaseEnabled&&!raw.operationsEnabled)return null;
 return {schemaContractObserved:raw.schemaContractObserved,operationsEnabled:raw.operationsEnabled,activationReleaseEnabled:raw.activationReleaseEnabled,activationRequiresEmptySeason:true,closureRequiresEmptySeason:true};
}
export function seasonScopeMatches(a:SeasonScope,b:SeasonScope){return a.countryCode===b.countryCode&&a.seriesCode===b.seriesCode}
function parseRow(raw:unknown,expected:SeasonScope,operationId?:string):PartnerSeason|null{
 if(!object(raw)||!exact(raw,operationId===undefined?rowKeys:[...rowKeys,'operationId'])||raw.replayed!==false||
 (operationId!==undefined&&(!uuid(operationId)||raw.operationId!==operationId))||raw.registrationAuthorized!==false||raw.resultsAuthorized!==false||raw.globalAuthority!==false)return null;
 const s=scope(raw),a=availability(raw);
 if(!s||!a||!seasonScopeMatches(s,expected)||!id(raw.id)||!year(raw.year)||!name(raw.name)||!description(raw.description)||!status(raw.status)||raw.isActive!==(raw.status==='ACTIVE')||
 !digest(raw.revision)||!timestamp(raw.updatedAt)||typeof raw.historyEmpty!=='boolean'||raw.canEdit!==(a.operationsEnabled&&raw.status!=='ARCHIVED')||
 raw.canActivate!==(a.activationReleaseEnabled&&raw.status==='DRAFT'&&raw.historyEmpty)||raw.canClose!==(a.operationsEnabled&&raw.status!=='ARCHIVED'&&raw.historyEmpty))return null;
 return {...s,...a,id:raw.id,year:raw.year,name:raw.name,description:raw.description,status:raw.status,isActive:raw.isActive,updatedAt:raw.updatedAt,revision:raw.revision,historyEmpty:raw.historyEmpty,canEdit:raw.canEdit,canActivate:raw.canActivate,canClose:raw.canClose};
}
export function parsePartnerSeasonPortfolio(raw:unknown):PartnerSeasonPortfolio|null{
 if(!object(raw)||!exact(raw,[...scopeKeys,...availabilityKeys,'items'])||!Array.isArray(raw.items)||raw.items.length>1001)return null;
 const s=scope(raw),a=availability(raw);if(!s||!a)return null;
 const items:PartnerSeason[]=[],years=new Set<number>(),ids=new Set<string>();
 for(const v of raw.items){const row=parseRow(v,s);if(!row||ids.has(row.id)||years.has(row.year)||availabilityKeys.some(k=>row[k]!==a[k]))return null;items.push(row);ids.add(row.id);years.add(row.year);}
 return {...s,...a,items};
}
export const seasonByIdPath=(value:string)=>{if(!id(value))throw Error('Invalid season ID');return partnerSeasonBase+'/'+encodeURIComponent(value)};
export function parsePartnerSeason(raw:unknown,data:PartnerSeasonPortfolio,seasonId:string):PartnerSeason|null{
 const row=parseRow(raw,data);return row?.id===seasonId?row:null;
}
export function matchesSeasonSnapshot(a:PartnerSeason,b:PartnerSeason){return seasonScopeMatches(a,b)&&a.id===b.id&&a.year===b.year&&a.name===b.name&&a.description===b.description&&a.status===b.status&&a.isActive===b.isActive&&a.updatedAt===b.updatedAt&&a.revision===b.revision}
export function matchesSeasonReadiness(a:PartnerSeason,b:PartnerSeason){return matchesSeasonSnapshot(a,b)&&availabilityKeys.every(k=>a[k]===b[k])&&a.historyEmpty===b.historyEmpty&&a.canEdit===b.canEdit&&a.canActivate===b.canActivate&&a.canClose===b.canClose}
function member(data:PartnerSeasonPortfolio,row:PartnerSeason){return data.items.some(x=>matchesSeasonReadiness(x,row))}
export function canSeasonAction(data:PartnerSeasonPortfolio,action:SeasonAction,prior:PartnerSeason|null){
 if(!data.operationsEnabled)return false;if(action==='create')return prior===null&&data.items.length<1001;
 if(!prior||!member(data,prior))return false;
 return action==='edit'?prior.canEdit:action==='activate'?prior.canActivate:prior.canClose;
}
export function seasonCommand(data:PartnerSeasonPortfolio,action:SeasonAction,prior:PartnerSeason|null,form:PartnerSeasonForm|null,operationId:string):PartnerSeasonCommand|null{
 if(!uuid(operationId)||!canSeasonAction(data,action,prior))return null;
 if(action==='activate'||action==='close')return prior?{operationId,expectedRevision:prior.revision}:null;
 if(!form)return null;
 const cleanedName=normalizeName(form.name),cleanedDescription=normalizeDescription(form.description);
 if(!name(cleanedName)||!description(cleanedDescription))return null;
 if(action==='create'){
  const y=Number(form.year);if(!/^\d{4}$/.test(form.year)||!year(y)||data.items.some(item=>item.year===y))return null;
  return {operationId,year:y,name:cleanedName,description:cleanedDescription};
 }
 if(!prior||form.year!==String(prior.year)||prior.name===cleanedName&&prior.description===cleanedDescription)return null;
 return {operationId,expectedRevision:prior.revision,name:cleanedName,description:cleanedDescription};
}
export function confirmsSeasonWrite(raw:unknown,data:PartnerSeasonPortfolio,action:SeasonAction,prior:PartnerSeason|null,command:PartnerSeasonCommand):PartnerSeason|null{
 const row=parseRow(raw,data,command.operationId);if(!row)return null;
 if(action==='create')return !prior&&'year' in command&&row.year===command.year&&row.name===command.name&&row.description===command.description&&row.status==='DRAFT'&&row.historyEmpty&&!data.items.some(x=>x.id===row.id||x.year===row.year)?row:null;
 if(!prior||!('expectedRevision' in command)||command.expectedRevision!==prior.revision||row.id!==prior.id||row.year!==prior.year||row.revision===prior.revision||row.updatedAt<=prior.updatedAt)return null;
 if(action==='edit')return 'name' in command&&row.name===command.name&&row.description===command.description&&row.status===prior.status?row:null;
 if(row.name!==prior.name||row.description!==prior.description||!row.historyEmpty)return null;
 return row.status===(action==='activate'?'ACTIVE':'ARCHIVED')?row:null;
}
export function disabledSeasonReason(data:PartnerSeasonPortfolio,row:PartnerSeason,action:'edit'|'activate'|'close'){
 if(row.status==='ARCHIVED')return 'Архивный сезон доступен только для просмотра.';
 if(!data.schemaContractObserved)return 'Переход на раздельные сезоны ещё не завершён.';
 if(!data.operationsEnabled)return 'Редактирование сезонов пока отключено.';
 if(action==='activate'&&row.status!=='DRAFT')return 'Сезон уже активен.';
 if(action==='activate'&&!row.historyEmpty)return 'Активация сезона с историей пока требует проверки.';
 if(action==='activate'&&!data.activationReleaseEnabled)return 'Активация пока отключена.';
 if(action==='close'&&!row.historyEmpty)return 'Архивирование сезона с историей требует сверки результатов, регистраций и оплат.';
 return '';
}
