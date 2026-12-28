export type PublicationVisibilityState={participantId?:unknown;publicProfileEnabled?:unknown};

export function effectivePublicationVisibility(participantId:unknown,response:unknown):boolean|undefined{
 if(typeof participantId!=='string'||!participantId||!response||typeof response!=='object')return undefined;
 const actual=response as PublicationVisibilityState;
 return actual.participantId===participantId&&typeof actual.publicProfileEnabled==='boolean'?actual.publicProfileEnabled:undefined;
}

export function isHiddenProfileForParticipant(participantId:unknown,response:unknown):boolean{
 return effectivePublicationVisibility(participantId,response)===false;
}

import type {PublicationChoices} from './publication-consent-model';

export function canonicalConsentDraft(
 baseline:{enabled:boolean;stored:PublicationChoices},
 selected:PublicationChoices,
 conditions:string,
 revokeAll=false,
):{choices:PublicationChoices;restrictions:string;identityVisibility?:boolean}|null{
 const intent=revokeAll?false:selected.identity!==baseline.enabled?selected.identity:undefined;
 if(intent===true&&conditions.trim())return null;
 const choices={...selected,identity:intent===undefined?baseline.stored.identity:intent};
 return {choices,restrictions:conditions,...(intent===undefined?{}:{identityVisibility:intent})};
}
