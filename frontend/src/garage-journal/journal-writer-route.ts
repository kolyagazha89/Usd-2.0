import {vehicleWorkspacePath} from '../participant/garage-workspace-model.ts';

export const journalWriterRoute='/participant/journal/write';
const id=/^[a-z0-9_-]{1,128}$/i;
export function parseJournalWriter(path:string){
 const [route,search]=path.split('?');
 if(route!==journalWriterRoute)return null;
 const query=new URLSearchParams(search);
 const carId=query.get('carId')??'',entryId=query.get('entryId')??'',stageId=query.get('stageId')??'';
 return {carId,entryId,stageId,valid:id.test(carId)&&(!query.has('entryId')||id.test(entryId))&&
  (!query.has('stageId')||id.test(stageId))&&['carId','entryId','stageId'].every(key=>query.getAll(key).length<=1)};
}
export function journalWriterPath(carId:string,entryId='',stageId=''){
 const params=new URLSearchParams({carId});
 if(entryId)params.set('entryId',entryId);
 if(stageId)params.set('stageId',stageId);
 return journalWriterRoute+'?'+params;
}
export function journalWriterReturn(path:string,source?:unknown){
 const writer=parseJournalWriter(path);
 if(!writer?.valid)return {target:'/participant?tab=cars',useHistory:false};
 const fallback=vehicleWorkspacePath(writer.carId,'journal',writer.stageId);
 // This state is written only for same-car Garage → writer navigation.
 // Check all persisted fields again after a full reload; never use a supplied URL verbatim.
 if(typeof source==='string'){
  const [route,search]=source.split('?'),params=new URLSearchParams(search);
  if(route==='/participant/car'&&params.get('section')==='journal'&&params.get('carId')===writer.carId&&
   (params.get('stageId')??'')===writer.stageId&&[...params.keys()].every(key=>['section','carId','stageId','journalPage'].includes(key))&&
   ['section','carId','stageId','journalPage'].every(key=>params.getAll(key).length<=1)){
   const page=params.get('journalPage');
   if(page===null||/^(?:0|[1-9]\d?)$/.test(page))return {target:source,useHistory:true};
  }
 }
 return {target:fallback,useHistory:false};
}
