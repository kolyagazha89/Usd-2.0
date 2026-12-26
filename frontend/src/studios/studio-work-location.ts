import {verifiedStudioCabinet} from './studio-save-receipt.ts';
import type {StudioCabinetCard} from './StudioCabinet';

type Receipt={location:'portfolio'|'archive';card:StudioCabinetCard};

/** A missing work in a public list does not prove that the private archive owns it. */
export function studioWorkLocation(value:unknown,studioId:string,workId:string):Receipt|undefined{
 // This very snapshot replaces the cabinet used for privacy, authoring, ordering and editing.
 // Require the same full private contract as document reconciliation, not merely two lists of IDs.
 if(!verifiedStudioCabinet(value,studioId,true)||value.portfolioProtocol===2)return;
 const works=value.profile.works!,archive=value.archivedWorks!;
 if(works.length+archive.length>40)return;
 if(works.some(w=>w.id===workId))return {location:'portfolio',card:value};
 if(archive.some(w=>w.id===workId))return {location:'archive',card:value};
}
