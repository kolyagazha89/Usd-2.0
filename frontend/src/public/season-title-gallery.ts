type TitleIdentity = {year:number;classId:string;id:string;place:number;sourceStageId?:string|null};
type TitleGroup<T> = {id:string;classId:string;rows:T[]};

/** Group only returned titles; never infer missing podium places or mix editions. */
export function groupSeasonTitles<T extends TitleIdentity>(rows:readonly T[]) {
 const seasons=new Map<number,Map<string,{id:string;places:Map<number,T>}>>();
 for(const row of rows){
  let classes=seasons.get(row.year);
  if(!classes){classes=new Map();seasons.set(row.year,classes);}
  // Manual editions share an ID; the final projection has a unique award
  // ID per place. Group the latter by the official stage and class instead.
  const edition=row.sourceStageId?'final:'+row.sourceStageId+':'+row.classId:row.id;
  let group=classes.get(row.classId);
  if(!group||group.id!==edition){group={id:edition,places:new Map()};classes.set(row.classId,group);}
  group.places.set(row.place,row);
 }
 return [...seasons].sort(([a],[b])=>b-a).map(([year,classes])=>({year,
  groups:[...classes].sort(([a],[b])=>a<b?-1:a>b?1:0).map(([classId,group]):TitleGroup<T>=>({
   id:group.id,classId,rows:[...group.places.values()].sort((a,b)=>a.place-b.place),
  })),
 }));
}

/** Direction and class are stored separately, but many official class names
 * already include the direction, e.g. “BassRace 129.9”. Keep the real name. */
export function seasonClassCaption({direction,className}:{direction:string;className:string}){
 const normal=(text:string)=>text.trim().toLowerCase().replace(/^bass[ _-]+race/u,'bassrace');
 const label=normal(className),prefix=normal(direction);
 if(label===prefix||label.startsWith(prefix+' '))return className;
 return direction+' · '+className;
}

export type SeasonTitleCatalogClass = {id:string; direction:{id:string;name:string}};
type TitledClass = TitleIdentity & {className:string;direction:string;nomination?:string|null};
const collator=new Intl.Collator('ru',{numeric:true});
const directionKey=(name:string)=>name.trim().toLowerCase().replace(/^bass[ _-]+race$/u,'bassrace');

/** The public filter catalog already carries the organizer's direction/class order.
 * Archived/unlisted classes still display; an honorary title never takes a class slot. */
export function groupSeasonTitlesByDirection<T extends TitledClass>(
 rows:readonly T[], catalog:readonly SeasonTitleCatalogClass[],
){
 const catalogByClass=new Map(catalog.map((entry,index)=>[entry.id,{...entry,index}]));
 const catalogDirections=new Map<string,{name:string;index:number}>();
 for(const [index,entry] of catalog.entries()){
  const key=directionKey(entry.direction.name);
  if(!catalogDirections.has(key))catalogDirections.set(key,{name:entry.direction.name,index});
 }
 return groupSeasonTitles(rows).map(({year,groups})=>{
  const result=new Map<string,{label:string;order:number;groups:TitleGroup<T>[]}>();
  for(const group of groups){
   const first=group.rows[0];
   const name=catalogByClass.get(group.classId)?.direction.name??first.direction;
   const key=directionKey(name);
   const canonical=catalogDirections.get(key);
   let direction=result.get(key);
   if(!direction){
    direction={label:canonical?.name??name,order:canonical?.index??Number.MAX_SAFE_INTEGER,groups:[]};
    result.set(key,direction);
   }
   direction.groups.push(group);
  }
  return {year,groups,directions:[...result.entries()]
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
export function formatSeasonFinalMeasure(row:{sourceStageId?:string|null;className:string;direction:string;nomination?:string|null;finalMeasure?:SeasonFinalMeasure|null}){
 const m=row.finalMeasure;
 if(!row.sourceStageId||row.nomination||!m||!Number.isFinite(m.value)||m.value<0||
   /bass[\s_-]*race/i.test(row.direction+' '+row.className))return null;
 const unit=m.unit==='DB'?'дБ':m.unit==='MPS'?'м/с':null;
 return unit?finalNumber.format(m.value)+' '+unit:null;
}
