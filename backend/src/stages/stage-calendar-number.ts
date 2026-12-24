import {stageKindOf,stageKindSelection} from './stage-final-state';

type StageForNumber = {id:string;seasonId:string;date:Date;stageNumber:number;status:string;stageKind?:string;metadata?:{kind:string}|null;isDeleted?:boolean};

export const numberedStages = {isDeleted:false,status:{in:['PUBLISHED','COMPLETED'] as Array<'PUBLISHED'|'COMPLETED'>}};
export const stageNumberSelect = {id:true,seasonId:true,date:true,stageNumber:true,status:true,metadata:stageKindSelection} as const;

/** A display ordinal, never an identity. Compare technical numbers only for identical dates. */
export function calendarNumbers(stages: readonly StageForNumber[]) {
 const sorted=stages.filter(s=>!s.isDeleted&&['PUBLISHED','COMPLETED'].includes(s.status)&&(s.stageKind??stageKindOf(s))!=='WINTER_CUP')
  .sort((a,b)=>a.date.getTime()-b.date.getTime()||a.stageNumber-b.stageNumber||a.id.localeCompare(b.id));
 const counters=new Map<string,number>(), numbers=new Map<string,number>();
 for(const stage of sorted){
  const n=(counters.get(stage.seasonId)??0)+1;
  counters.set(stage.seasonId,n);numbers.set(stage.id,n);
 }
 return numbers;
}
