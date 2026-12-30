import type {CalendarChoice,CalendarPage,CalendarSeason,CalendarStage} from './public-calendar-v1-model.ts';
const scopePattern=/^[A-Z][A-Z0-9_-]{1,31}$/;
const idPattern=/^[A-Za-z0-9_-]{1,128}$/;
const scope=(v:unknown):v is string=>typeof v==='string'&&v!=='RU'&&scopePattern.test(v);
const id=(v:unknown):v is string=>typeof v==='string'&&idPattern.test(v);
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const exact=(v:Record<string,unknown>,keys:readonly string[])=>Object.keys(v).length===keys.length&&keys.every(key=>Object.hasOwn(v,key));
const label=(v:unknown,max:number):v is string=>typeof v==='string'&&v.trim().length>0&&v.length<=max&&!/[\p{Cc}\p{Cf}]/u.test(v);
export type PerformanceKind='RESULTS'|'RECORDS';
export type PerformanceRoute={state:'ready';kind:PerformanceKind;seriesCode:string|null;seasonId:string|null;stageId:string|null}|{state:'invalid'|'unsupported'};
export type PerformanceSelection={kind:PerformanceKind;seriesCode:string;seasonId:string;stageId:string;page:number};
export const performanceMaxPage=20,performancePageSize=50;
export const publicPerformanceEnabled=(gate:unknown,venue:boolean)=>gate==='ISOLATED_PUBLIC_CONSENTED_PERFORMANCE_READ_V1'&&!venue;
/** Own marker, no aliases and no legacy fallback; ordinary RU routes remain untouched. */
export function readPublicPerformanceRoute(path:string,enabled:boolean):PerformanceRoute|null{
 if(!path.startsWith('/')||path.startsWith('//')||path.includes('\\'))return null;
 let url:URL;try{url=new URL(path,'https://performance.invalid')}catch{return null;}
 const kind=url.pathname==='/results'||url.pathname==='/results/'?'RESULTS':url.pathname==='/records'||url.pathname==='/records/'?'RECORDS':null;
 if(!kind||url.origin!=='https://performance.invalid')return null;
 const q=url.searchParams,marker=q.getAll('performance');
 const alias=[...q.keys()].some(k=>k!=='performance'&&/^performance(?:$|\[|\.)/i.test(k));
 if(!marker.length&&!alias)return null;
 if(alias||url.hash||marker.length!==1||marker[0]!=='regional'||[...q.keys()].some(k=>!['performance','scope','seasonId','stageId'].includes(k)))return {state:'invalid'};
 const series=q.getAll('scope'),seasons=q.getAll('seasonId'),stages=q.getAll('stageId');
 if(series.length>1||seasons.length>1||stages.length>1||(series.length===1&&!scope(series[0]))||
    (seasons.length===1&&(!id(seasons[0])||series.length!==1))||(stages.length===1&&(!id(stages[0])||seasons.length!==1)))return {state:'invalid'};
 if(!enabled)return {state:'unsupported'};
 return {state:'ready',kind,seriesCode:series[0]??null,seasonId:seasons[0]??null,stageId:stages[0]??null};
}
export function publicPerformanceHref(kind:PerformanceKind,seriesCode:string|null=null,seasonId:string|null=null,stageId:string|null=null){
 if(!['RESULTS','RECORDS'].includes(kind)||(seriesCode!==null&&!scope(seriesCode))||(seasonId!==null&&(!id(seasonId)||seriesCode===null))||(stageId!==null&&(!id(stageId)||seasonId===null)))throw Error('Invalid regional performance route');
 const q=new URLSearchParams({performance:'regional'});
 if(seriesCode!==null)q.set('scope',seriesCode);if(seasonId!==null)q.set('seasonId',seasonId);if(stageId!==null)q.set('stageId',stageId);
 return (kind==='RESULTS'?'/results':'/records')+'?'+q;
}
const selectionValid=(v:PerformanceSelection)=>['RESULTS','RECORDS'].includes(v.kind)&&scope(v.seriesCode)&&id(v.seasonId)&&id(v.stageId)&&Number.isInteger(v.page)&&v.page>=1&&v.page<=performanceMaxPage;
export function performancePagePath(value:PerformanceSelection){
 if(!selectionValid(value))throw Error('Invalid regional performance request');
 const q=new URLSearchParams({seriesCode:value.seriesCode,seasonId:value.seasonId,stageId:value.stageId,page:String(value.page)});
 return '/competition-contexts/public/performance-v1/'+(value.kind==='RESULTS'?'results':'records')+'?'+q;
}
/** Positive calendar result, not a URL alone, provides the exact stage anchor. */
export function provenPerformanceTarget(value:PerformanceSelection,choice:CalendarChoice,page:CalendarPage<CalendarStage>&{season:CalendarSeason}):PerformanceSelection|null{
 if(!selectionValid(value)||choice.code!==value.seriesCode||page.season.id!==value.seasonId||page.season.seriesCode!==value.seriesCode||
    !['ACTIVE','ARCHIVED'].includes(page.season.status))return null;
 const candidates=page.items.filter(item=>item.id===value.stageId);
 const stage=candidates[0];
 return candidates.length===1&&stage.seriesCode===value.seriesCode&&stage.seasonId===value.seasonId&&['PUBLISHED','COMPLETED'].includes(stage.status)?{kind:value.kind,seriesCode:value.seriesCode,seasonId:value.seasonId,stageId:value.stageId,page:value.page}:null;
}
type PerformanceUnit='DB'|'MPS'|'OTHER';
type CommonRow={classCode:string;className:string;directionName:string;value:string;unit:PerformanceUnit;athlete:{firstName:string;lastName:string}};
export type PerformanceRow=(CommonRow&{place:number|null;isBest:boolean})|(CommonRow&{isCurrent:boolean});
export type PerformancePage={items:PerformanceRow[];pagination:{page:number;limit:50;hasMore:boolean;windowLimitReached:boolean}};
function row(raw:unknown,kind:PerformanceKind):PerformanceRow|null{
 const base=['classCode','className','directionName','value','unit','athlete'];
 if(!object(raw)||!exact(raw,kind==='RESULTS'?[...base,'place','isBest']:[...base,'isCurrent'])||
    !label(raw.classCode,250)||!label(raw.className,250)||!label(raw.directionName,250)||typeof raw.value!=='string'||! /^-?(?:0|[1-9]\d{0,6})(?:\.\d{1,3})?$/.test(raw.value)||
    (raw.unit!=='DB'&&raw.unit!=='MPS'&&raw.unit!=='OTHER')||!object(raw.athlete)||!exact(raw.athlete,['firstName','lastName'])||!label(raw.athlete.firstName,160)||!label(raw.athlete.lastName,160))return null;
 const common:CommonRow={classCode:raw.classCode,className:raw.className,directionName:raw.directionName,value:raw.value,unit:raw.unit,athlete:{firstName:raw.athlete.firstName,lastName:raw.athlete.lastName}};
 if(kind==='RESULTS'){
  if((raw.place!==null&&(typeof raw.place!=='number'||!Number.isSafeInteger(raw.place)||raw.place<0))||typeof raw.isBest!=='boolean')return null;
  return {...common,place:raw.place,isBest:raw.isBest};
 }
 return typeof raw.isCurrent==='boolean'?{...common,isCurrent:raw.isCurrent}:null;
}
export function parsePerformancePage(raw:unknown,expected:PerformanceSelection):PerformancePage|null{
 if(!selectionValid(expected)||!object(raw)||!exact(raw,['version','capability','readOnly','publicActivationAuthorized','registrationAuthorized','officialProtocol','complete','storedPlacementNotRecomputed','kind','seriesCode','seasonId','stageId','items','pagination'])||
    raw.version!==1||raw.capability!=='PUBLIC_CONSENTED_PERFORMANCE_PARTIAL_V1'||raw.readOnly!==true||raw.publicActivationAuthorized!==false||raw.registrationAuthorized!==false||raw.officialProtocol!==false||raw.complete!==false||raw.storedPlacementNotRecomputed!==true||
    raw.kind!==expected.kind||raw.seriesCode!==expected.seriesCode||raw.seasonId!==expected.seasonId||raw.stageId!==expected.stageId||!Array.isArray(raw.items)||raw.items.length>performancePageSize||
    !object(raw.pagination)||!exact(raw.pagination,['page','limit','hasMore','windowLimitReached'])||raw.pagination.page!==expected.page||raw.pagination.limit!==performancePageSize||
    typeof raw.pagination.hasMore!=='boolean'||typeof raw.pagination.windowLimitReached!=='boolean'||
    (raw.pagination.hasMore&&(expected.page>=performanceMaxPage||raw.items.length!==performancePageSize))||
    (raw.pagination.windowLimitReached&&(expected.page!==performanceMaxPage||raw.items.length!==performancePageSize)))return null;
 const items:PerformanceRow[]=[];
 for(const rawRow of raw.items){const parsed=row(rawRow,expected.kind);if(!parsed)return null;items.push(parsed)}
 return {items,pagination:{page:expected.page,limit:performancePageSize,hasMore:raw.pagination.hasMore,windowLimitReached:raw.pagination.windowLimitReached}};
}
