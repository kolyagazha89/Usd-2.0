import {readStudioProfile} from './studio-profile';

export type StudioPlacement='PARTNERS'|'USD_PRO'|'BOTH';

export function isStudioPlacement(value:unknown):value is StudioPlacement {
 return value==='PARTNERS'||value==='USD_PRO'||value==='BOTH';
}

// StudioApplicationsService has always generated studio-<application UUID>.
// Ordinary manual partner IDs are UUIDs without this prefix. The prefix also
// protects an old accepted application whose editor later removed its profile.
export const fromStudioApplication = (id:unknown):boolean =>
 typeof id==='string'&&/^studio-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id);

export function studioPlacement(row:Record<string,unknown>):StudioPlacement {
 if(fromStudioApplication(row.id))return 'USD_PRO';
 if(isStudioPlacement(row.studioPlacement))return row.studioPlacement;
 return row.studioProfile!=null?'BOTH':'PARTNERS';
}

export function publicPartner(row:Record<string,unknown>,proEnabled:boolean){
 if(!row||typeof row!=='object'||Array.isArray(row)||row.isActive===false||row.isPublished===false)return null;
 const studio=row.tier==='STUDIO';
 const placement=studioPlacement(row);
 if(!studio&&fromStudioApplication(row.id))return null;
 const inPartners=!studio||placement!=='USD_PRO';
 const profile=studio&&placement!=='PARTNERS'&&proEnabled&&row.isPublished===true?readStudioProfile(row.studioProfile):null;
 // Public readers (including cached builds) already use work.id as the
 // route segment. Keep the original URL; the cabinet only sees UUIDs.
 if(profile?.works){
  const stored=(row.studioProfile as {works:Record<string,unknown>[]}).works;
  profile.works.forEach((work,index)=>{
   const key=stored[index].legacyKey;
   if(typeof key==='string'&&/^project-[1-8]$/.test(key))work.id=key;
  });
 }
 const inPro=Boolean(profile&&row.id);
 if(!inPartners&&!inPro)return null;
 // Off or invalid USD Pro cards are not in the public API. A deliberately
 // double-listed studio keeps its partner card, but loses the Pro fields.
 return {studioPlacement:!studio?undefined:inPro?(inPartners?'BOTH':'USD_PRO'):'PARTNERS',studioProfile:inPro?profile:null};
}
