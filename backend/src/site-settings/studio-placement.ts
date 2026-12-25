import {isDeepStrictEqual} from 'node:util';
import {asStudioObject} from './studio-photo-registry';
import {ConflictException} from '@nestjs/common';
import {readPartnerImageLayout} from './partner-image-layout';
import {readStudioProfile,storedStudioAlias} from './studio-profile';

export type StudioPlacement='PARTNERS'|'USD_PRO'|'BOTH';

export function isStudioPlacement(value:unknown):value is StudioPlacement {
 return value==='PARTNERS'||value==='USD_PRO'||value==='BOTH';
}

// StudioApplicationsService has always generated studio-<application UUID>.
// Ordinary manual partner IDs are UUIDs without this prefix. The prefix also
// protects an old accepted application whose editor later removed its profile.
export const fromStudioApplication = (id:unknown):boolean =>
 typeof id==='string'&&/^studio-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id);

/** Sequence belongs to the existing server-owned studio row. Old rows start at zero. */
export function studioOwnerVisibilityVersion(row:Record<string,unknown>):number{
 const value=row.ownerVisibilityVersion;
 return typeof value==='number'&&Number.isSafeInteger(value)&&value>=0?value:0;
}

export function studioPlacement(row:Record<string,unknown>):StudioPlacement {
 if(fromStudioApplication(row.id))return 'USD_PRO';
 if(isStudioPlacement(row.studioPlacement))return row.studioPlacement;
 return row.studioProfile!=null?'BOTH':'PARTNERS';
}

/**
 * A studio owner pause is not the CMS publication or activation flag.
 * Only persisted server state can carry it through a replacement partners list,
 * including older admin clients and rows with no authored works yet.
 */
export function retainStudioOwnerVisibilityInPartnerPatch(
 incoming:Record<string,unknown>[]|undefined,
 previous:Record<string,unknown>[],
):Record<string,unknown>[]|undefined{
 if(!Array.isArray(incoming))return incoming;
 const stored=new Map(previous.flatMap(row=>row?.tier==='STUDIO'&&typeof row.id==='string'&&fromStudioApplication(row.id)?[[row.id,row] as const]:[]));
 const seen=new Set<string>();
 const result=incoming.map(row=>{
  if(!row||typeof row!=='object'||Array.isArray(row))return row;
  const {hiddenByOwner:_hidden,ownerVisibilityRevision:_ownerRevision,ownerVisibilityVersion:_ownerVersion,logoRevision:_logoVersion,...next}=row;
  const old=typeof row.id==='string'?stored.get(row.id):undefined;
  if(!old){
   // The generic CMS cannot bind private studio-logo objects to other cards.
   const profile=asStudioObject(next.studioProfile);
   if(Object.hasOwn(profile,'logoPhotoId'))throw new ConflictException('Логотип владельца выбирается в кабинете студии.');
   return next;
  }
  seen.add(old.id as string);
  // This public row also anchors the owner's cabinet and private archive.
  // Unpublishing is reversible; removing it or replacing its works is not.
  const before=asStudioObject(old.studioProfile),supplied=next.studioProfile;
  let studioProfile=old.studioProfile;
  if(supplied!==undefined&&supplied!==old.studioProfile){
   const invalid=()=>new ConflictException('Нельзя удалить профиль подтверждённой студии. Чтобы скрыть карточку, снимите её с публикации.');
   if(supplied===null||typeof supplied!=='object'||Array.isArray(supplied))throw invalid();
   const patch=asStudioObject(supplied);
   if(Object.hasOwn(patch,'logoPhotoId')&&patch.logoPhotoId!==before.logoPhotoId)throw new ConflictException('Логотип владельца выбирается в кабинете студии.');
   if(patch.works!==undefined&&!isDeepStrictEqual(patch.works,before.works??[])){
    throw new ConflictException('Состав портфолио меняется в кабинете студии, а не в карточке партнёра.');
   }
   const merged={...before,...patch,...(before.works!==undefined?{works:before.works}:{})};
   if(readStudioProfile({...before,works:undefined})&&!readStudioProfile({...merged,works:undefined}))throw invalid();
   studioProfile=merged;
  }
  return {...next,...(studioProfile!==undefined?{studioProfile}:{}),...(old.hiddenByOwner===true?{hiddenByOwner:true}:{}),
   ...(typeof old.ownerVisibilityRevision==='string'?{ownerVisibilityRevision:old.ownerVisibilityRevision}:{}),
   ...(typeof old.logoRevision==='string'?{logoRevision:old.logoRevision}:{}),
   ...(studioOwnerVisibilityVersion(old)>0?{ownerVisibilityVersion:studioOwnerVisibilityVersion(old)}:{})};
 });
 if([...stored.keys()].some(id=>!seen.has(id))){
  throw new ConflictException('Нельзя удалить привязанную к владельцу студию из списка партнёров. Вместо удаления снимите её с публикации.');
 }
 return result;
}

export function publicPartner(row:Record<string,unknown>,proEnabled:boolean){
 if(!row||typeof row!=='object'||Array.isArray(row)||row.isActive===false||row.isPublished===false)return null;
 const studio=row.tier==='STUDIO';
 if(studio&&fromStudioApplication(row.id)&&row.hiddenByOwner===true)return null;
 const placement=studioPlacement(row);
 if(!studio&&fromStudioApplication(row.id))return null;
 const inPartners=!studio||placement!=='USD_PRO';
 const profile=studio&&placement!=='PARTNERS'&&proEnabled&&row.isPublished===true?readStudioProfile(row.studioProfile):null;
 // Public readers (including cached builds) already use work.id as the
 // route segment. Keep the original URL; the cabinet only sees UUIDs.
 if(profile?.works){
  const stored=(row.studioProfile as {works:Record<string,unknown>[]}).works;
  profile.works.forEach((work,index)=>{
   const key=storedStudioAlias(stored[index].legacyKey);
   if(key)work.id=key;
  });
 }
 if(profile&&!fromStudioApplication(row.id))delete profile.logoPhotoId;
 const inPro=Boolean(profile&&row.id);
 if(!inPartners&&!inPro)return null;
 // Off or invalid USD Pro cards are not in the public API. A deliberately
 // double-listed studio keeps its partner card, but loses the Pro fields.
 return {studioPlacement:!studio?undefined:inPro?(inPartners?'BOTH':'USD_PRO'):'PARTNERS',studioProfile:inPro?profile:null};
}


/** One allowlist and one visibility policy for the legacy CMS and the new
 * paginated public catalogue. Never expose the raw stored profile or its
 * visibility revision, private registries or unknown legacy fields. */
export function publicPartnerCard(row:Record<string,unknown>,proEnabled:boolean){
 const placement=publicPartner(row,proEnabled);
 if(!placement)return null;
 const imageLayout=readPartnerImageLayout(row.imageLayout),ownerVisibilityVersion=studioOwnerVisibilityVersion(row);
 return {...Object.fromEntries(Object.entries(row).filter(([key])=>
  ['id','name','description','photoUrl','website','isActive','isPublished','sortOrder','tier'].includes(key))),
  ...(placement.studioPlacement?{studioPlacement:placement.studioPlacement}:{}),
  ...(imageLayout?{imageLayout}:{}),...(placement.studioProfile?{studioProfile:placement.studioProfile}:{}),
  ...(placement.studioProfile&&fromStudioApplication(row.id)&&ownerVisibilityVersion>0?{ownerVisibilityVersion}:{})};
}
