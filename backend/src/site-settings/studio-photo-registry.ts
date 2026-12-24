export const studioLogoLimit=24;
export const studioLogoStorageKey=(applicationId:string,id:string)=>'private/studio-logo/'+applicationId+'/'+id;
export const studioPhotoStorageKey=(applicationId:string,id:string)=>'private/studio-work/'+applicationId+'/'+id;
export function asStudioObject(value:unknown){
 return value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:{};
}
function readUploads(profile:unknown,key:'studioWorkUploads'|'studioLogoUploads',limit:number){
 const raw=asStudioObject(profile)[key];
 if(!Array.isArray(raw))return [];
 return raw.slice(0,limit).flatMap(value=>{
  const {id,contentType}=asStudioObject(value);
  return typeof id==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)
   &&typeof contentType==='string'&&['image/jpeg','image/png','image/webp'].includes(contentType)
   ?[{id,contentType}]:[];
 });
}

export const readStudioWorkUploads=(profile:unknown)=>readUploads(profile,'studioWorkUploads',80);
export const readStudioLogoUploads=(profile:unknown)=>readUploads(profile,'studioLogoUploads',studioLogoLimit);
