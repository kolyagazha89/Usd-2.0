type Stage={id:string;city?:string|null};
type Registration={id:string;participantId:string;stageId:string;source?:string;status:string;participant:{city?:string|null};classes:Array<{results:unknown[]}>};
const normalize=(value?:string|null)=>value?.normalize('NFKC').trim().replace(/\s+/g,' ')||'';
export function summarizeParticipation(stages:Stage[],registrations:Registration[]){
 const stageIds=new Set(stages.map(s=>s.id)),sources=['PRE_REGISTRATION','ON_SITE','IMPORT','UNKNOWN'].map(source=>({source,active:0,cancelled:0}));
 const attendance=new Map<string,Set<string>>(),cities=new Map<string,{name:string;people:Set<string>}>(),stageCities=new Map<string,{name:string;stages:number}>();
 for(const s of stages){const name=normalize(s.city)||'Не указан',key=name.toLocaleLowerCase('ru'),item=stageCities.get(key)??{name,stages:0};item.stages++;stageCities.set(key,item)}
 const activePeople=new Set<string>(),unknownCity=new Set<string>();
 for(const row of registrations){
  if(!stageIds.has(row.stageId)||!['ACTIVE','CANCELLED'].includes(row.status))continue;
  const source=sources.find(s=>s.source===row.source)??sources[3];if(row.status==='CANCELLED'){source.cancelled++;continue}source.active++;
  activePeople.add(row.participantId);
  const city=normalize(row.participant.city);
  if(city){const key=city.toLocaleLowerCase('ru'),item=cities.get(key)??{name:city,people:new Set<string>()};item.people.add(row.participantId);cities.set(key,item)}else unknownCity.add(row.participantId);
  if(row.classes.some(c=>c.results.length)){const ids=attendance.get(row.participantId)??new Set<string>();ids.add(row.stageId);attendance.set(row.participantId,ids)}
 }
 return {sources,repeatAthletes:[...attendance.values()].filter(s=>s.size>1).length,singleStageAthletes:[...attendance.values()].filter(s=>s.size===1).length,withoutResults:activePeople.size-attendance.size,unknownCity:unknownCity.size,cities:[...cities.values()].map(({name,people})=>({name,participants:people.size})).sort((a,b)=>b.participants-a.participants||a.name.localeCompare(b.name,'ru')),stageCities:[...stageCities.values()].sort((a,b)=>b.stages-a.stages||a.name.localeCompare(b.name,'ru'))};
}
