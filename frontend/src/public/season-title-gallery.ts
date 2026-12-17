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
