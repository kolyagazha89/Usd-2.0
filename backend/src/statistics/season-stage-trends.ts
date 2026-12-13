import type {SeasonStage,SeasonRegistration} from './season-summary';

type Stage=Pick<SeasonStage,'id'|'name'|'stageNumber'|'status'>;
type Entry=Pick<SeasonRegistration,'stageId'|'participantId'|'status'>&{classes:{results:unknown[]}[]};
const rounded=(n:number)=>Math.round(n*100)/100;

export function summarizeStageTrends(stages:Stage[],entries:Entry[]){
 const completed=stages.filter(stage=>stage.status==='COMPLETED').sort((a,b)=>a.stageNumber-b.stageNumber);
 const athletesByStage=new Map(completed.map(stage=>[stage.id,new Set<string>()]));
 for(const row of entries){
  if(row.status==='ACTIVE'&&row.classes.some(entry=>entry.results.length)){
   athletesByStage.get(row.stageId)?.add(row.participantId);
  }
 }
 const frequency={one:0,two:0,threePlus:0};
 const appearancesByAthlete=new Map<string,number>();
 const rows=completed.map(stage=>{
  const people=athletesByStage.get(stage.id)!;
  for(const person of people)appearancesByAthlete.set(person,(appearancesByAthlete.get(person)??0)+1);
  // An empty protocol could mean missing archive data, not an empty venue.
  return {stageNumber:stage.stageNumber,name:stage.name,athletes:people.size||null};
 });
 for(const count of appearancesByAthlete.values())frequency[count===1?'one':count===2?'two':'threePlus']++;
 const transitions=completed.slice(1).flatMap((to,index)=>{
  const from=completed[index];
  if(to.stageNumber!==from.stageNumber+1)return [];
  const before=athletesByStage.get(from.id)!,after=athletesByStage.get(to.id)!;
  const hasBothProtocols=before.size>0&&after.size>0;
  let common=0;
  if(hasBothProtocols)for(const person of before)if(after.has(person))common++;
  return [{fromStageNumber:from.stageNumber,toStageNumber:to.stageNumber,base:before.size||null,
   returned:hasBothProtocols?common:null,percent:hasBothProtocols?rounded(common*100/before.size):null}];
 });
 const stagesWithResults=rows.filter(row=>row.athletes!==null).length;
 const appearances=rows.reduce((total,row)=>total+(row.athletes??0),0);
 return {completedStages:completed.length,stagesWithResults,appearances,
  averagePerStage:stagesWithResults?rounded(appearances/stagesWithResults):null,frequency,stages:rows,transitions};
}
