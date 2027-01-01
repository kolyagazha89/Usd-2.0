import {isPublicBassRaceClass} from '../public-result-utils.ts';
export type SeasonTitleIdentity={year:number;seasonId?:string|null;seriesCode?:string|null};
export type TitleIdentity=SeasonTitleIdentity&{classId:string;id:string;place:number;sourceStageId?:string|null};
export type ResolvedSeasonTitle={key:string;year:number;seriesCode?:string;seasonId?:string};
type TitleGroup<T> = {id:string;classId:string;rows:T[]};
const legacySeries='RU'; // Existing cached rows predate sporting series.
const exactId=(row:SeasonTitleIdentity)=>typeof row.seasonId==='string'&&row.seasonId.length>0?row.seasonId:undefined;
const validSeries=(value:unknown):value is string=>typeof value==='string'&&/^[A-Z][A-Z0-9_-]{1,31}$/.test(value);
// Only truly legacy rows have an implicit Russian series. A partly upgraded
// exact row with unknown/invalid series cannot claim a Russian cache alias.
const seriesOf=(row:SeasonTitleIdentity)=>validSeries(row.seriesCode)?row.seriesCode:!exactId(row)&&row.seriesCode==null?legacySeries:undefined;
const exactKey=(id:string)=>'season:'+encodeURIComponent(id);
const legacyKey=(row:SeasonTitleIdentity)=>'legacy:'+encodeURIComponent(seriesOf(row)??String(row.seriesCode??''))+':'+row.year;

/** Resolve old cache rows only against an unambiguous exact season in the same
 * series and year. Rebuild the index across all raw pages: if a later page adds
 * another exact match, an earlier tentative alias must become separate again. */
export function seasonTitleResolver(rows:readonly SeasonTitleIdentity[]){
 const exactByLegacy=new Map<string,Set<string>>();
 for(const row of rows){const id=exactId(row);if(!id||!seriesOf(row))continue;const key=legacyKey(row),ids=exactByLegacy.get(key)??new Set<string>();ids.add(id);exactByLegacy.set(key,ids);}
 return (row:SeasonTitleIdentity):ResolvedSeasonTitle=>{
  const matches=seriesOf(row)?exactByLegacy.get(legacyKey(row)):undefined;const id=exactId(row)??(matches?.size===1?matches.values().next().value:undefined);
  return {key:id?exactKey(id):legacyKey(row),year:row.year,seriesCode:seriesOf(row),...(id?{seasonId:id}:{})};
 };
}
const rowKey=(identity:string,row:TitleIdentity)=>JSON.stringify([identity,row.classId,row.id,row.place]);
export const seasonTitleRowKey=(row:TitleIdentity,season:ResolvedSeasonTitle)=>rowKey(season.key,row);
/** Preserve both old and exact raw identities while fetching more pages. Do
 * not lose an old row if a later page makes the inferred exact alias ambiguous. */
export function mergeRawSeasonTitlePages<T extends TitleIdentity>(previous:readonly T[],next:readonly T[]){
 return [...new Map([...previous,...next].map(row=>[rowKey(exactId(row)?exactKey(exactId(row)!):legacyKey(row),row),row])).values()];
}
/** An exact response is authoritative if it overlaps a cached legacy award.
 * Equal IDs/places in different seasons or classes remain distinct. */
export function dedupeSeasonTitleRows<T extends TitleIdentity>(rows:readonly T[],resolve=seasonTitleResolver(rows)){
 const byAward=new Map<string,T>();
 for(const row of rows){const key=seasonTitleRowKey(row,resolve(row)),old=byAward.get(key);if(!old||exactId(row)||!exactId(old))byAward.set(key,row);}
 return [...byAward.values()];
}
/** Cursor targets are raw identities, not year labels or a prior tentative
 * alias. Resolve again after every page, including overlapping cached rows. */
