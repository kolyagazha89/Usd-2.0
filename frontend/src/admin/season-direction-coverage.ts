export type DirectionStats={id:string;name:string;athletes:number;classEntries:number;actualAthletes:number};
export type DirectionReport={season:{year:number};totals:{actualParticipants:number};directions:readonly DirectionStats[]};
const round=(num:number)=>Math.round(num*100)/100;

function coverage(report:DirectionReport|undefined,row:DirectionStats|undefined){
 if(!report||!row)return null;
 const denominator=report.totals.actualParticipants;
 return {...row,share:denominator>0?round(row.actualAthletes*100/denominator):null};
}

/** Shares are per unique participant with results; athletes can appear in more than one direction. */
export function summarizeDirectionCoverage(current:DirectionReport,baseline?:DirectionReport){
 const before=new Map((baseline?.directions??[]).map(row=>[row.id,row]));
 const after=new Map(current.directions.map(row=>[row.id,row]));
 return [...new Set([...after.keys(),...before.keys()])].map(id=>{
  const now=coverage(current,after.get(id));
  const old=coverage(baseline,before.get(id));
  const compatible=Boolean(now&&old&&now.name===old.name);
  const difference=compatible&&now!.share!==null&&old!.share!==null?now!.actualAthletes-old!.actualAthletes:null;
  return {id,name:(now??old)!.name,current:now,baseline:old,compatible,
   change:difference===null?null:{
    difference,
    percent:old!.actualAthletes>0?round(difference*100/old!.actualAthletes):null,
   },
  };
 });
}
