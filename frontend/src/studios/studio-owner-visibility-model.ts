export type StudioVisibilitySnapshot={
 id:string;revision?:string;name:string;description:string;
 isActive:boolean;isPublished:boolean;ownerHidden?:boolean;ownerPublicProfile?:boolean;ownerVisibilityVersion?:number;canManageStudioVisibility?:boolean;profile:{services:string[]};
};
export type StudioVisibilityState='visible'|'owner-hidden'|'moderated'|'profile-hidden';
export const studioVisibilityChanged='usd:studio-visibility-changed';
export type StudioVisibilityChange={id:string;visible:boolean;ownerHidden:boolean;version?:number};
const safeVersion=(value:unknown):value is number=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=0;

export function studioVisibilityState(row:Pick<StudioVisibilitySnapshot,'isActive'|'isPublished'|'ownerHidden'|'ownerPublicProfile'>):StudioVisibilityState{
 return !row.isActive||!row.isPublished?'moderated':row.ownerHidden?'owner-hidden':row.ownerPublicProfile===false?'profile-hidden':'visible';
}
export const isStudioPubliclyVisible=(row:Parameters<typeof studioVisibilityState>[0])=>studioVisibilityState(row)==='visible';
export const studioVisibilityCaption=(row:Parameters<typeof studioVisibilityState>[0])=>({
 visible:'Карточка опубликована','owner-hidden':'Карточка скрыта в кабинете',moderated:'Карточка скрыта редакцией','profile-hidden':'Карточка скрыта из-за закрытого профиля',
})[studioVisibilityState(row)];

export function canChangeStudioVisibility(row:StudioVisibilitySnapshot):boolean{
 return row.canManageStudioVisibility===true&&typeof row.ownerHidden==='boolean'&&safeVersion(row.ownerVisibilityVersion)&&typeof row.revision==='string'&&row.revision.length>0;
}
export function asStudioVisibilitySnapshot<T extends StudioVisibilitySnapshot>(row:unknown,id:string):T|null{
 if(row===null||typeof row!=='object')return null;
 const x=row as Partial<StudioVisibilitySnapshot>;
 return x.id===id&&typeof x.name==='string'&&typeof x.description==='string'&&
  (x.canManageStudioVisibility!==true||canChangeStudioVisibility(x as StudioVisibilitySnapshot))&&
  typeof x.ownerHidden==='boolean'&&typeof x.isActive==='boolean'&&typeof x.isPublished==='boolean'&&
  Array.isArray(x.profile?.services)&&x.profile.services.every(service=>typeof service==='string')?(row as T):null;
}
export function visibilityErrorStatus(error:unknown):number|undefined{
 return error!==null&&typeof error==='object'&&'status' in error&&typeof error.status==='number'?error.status:undefined;
}
/** Rebase a dirty draft only if the confirmed server snapshot did not change its edit base. */
export function studioProfileDraftVisibilityRevision(saved:StudioVisibilitySnapshot,next:StudioVisibilitySnapshot,draftRevision?:string){
 if(draftRevision!==undefined&&draftRevision!==saved.revision)return draftRevision;
 return saved.description===next.description&&JSON.stringify(saved.profile.services)===JSON.stringify(next.profile.services)?next.revision:saved.revision;
}
/** Keep the last observed hide floor. A publish never synthesizes a public row. */
export function updateStudioHideFloors(current:ReadonlyMap<string,number>,change:StudioVisibilityChange):ReadonlyMap<string,number>{
 if(!change.ownerHidden||!safeVersion(change.version)||(current.get(change.id)??-1)>=change.version)return current;
 return new Map(current).set(change.id,change.version);
}
export function withoutHiddenStudios<T extends {partners?:unknown}>(settings:T,floors:ReadonlyMap<string,number>,authoritative=false):T{
 if(!floors.size||!Array.isArray(settings.partners))return settings;
 const partners=settings.partners.filter(row=>{
  const floor=row?.tier==='STUDIO'?floors.get(row.id):undefined;
  return floor===undefined||authoritative&&safeVersion(row.ownerVisibilityVersion)&&row.ownerVisibilityVersion>floor;
 });
 return partners.length===settings.partners.length?settings:{...settings,partners};
}
