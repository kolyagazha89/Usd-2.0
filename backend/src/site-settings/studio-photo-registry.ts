export const studioPhotoStorageKey=(applicationId:string,id:string)=>'private/studio-work/'+applicationId+'/'+id;
export function asStudioObject(value:unknown){
 return value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:{};
}
export function readStudioWorkUploads(profile:unknown){
 const raw=asStudioObject(profile).studioWorkUploads;
 if(!Array.isArray(raw))return [];
 return raw.slice(0,80).flatMap(value=>{
  const {id,contentType}=asStudioObject(value);
  return typeof id==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)
   &&typeof contentType==='string'&&['image/jpeg','image/png','image/webp'].includes(contentType)
   ?[{id,contentType}]:[];
 });
}
