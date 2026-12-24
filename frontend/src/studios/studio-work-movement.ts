import {apiPatch,readFreshStudioCabinet} from '../api';
import {studioWorkLocation} from './studio-work-location';

/** One explicit move at most. A retry of an uncertain move only reads. */
export async function inspectStudioMove(studioId:string,workId:string,action:'withdraw'|'restore',revision:string,checkOnly:boolean){
 const wanted=action==='withdraw'?'archive':'portfolio';
 if(!checkOnly){
  try{
   const response=await apiPatch<unknown>('/studio-applications/me/cabinet/'+encodeURIComponent(studioId)+'/works/'+encodeURIComponent(workId)+'/visibility',{revision,action});
   const receipt=studioWorkLocation(response,studioId,workId);
   if(receipt?.location===wanted&&receipt.card.revision!==revision)return receipt;
  }catch(e){
   const code=(e as {status?:number}|null)?.status;
   if(code&&code>=400&&code<500&&code!==408&&code!==409)throw e;
  }
 }
 try{
  const fresh=await readFreshStudioCabinet<{items?:unknown[]}>();
  const row=Array.isArray(fresh?.items)?fresh.items.find(v=>v&&typeof v==='object'&&'id' in v&&v.id===studioId):undefined;
  const receipt=studioWorkLocation(row,studioId,workId);
  // A row at the original version cannot confirm a move away from its original location.
  return receipt?.location===wanted&&receipt.card.revision===revision?undefined:receipt;
 }catch{return undefined}
}
