type Unit = 'DB' | 'MPS';
export type ClassReportResult = {
 id:string;
 place:number|null;
 value?:unknown;
 unit?:string;
 verificationStatus?:string;
 isHistorical?:boolean;
};

export function createSeasonClassDetail(direction:string,className:string){
 const bassRace=/bassrace|басс?рейс/i.test((direction+' '+className).replace(/[^\p{L}\p{N}]/gu,''));
 const athletesByStage=new Map<string,Set<string>>();
 const winnersByStage=new Map<string,Set<string>>();
 const best=new Map<Unit,number>();
 let hasPlaces=false;
 return {
  add(stageId:string,athleteId:string,results:ClassReportResult[]){
   if(!results.length)return;
   const athletes=athletesByStage.get(stageId)??new Set<string>();
   athletes.add(athleteId);
   athletesByStage.set(stageId,athletes);
   for(const result of results){
    // The ranking service clears places for ineligible results in measured classes.
    if(result.verificationStatus==='PENDING'||result.place==null||result.place<1)continue;
    hasPlaces=true;
    if(result.place===1){
     const winners=winnersByStage.get(stageId)??new Set<string>();
     winners.add(athleteId);
     winnersByStage.set(stageId,winners);
    }
    const {unit,value}=result;
    if(bassRace||value==null||(unit!=='DB'&&unit!=='MPS'))continue;
    const score=Number(value);
    if(Number.isFinite(score)&&score>=0&&score>(best.get(unit)??-1))best.set(unit,score);
   }
  },
  summary(){
   const appearances=[...athletesByStage.values()].reduce((sum,people)=>sum+people.size,0);
   return {
    stagesWithResults:athletesByStage.size,
    averageAthletesPerStage:athletesByStage.size?Math.round(100*appearances/athletesByStage.size)/100:null,
    winningAppearances:hasPlaces?[...winnersByStage.values()].reduce((sum,people)=>sum+people.size,0):null,
    best:[...best].sort(([a],[b])=>a.localeCompare(b)).map(([unit,value])=>({unit,value})),
    bassRace,
   };
  },
 };
}
