import {fromArticleBlocks,type DocumentBlock} from '../garage-journal/document-engine/model';
import type {StudioWork} from './studio-model';

export type StudioDraft={workId:string;sourceId?:string;revision:string;title:string;url:string;blocks:DocumentBlock[]};
export function openWork(work:StudioWork|undefined,revision:string):StudioDraft{
 const blocks:DocumentBlock[]=work?.articleBlocks??[
  ...(work?.description??'').split(/\n\s*\n/).filter(Boolean).map(text=>({kind:'paragraph' as const,text})),
  ...(work?.photos??[]).map((p,i)=>({kind:'image' as const,assetId:p.id,alt:p.caption??'',caption:p.caption??'',...(i===0?{cover:true as const}:{})})),
 ];
 const selected=work?.photos?.[0]?.id;
 const initial=selected&&!blocks.some(b=>b.kind==='image'&&b.cover)?blocks.map(b=>b.kind==='image'&&b.assetId===selected?{...b,cover:true as const}:b):blocks;
 return {workId:work?.id??crypto.randomUUID(),title:work?.title??'',url:work?.url??'',blocks:initial,revision};
}
export function readWorkRecovery(key:string,expected?:string):StudioDraft|null{
 try{
  const raw=sessionStorage.getItem(key);if(!raw||raw.length>524288)return null;
  const draft=JSON.parse(raw) as StudioDraft;
  if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(draft.workId)||expected&&draft.workId!==expected&&draft.sourceId!==expected||
   draft.sourceId!==undefined&&!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(draft.sourceId)||
   !/^[a-f0-9]{64}$/.test(draft.revision)||typeof draft.title!=='string'||typeof draft.url!=='string'||!Array.isArray(draft.blocks)||draft.blocks.length>256)return null;
  fromArticleBlocks(draft.blocks);return draft;
 }catch{return null;}
}

export const studioDraftKey=(account:string,studio:string,work:string)=>'usd.studio-work.tab:'+JSON.stringify([account,studio,work]);
