export type StudioVisibilitySnapshot={
 id:string;revision?:string;name:string;description:string;
 isActive:boolean;isPublished:boolean;ownerHidden?:boolean;canManageStudioVisibility?:boolean;profile:{services:string[]};
};
export type StudioVisibilityState='visible'|'owner-hidden'|'moderated';
export const studioVisibilityChanged='usd:studio-visibility-changed';
export type StudioVisibilityChange={id:string;visible:boolean};

export function studioVisibilityState(row:Pick<StudioVisibilitySnapshot,'isActive'|'isPublished'|'ownerHidden'>):StudioVisibilityState{
 return !row.isActive||!row.isPublished?'moderated':row.ownerHidden?'owner-hidden':'visible';
}
export const isStudioPubliclyVisible=(row:Parameters<typeof studioVisibilityState>[0])=>studioVisibilityState(row)==='visible';
export const studioVisibilityCaption=(row:Parameters<typeof studioVisibilityState>[0])=>({
 visible:'Карточка опубликована','owner-hidden':'Карточка скрыта в кабинете',moderated:'Карточка скрыта редакцией',
})[studioVisibilityState(row)];

export function canChangeStudioVisibility(row:StudioVisibilitySnapshot):boolean{
 return row.canManageStudioVisibility===true&&typeof row.ownerHidden==='boolean'&&typeof row.revision==='string'&&row.revision.length>0;
}
export function asStudioVisibilitySnapshot<T extends StudioVisibilitySnapshot>(row:unknown,id:string):T|null{
 if(row===null||typeof row!=='object')return null;
 const x=row as Partial<StudioVisibilitySnapshot>;
 return x.id===id&&typeof x.name==='string'&&typeof x.description==='string'&&
  (x.canManageStudioVisibility!==true||typeof x.revision==='string'&&x.revision.length>0)&&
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
export function updateHiddenStudioIds(current:ReadonlySet<string>,change:StudioVisibilityChange):ReadonlySet<string>{
 if(current.has(change.id)===!change.visible)return current;
 const next=new Set(current);
 if(change.visible)next.delete(change.id);else next.add(change.id);
 return next;
}
export function withoutHiddenStudios<T extends {partners?:unknown}>(settings:T,hidden:ReadonlySet<string>):T{
 if(!hidden.size||!Array.isArray(settings.partners))return settings;
 const partners=settings.partners.filter(row=>row?.tier!=='STUDIO'||!hidden.has(row.id));
 return partners.length===settings.partners.length?settings:{...settings,partners};
}
