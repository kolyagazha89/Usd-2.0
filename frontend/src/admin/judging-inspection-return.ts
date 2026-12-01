import {judgingResultLink,directionJudgingClasses,automaticJudgingClass,splParticipantKey,type SplEntry} from './results-operations-model.ts';

type Scope={stageId:string;registrationId:string;userId:string;direction:string};
export type SplInspectionDraft={slots:SplEntry[];editedIndex:number};
type Handoff={scope:Scope;token:string;draft?:SplInspectionDraft};
let handoff:Handoff|undefined;
let sequence=0;
const empty=():SplEntry=>({registrationId:'',registrationClassId:'',value:''});

/** Only one transient in-memory handoff; no names, scores or credentials in URLs/storage. */
export function rememberJudgingReturn(scope:Scope,draft?:SplInspectionDraft):string{
 const token=String(++sequence);
 handoff={scope:{...scope},token,draft:draft?{editedIndex:draft.editedIndex,slots:draft.slots.map(s=>({...s}))}:undefined};
 return token;
}
export function takeJudgingReturn(scope:Scope,token:string):Handoff|undefined{
 if(!handoff||handoff.token!==token||handoff.scope.stageId!==scope.stageId||handoff.scope.registrationId!==scope.registrationId||handoff.scope.userId!==scope.userId||handoff.scope.direction!==scope.direction)return undefined;
 const current=handoff;handoff=undefined;return current;
}
export function inspectionFromJudgingLink(stageId:string,registrationId:string,direction:string,token:string):string{
 return '/admin/inspections?'+new URLSearchParams({stageId,registrationId,judgingDirection:direction,judgingReturn:token}).toString();
}
export function returnFromInspectionLink(stageId:string,registrationId:string,params:URLSearchParams):string{
 const path=judgingResultLink(stageId,registrationId);
 const direction=params.get('judgingDirection'),token=params.get('judgingReturn');
 if(params.get('stageId')!==stageId||params.get('registrationId')!==registrationId||!direction||!token)return path;
 return path+'&'+new URLSearchParams({judgingDirection:direction,judgingReturn:token}).toString();
}
/** The edited lane never reuses a stale registration-class ID or score. The
 * other lane retains its draft only while that same class remains eligible. */
export function restoreSplInspectionSlots(draft:SplInspectionDraft,registrations:Record<string,any>[],results:Record<string,any>[]):SplEntry[]{
 const seen=new Set<string>();
 const restored=[empty(),empty()];
 for(const index of [draft.editedIndex,1-draft.editedIndex]){
  if(index!==0&&index!==1)continue;
  const slot=draft.slots[index];
  if(!slot?.registrationId)continue;
  const registration=registrations.find(r=>r.id===slot.registrationId);
  const choices=directionJudgingClasses(registration,results,'spl');
  const participant=splParticipantKey(registration);
  if(!choices.length||seen.has(participant))continue;
  seen.add(participant);
  const unchanged=index!==draft.editedIndex&&choices.some(c=>c.id===slot.registrationClassId);
  restored[index]={registrationId:slot.registrationId,registrationClassId:unchanged?slot.registrationClassId:automaticJudgingClass(choices),value:unchanged?slot.value:''};
 }
 return restored;
}
