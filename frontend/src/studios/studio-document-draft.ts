import {fromArticleBlocks,safeDocumentLink,type DocumentBlock} from '../garage-journal/document-engine/model.ts';
import type {StudioWork} from './studio-model';

export type StudioDraft={workId:string;sourceId?:string;revision:string;title:string;url:string;blocks:DocumentBlock[];projectLinkSeed?:string;pendingSave?:'create'|'edit';portfolioProtocol?:2;workRevision?:string;requestKey?:string;membership?:'LISTED'|'ARCHIVED'};
const projectLinkLabel='Открыть проект';
function generatedProjectLink(blocks:DocumentBlock[],previous:string){
 const matching=blocks.filter((block):block is Extract<DocumentBlock,{kind:'link'}>=>
  block.kind==='link'&&block.text===projectLinkLabel&&safeDocumentLink(block.href)===previous);
 return matching.length===1?matching[0]:undefined;
}

export function openWork(work:StudioWork|undefined,revision:string):StudioDraft{
 const url=work?.url??'',href=safeDocumentLink(url.trim());
 const blocks:DocumentBlock[]=work?.articleBlocks?[...work.articleBlocks]:[
  ...(work?.description??'').split(/\n\s*\n/).filter(text=>text.trim()).map(text=>({kind:'paragraph' as const,text})),
  ...(work?.photos??[]).map((p,i)=>({kind:'image' as const,assetId:p.id,alt:p.caption??'',caption:p.caption??'',...(i===0?{cover:true as const}:{})})),
 ];
 // A URL-only gallery already has meaningful content. Show the real project
 // link in the new editor; do not make a write until the owner saves.
 if(work&&!work.articleFormat&&!blocks.length&&href)blocks.push({kind:'link',text:projectLinkLabel,href});
 const projectLinkSeed=href&&generatedProjectLink(blocks,href)?href:undefined;
 const selected=work?.photos?.[0]?.id;
 const initial=selected&&!blocks.some(b=>b.kind==='image'&&b.cover)?blocks.map(b=>b.kind==='image'&&b.assetId===selected?{...b,cover:true as const}:b):blocks;
 return {workId:work?.id??crypto.randomUUID(),title:work?.title??'',url,blocks:initial,revision,...(projectLinkSeed?{projectLinkSeed}:{})};
}
/** Keep an untouched generated link in agreement with the separate project URL. */
export function syncStudioProjectLink(draft:StudioDraft):StudioDraft{
 const previous=draft.projectLinkSeed;
 if(!previous)return draft;
 const link=generatedProjectLink(draft.blocks,previous),value=draft.url.trim();
 if(!link)return draft;
 if(!value)return {...draft,url:'',blocks:draft.blocks.filter(block=>block!==link),projectLinkSeed:undefined};
 const href=safeDocumentLink(value);
 if(!href||href===previous)return draft;
 return {...draft,blocks:draft.blocks.map(block=>block===link?{...link,href}:block),projectLinkSeed:href};
}

const uuidRevision=(value:unknown)=>typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value);
export function readWorkRecovery(key:string,expected?:string):StudioDraft|null{
 try{
  const raw=sessionStorage.getItem(key);if(!raw||raw.length>524288)return null;
  const draft=JSON.parse(raw) as StudioDraft;
  if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(draft.workId)||expected&&draft.workId!==expected&&draft.sourceId!==expected||
   draft.pendingSave!==undefined&&draft.pendingSave!=='edit'&&draft.pendingSave!=='create'||
   draft.sourceId!==undefined&&!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(draft.sourceId)||
   !(draft.portfolioProtocol===2?uuidRevision(draft.revision)&&(draft.workRevision===undefined||uuidRevision(draft.workRevision))&&(draft.requestKey===undefined||uuidRevision(draft.requestKey))&&(draft.membership===undefined||draft.membership==='LISTED'||draft.membership==='ARCHIVED')&&(!draft.pendingSave||Boolean(draft.requestKey)):draft.portfolioProtocol===undefined&&/^[a-f0-9]{64}$/.test(draft.revision))||typeof draft.title!=='string'||typeof draft.url!=='string'||draft.projectLinkSeed!==undefined&&safeDocumentLink(draft.projectLinkSeed)!==draft.projectLinkSeed||!Array.isArray(draft.blocks)||draft.blocks.length>256)return null;
  fromArticleBlocks(draft.blocks);return draft;
 }catch{return null;}
}

export const studioDraftKey=(account:string,studio:string,work:string,protocol?:2)=>(protocol===2?'usd.studio-work.v2.tab:':'usd.studio-work.tab:')+JSON.stringify([account,studio,work]);