export function seasonTitleCompletion(rows:readonly SeasonTitleIdentity[],tail:SeasonTitleIdentity|undefined,target:SeasonTitleIdentity|undefined,hasMore:boolean){
 const resolve=seasonTitleResolver(rows),tailKey=tail?resolve(tail).key:undefined,targetKey=target?resolve(target).key:undefined;
 return {tailKey,targetKey,partialSeasonKey:hasMore?tailKey:undefined,canComplete:tailKey!==undefined&&tailKey===targetKey};
}
export function seasonTitleSelectionValue(season:ResolvedSeasonTitle,classId:string,all:readonly ResolvedSeasonTitle[]=[season]){
 if(season.seasonId)return season.key+':'+encodeURIComponent(classId);
 return season.seriesCode===legacySeries&&all.filter(item=>item.year===season.year&&item.seriesCode===legacySeries).length===1?season.year+':'+classId:season.key+':'+encodeURIComponent(classId);
}
/** A fresh exact share link can ask the backend for its season directly,
 * rather than crawling every previous cursor page. This is a read filter only. */
export function seasonIdFromTitleSelection(value:string):string|undefined{
 const match=/^season:([^:]+):(.+)$/.exec(value);if(!match||value.length>1024)return undefined;
 try{const id=decodeURIComponent(match[1]),classId=decodeURIComponent(match[2]);return id&&classId&&id.length<=160&&classId.length<=160?id:undefined}catch{return undefined;}
}
/** The old year:class share link must never select a foreign series. More than
 * one RU season in the year is ambiguous, so there is no implicit selection. */
export function seasonTitleSelectedClass(value:string,season:ResolvedSeasonTitle,all:readonly ResolvedSeasonTitle[]){
 if(!value)return undefined;
 if(value.startsWith('season:')||value.startsWith('legacy:')){
  const alias=season.seasonId?(season.seriesCode?legacyKey(season):''):season.key;
  const prefix=value.startsWith('season:')?season.seasonId?season.key+':':'':
   alias&&(!season.seasonId||all.filter(item=>item.year===season.year&&item.seriesCode===season.seriesCode).length===1)?alias+':':'';
  if(!prefix||!value.startsWith(prefix))return undefined;
  try{const id=decodeURIComponent(value.slice(prefix.length));return id||undefined}catch{return undefined;}
 }
 const prefix=season.year+':';if(season.seriesCode!==legacySeries||!value.startsWith(prefix)||all.filter(item=>item.year===season.year&&item.seriesCode===legacySeries).length!==1)return undefined;
 return value.slice(prefix.length)||undefined;
}

/** Group only returned titles; never infer missing podium places or mix editions. */
export function groupSeasonTitles<T extends TitleIdentity>(rows:readonly T[]) {
 const resolve=seasonTitleResolver(rows);
 const seasons=new Map<string,{season:ResolvedSeasonTitle;classes:Map<string,{id:string;places:Map<number,T>}>}>();
 for(const row of dedupeSeasonTitleRows(rows,resolve)){
  const season=resolve(row);let bucket=seasons.get(season.key);
  if(!bucket){bucket={season,classes:new Map()};seasons.set(season.key,bucket);}
  const classes=bucket.classes;
  // Manual editions share an ID; the final projection has a unique award
  // ID per place. Group the latter by the official stage and class instead.
  const edition=row.sourceStageId?'final:'+row.sourceStageId+':'+row.classId:row.id;
  let group=classes.get(row.classId);
  if(!group||group.id!==edition){group={id:edition,places:new Map()};classes.set(row.classId,group);}
  group.places.set(row.place,row);
 }
 return [...seasons.values()].sort((a,b)=>b.season.year-a.season.year||(a.season.key<b.season.key?-1:a.season.key>b.season.key?1:0)).map(({season,classes})=>({...season,
  groups:[...classes].sort(([a],[b])=>a<b?-1:a>b?1:0).map(([classId,group]):TitleGroup<T>=>({
   id:group.id,classId,rows:[...group.places.values()].sort((a,b)=>a.place-b.place),
  })),
 }));
}

/** Direction and class are stored separately, but many official class names
 * already include the direction, e.g. “BassRace 129.9”. Keep the real name. */
type SeasonTitleClassIdentity={direction:string;className:string;classCode?:string|null};
const isBassRaceTitle=(row:SeasonTitleClassIdentity)=>isPublicBassRaceClass({name:row.className,code:row.classCode,direction:{name:row.direction}});
export function seasonClassCaption(row:SeasonTitleClassIdentity){
 const {className}=row,direction=isBassRaceTitle(row)?'BassRace':row.direction;
 if(isPublicBassRaceClass({name:className}))return className;
 const normal=(text:string)=>text.trim().toLowerCase().replace(/^bass[ _-]+race/u,'bassrace');
 const label=normal(className),prefix=normal(direction);
 if(label===prefix||label.startsWith(prefix+' '))return className;
 return direction+' · '+className;
}

