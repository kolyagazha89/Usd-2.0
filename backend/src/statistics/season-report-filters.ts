import type {SeasonRecord,SeasonRegistration} from './season-summary';

export type SeasonFilters={directionId?:string;classId?:string;teamId?:string};
export type ScopedSeasonRecord=SeasonRecord&{
 classId:string;resultId:string|null;class:{direction:{id:string;name:string}};
};
type Option={id:string;name:string};
type ClassOption=Option&{directionId:string};
const byName=(a:Option,b:Option)=>a.name.localeCompare(b.name,'ru')||a.id.localeCompare(b.id);

export function seasonReportFacets(rows:SeasonRegistration[]){
 const directions=new Map<string,Option&{sortOrder:number}>(),classes=new Map<string,ClassOption&{sortOrder:number}>(),teams=new Map<string,Option>();
 for(const row of rows){
  if(row.status!=='ACTIVE'&&row.status!=='CANCELLED')continue;
  const teamId=row.teamIdAtInspection?.trim(),teamName=row.teamNameAtInspection?.trim();
  // Only an actual, named frozen team ID is filterable. Current profile, free text
  // and name-only archives are not a reliable identity across seasons.
  if(teamId&&teamName){
   const old=teams.get(teamId);
   if(!old||byName({id:teamId,name:teamName},old)<0)teams.set(teamId,{id:teamId,name:teamName});
  }
  for(const entry of row.classes){
   const {id,name,direction,sortOrder}=entry.class;
   directions.set(direction.id,{id:direction.id,name:direction.name,sortOrder:direction.sortOrder});
   classes.set(id,{id,name,directionId:direction.id,sortOrder});
  }
 }
 const orderedDirections=[...directions.values()].sort((a,b)=>a.sortOrder-b.sortOrder||byName(a,b));
 const positions=new Map(orderedDirections.map((option,i)=>[option.id,i]));
 return {directions:orderedDirections,classes:[...classes.values()].sort((a,b)=>positions.get(a.directionId)!-positions.get(b.directionId)!||a.sortOrder-b.sortOrder||byName(a,b)),teams:[...teams.values()].sort(byName)};
}

type Facets=ReturnType<typeof seasonReportFacets>;
export function appliedSeasonFilters(facets:Facets,filters:SeasonFilters){
 const direction=facets.directions.find(option=>option.id===filters.directionId);
 const klass=facets.classes.find(option=>option.id===filters.classId);
 const team=facets.teams.find(option=>option.id===filters.teamId);
 if((filters.directionId&&!direction)||(filters.classId&&!klass)||(filters.teamId&&!team)||(direction&&klass&&klass.directionId!==direction.id))return null;
 return {direction:direction??facets.directions.find(option=>option.id===klass?.directionId),class:klass,team};
}

export function scopeSeasonEntries(rows:SeasonRegistration[],records:ScopedSeasonRecord[],filters:SeasonFilters){
 const {directionId,classId,teamId}=filters;
 const hasClassScope=Boolean(directionId||classId);
 const registrations=rows.flatMap(row=>{
  if(teamId&&row.teamIdAtInspection?.trim()!==teamId)return [];
  if(!hasClassScope)return [row];
  const classes=row.classes.filter(entry=>
   (!directionId||entry.class.direction.id===directionId)&&(!classId||entry.classId===classId));
  return classes.length?[{...row,classes}]:[];
 });
 const teamResultIds=new Set(teamId?registrations.filter(row=>row.status==='ACTIVE').flatMap(row=>row.classes.flatMap(entry=>entry.results.map(result=>result.id))):[]);
 return {registrations,records:records.filter(record=>
  (!directionId||record.class.direction.id===directionId)&&(!classId||record.classId===classId)
  &&(!teamId||(record.resultId!==null&&teamResultIds.has(record.resultId))))};
}
