export type ProfilePrivacyDecision='save'|'confirm'|'unverified';

function linkedVisibility(participantId:unknown,profile:unknown):boolean|undefined{
 const actual=profile as {id?:unknown;isPublic?:unknown}|null|undefined;
 return typeof participantId==='string'&&participantId&&actual?.id===participantId&&typeof actual.isPublic==='boolean'?actual.isPublic:undefined;
}

export function profilePrivacyDecision(participantId:unknown,profile:unknown,requested:unknown):ProfilePrivacyDecision{
 if(typeof requested!=='boolean')return 'save';
 const actual=linkedVisibility(participantId,profile);
 if(actual===undefined)return 'unverified';
 return actual&&!requested?'confirm':'save';
}

// PATCH only an actual edit to the toggle. An unrelated profile save from
// an old tab must not silently overwrite a more recent visibility decision.
export function changedProfileVisibility(participantId:unknown,profile:unknown,requested:unknown):boolean|undefined{
 const actual=linkedVisibility(participantId,profile);
 return actual!==undefined&&typeof requested==='boolean'&&actual!==requested?requested:undefined;
}

export function isHiddenProfileForParticipant(participantId:unknown,response:unknown):boolean{
 if(typeof participantId!=='string'||!participantId||!response||typeof response!=='object')return false;
 const result=response as {participant?:unknown;data?:{participant?:unknown}};
 const actual=(result.participant??result.data?.participant) as {id?:unknown;isPublic?:unknown}|null|undefined;
 return actual?.id===participantId&&actual?.isPublic===false;
}