export type SeasonTitleCatalogClass = {id:string; name?:string; code?:string; direction:{id:string;name:string}};
type TitledClass = TitleIdentity & SeasonTitleClassIdentity & {nomination?:string|null};
const collator=new Intl.Collator('ru',{numeric:true});
const directionKey=(name:string)=>isPublicBassRaceClass({direction:{name}})?'bassrace':name.trim().toLowerCase();

/** The public filter catalog already carries the organizer's direction/class order.
 * Archived/unlisted classes still display; an honorary title never takes a class slot. */
export function groupSeasonTitlesByDirection<T extends TitledClass>(
 rows:readonly T[], catalog:readonly SeasonTitleCatalogClass[],
){
 const catalogByClass=new Map(catalog.map((entry,index)=>[entry.id,{...entry,index}]));
 const catalogDirections=new Map<string,{name:string;index:number}>();
 for(const [index,entry] of catalog.entries()){
  const key=isPublicBassRaceClass(entry)?'bassrace':directionKey(entry.direction.name);
  const name=key==='bassrace'&&directionKey(entry.direction.name)!=='bassrace'?'BassRace':entry.direction.name;
  if(!catalogDirections.has(key))catalogDirections.set(key,{name,index});
 }
 return groupSeasonTitles(rows).map(({groups,...season})=>{
  const result=new Map<string,{label:string;order:number;groups:TitleGroup<T>[]}>();
  for(const group of groups){
   const first=group.rows[0];
   const entry=catalogByClass.get(group.classId);
   const name=entry?.direction.name??first.direction;
   const key=isBassRaceTitle(first)||first.nomination==='KING_OF_BASSRACE'||isPublicBassRaceClass(entry)?'bassrace':directionKey(name);
   const label=key==='bassrace'&&directionKey(name)!=='bassrace'?'BassRace':name;
   const canonical=catalogDirections.get(key);
   let direction=result.get(key);
   if(!direction){
    direction={label:canonical?.name??label,order:canonical?.index??Number.MAX_SAFE_INTEGER,groups:[]};
    result.set(key,direction);
   }
   direction.groups.push(group);
  }
  return {...season,groups,directions:[...result.entries()]
   .sort(([a,x],[b,y])=>x.order-y.order||collator.compare(a,b))
   .map(([id,{label,groups:classes}])=>({id,label,groups:classes.sort((a,b)=>
    Number(!!a.rows[0].nomination)-Number(!!b.rows[0].nomination)||
    (catalogByClass.get(a.classId)?.index??Number.MAX_SAFE_INTEGER)-(catalogByClass.get(b.classId)?.index??Number.MAX_SAFE_INTEGER)||
    collator.compare(a.rows[0].className,b.rows[0].className)||collator.compare(a.classId,b.classId),
   )}))};
 });
}

/** Reshelf already approved awards by place in the official class order.
 * An honorific award is not a place and never appears among class winners. */
export function seasonDirectionMedalGroups<T extends TitledClass>(classes:readonly TitleGroup<T>[]){
 const byPlace=new Map<number,T[]>();
 const nominations:T[]=[];
 for(const group of classes)for(const row of group.rows){
  if(row.nomination){nominations.push(row);continue;}
  const awardRows=byPlace.get(row.place)??[];
  awardRows.push(row);byPlace.set(row.place,awardRows);
 }
 return {places:[...byPlace].sort(([a],[b])=>a-b).map(([place,rows])=>({place,rows})),nominations};
}

export type SeasonFinalMeasure = {value:number;unit:'DB'|'MPS'};
const finalNumber=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:3});
/** Never substitute a personal best or infer a unit from the discipline. */
export function formatSeasonFinalMeasure(row:SeasonTitleClassIdentity&{sourceStageId?:string|null;nomination?:string|null;finalMeasure?:SeasonFinalMeasure|null}){
 const m=row.finalMeasure;
 if(!row.sourceStageId||row.nomination||!m||!Number.isFinite(m.value)||m.value<0||
   isBassRaceTitle(row))return null;
 const unit=m.unit==='DB'?'дБ':m.unit==='MPS'?'м/с':null;
 return unit?finalNumber.format(m.value)+' '+unit:null;
}
