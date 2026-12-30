export type PublicationVisibilityState={participantId?:unknown;publicProfileEnabled?:unknown};

export function effectivePublicationVisibility(participantId:unknown,response:unknown):boolean|undefined{
 if(typeof participantId!=='string'||!participantId||!response||typeof response!=='object')return undefined;
 const actual=response as PublicationVisibilityState;
 return actual.participantId===participantId&&typeof actual.publicProfileEnabled==='boolean'?actual.publicProfileEnabled:undefined;
}

export function isHiddenProfileForParticipant(participantId:unknown,response:unknown):boolean{
 return effectivePublicationVisibility(participantId,response)===false;
}

// A failed, malformed, or account-mismatched response is not a public profile.
export async function readPrivacyNoticeVisibility(participantId:unknown,read:()=>Promise<unknown>):Promise<boolean|undefined>{
 try{return effectivePublicationVisibility(participantId,await read());}catch{return undefined;}
}

// Initial read plus three finite retries; never poll indefinitely for consent.
export function privacyNoticeRetryDelay(unknownReads:number):number|null{
 return [0,1000,3000,10000][unknownReads]??null;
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
