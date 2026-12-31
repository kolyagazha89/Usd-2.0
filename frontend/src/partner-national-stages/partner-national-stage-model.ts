export const partnerNationalStagesPath='/participant/partner-stages';
export const partnerNationalStageBase='/competition-contexts/partner/stages';
export const partnerStageUiEnabled=(gate:unknown,venue:boolean)=>gate==='partner-national-stage-admin-v1'&&!venue;
export const partnerStageCapability='OWN_NATIONAL_STAGE_ADMIN_V1';
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const exact=(v:Record<string,unknown>,keys:readonly string[])=>Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);
const scopeCountry=(v:unknown):v is string=>typeof v==='string'&&v!=='RU'&&/^[A-Z]{2}$/.test(v);
const scopeSeries=(v:unknown):v is string=>typeof v==='string'&&v!=='RU'&&v!=='INT'&&/^[A-Z][A-Z0-9_-]{1,31}$/.test(v);
const int=(v:unknown,min:number,max:number):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max;
const iso=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const canonical=(v:unknown,max:number):string|null=>typeof v==='string'&&!/[\p{Cc}\p{Bidi_Control}]/u.test(v)&&v.trim().normalize('NFC').length>0&&v.trim().normalize('NFC').length<=max?v.trim().normalize('NFC'):null;
const text=(v:unknown,max:number):v is string=>typeof v==='string'&&canonical(v,max)===v;
const civil=(v:unknown,year:number):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number(v.slice(0,4))===year&&Number.isFinite(Date.parse(v+'T12:00:00Z'))&&new Date(v+'T12:00:00Z').toISOString().slice(0,10)===v;
export type NationalSeason={id:string;year:number;name:string;status:'DRAFT'|'ACTIVE'|'ARCHIVED';isActive:boolean};
export type NationalStage={id:string;seasonId:string;stageNumber:number;name:string;city:string|null;calendarDate:string;status:'DRAFT'|'PUBLISHED'|'COMPLETED'|'CANCELLED';revision:string;editable:boolean};
type Scope={countryCode:string;seriesCode:string};
export type PartnerStagePortfolio=Scope&{seasons:NationalSeason[];stages:NationalStage[];limit:500};
export type PartnerStageForm={seasonId:string;name:string;city:string;calendarDate:string};
type Data={operationId:string;name:string;city:string|null;calendarDate:string};
export type PartnerStageCommand=Data&({seasonId:string}|{expectedRevision:string});
const keys=['id','seasonId','stageNumber','name','city','calendarDate','status','revision','editable'] as const;
function readStage(raw:unknown,data:Pick<PartnerStagePortfolio,'seasons'>):NationalStage|null{
 if(!record(raw)||!exact(raw,keys)||!id(raw.id)||!id(raw.seasonId)||!int(raw.stageNumber,1,2147483647)||!text(raw.name,raw.editable===true?160:250)||(raw.city!==null&&!text(raw.city,raw.editable===true?120:200))||!iso(raw.revision)||typeof raw.editable!=='boolean'||raw.editable&&raw.status!=='DRAFT'||(raw.status!=='DRAFT'&&raw.status!=='PUBLISHED'&&raw.status!=='COMPLETED'&&raw.status!=='CANCELLED'))return null;
 const season=data.seasons.find(item=>item.id===raw.seasonId);
 if(!season||!civil(raw.calendarDate,raw.editable===true?season.year:Number(String(raw.calendarDate).slice(0,4)))||raw.editable===true&&!canCreateSeasonStage(season))return null;
 return {id:raw.id,seasonId:raw.seasonId,stageNumber:raw.stageNumber,name:raw.name,city:raw.city as string|null,calendarDate:raw.calendarDate,status:raw.status,revision:raw.revision,editable:raw.editable};
}
export function parsePartnerStagePortfolio(raw:unknown):PartnerStagePortfolio|null{
 if(!record(raw)||!exact(raw,['countryCode','seriesCode','seasons','stages','capability','globalAuthority','publishAuthorized','limit'])||!scopeCountry(raw.countryCode)||!scopeSeries(raw.seriesCode)||raw.capability!==partnerStageCapability||raw.globalAuthority!==false||raw.publishAuthorized!==false||raw.limit!==500||!Array.isArray(raw.seasons)||raw.seasons.length>500||!Array.isArray(raw.stages)||raw.stages.length>500)return null;
 const seasons:NationalSeason[]=[],stages:NationalStage[]=[],seasonIds=new Set<string>(),years=new Set<number>(),stageIds=new Set<string>(),numbers=new Set<string>();
 for(const s of raw.seasons){
  if(!record(s)||!exact(s,['id','year','name','status','isActive'])||!id(s.id)||seasonIds.has(s.id)||!int(s.year,2000,3000)||years.has(s.year)||!text(s.name,250)||(s.status!=='DRAFT'&&s.status!=='ACTIVE'&&s.status!=='ARCHIVED')||typeof s.isActive!=='boolean')return null;
  seasonIds.add(s.id);years.add(s.year);seasons.push({id:s.id,year:s.year,name:s.name,status:s.status,isActive:s.isActive});
 }
 for(const item of raw.stages){
  const stage=readStage(item,{seasons});if(!stage||stageIds.has(stage.id)||numbers.has(stage.seasonId+':'+stage.stageNumber))return null;
  stageIds.add(stage.id);numbers.add(stage.seasonId+':'+stage.stageNumber);stages.push(stage);
 }
 return {countryCode:raw.countryCode,seriesCode:raw.seriesCode,seasons,stages,limit:500};
}
export const portfolioMatchesScope=(data:Scope,scope:Scope)=>data.countryCode===scope.countryCode&&data.seriesCode===scope.seriesCode;
export function parsePartnerStage(raw:unknown,data:PartnerStagePortfolio,id:string):NationalStage|null{const stage=readStage(raw,data);return stage?.id===id?stage:null;}
export function partnerStagePath(idValue:string){if(!id(idValue))throw Error('Invalid stage ID');return partnerNationalStageBase+'/'+encodeURIComponent(idValue);}
export const canCreateSeasonStage=(season:NationalSeason)=>season.status==='ACTIVE'&&season.isActive;
export function canEditStage(data:PartnerStagePortfolio,stage:NationalStage){
 return stage.editable&&stage.status==='DRAFT'&&data.seasons.some(s=>s.id===stage.seasonId&&canCreateSeasonStage(s))&&data.stages.some(s=>s.id===stage.id&&keys.every(k=>s[k]===stage[k]));
}
export function partnerStageCommand(data:PartnerStagePortfolio,prior:NationalStage|null,form:PartnerStageForm,operationId:string):PartnerStageCommand|null{
 const season=data.seasons.find(s=>s.id===form.seasonId),name=canonical(form.name,160),city=form.city.trim()===''?null:canonical(form.city,120);
 if(!uuid(operationId)||!season||!canCreateSeasonStage(season)||!name||(form.city.trim()!==''&&!city)||!civil(form.calendarDate,season.year))return null;
 if(prior&&(!canEditStage(data,prior)||prior.seasonId!==season.id||prior.name===name&&prior.city===city&&prior.calendarDate===form.calendarDate))return null;
 if(!prior&&data.stages.length>=data.limit)return null;
 const common={operationId,name,city,calendarDate:form.calendarDate};
 return prior?{...common,expectedRevision:prior.revision}:{...common,seasonId:season.id};
}
/** A write acknowledgement cannot substitute for a fresh read of the catalogue. */
export function confirmsPartnerStageWrite(raw:unknown,data:PartnerStagePortfolio,prior:NationalStage|null,command:PartnerStageCommand):NationalStage|null{
 if(!record(raw)||!exact(raw,[...keys,'operationId','replayed'])||raw.operationId!==command.operationId||raw.replayed!==false)return null;
 const stage=readStage(Object.fromEntries(keys.map(k=>[k,raw[k]])),data);
 if(!stage||stage.status!=='DRAFT'||stage.name!==command.name||stage.city!==command.city||stage.calendarDate!==command.calendarDate)return null;
 if(prior){if(!('expectedRevision' in command)||stage.id!==prior.id||stage.seasonId!==prior.seasonId||stage.stageNumber!==prior.stageNumber||command.expectedRevision!==prior.revision||stage.revision<=prior.revision)return null;}
 else if(!('seasonId' in command)||stage.seasonId!==command.seasonId||data.stages.some(s=>s.id===stage.id||s.seasonId===stage.seasonId&&s.stageNumber===stage.stageNumber))return null;
 return stage;
}
export function matchesStageSnapshot(a:NationalStage,b:NationalStage){return keys.every(k=>a[k]===b[k]);}
