type TitleIdentity = {year:number;classId:string;id:string;place:number};
type TitleGroup<T> = {id:string;classId:string;rows:T[]};

/** Group only returned titles; never infer missing podium places or mix editions. */
export function groupSeasonTitles<T extends TitleIdentity>(rows:readonly T[]) {
 const seasons=new Map<number,Map<string,{id:string;places:Map<number,T>}>>();
 for(const row of rows){
  let classes=seasons.get(row.year);
  if(!classes){classes=new Map();seasons.set(row.year,classes);}
  let group=classes.get(row.classId);
  if(!group||group.id!==row.id){group={id:row.id,places:new Map()};classes.set(row.classId,group);}
  group.places.set(row.place,row);
 }
 return [...seasons].sort(([a],[b])=>b-a).map(([year,classes])=>({year,
  groups:[...classes].sort(([a],[b])=>a<b?-1:a>b?1:0).map(([classId,group]):TitleGroup<T>=>({
   id:group.id,classId,rows:[...group.places.values()].sort((a,b)=>a.place-b.place),
  })),
 }));
}
