import type {DocumentBlock} from '../garage-journal/document-engine/model.ts';
import type {WikiArticle,WikiSource,WikiTopic} from './wiki-model.ts';
export type WikiState='DRAFT'|'SUBMITTED'|'RETURNED'|'REJECTED'|'PUBLISHED'|'DISCARDED';
export type WikiDraft={title:string;excerpt:string;topic:WikiTopic;blocks:DocumentBlock[];sources:WikiSource[]};
export type WikiManuscript={id:string;state:WikiState;revision:number;draft:WikiDraft;hasPublished:boolean;withdrawn:boolean;publishedAt:string|null;publishedRevision:number|null;decisionReason:string|null;submittedAt:string|null;updatedAt:string;sourceThreadId:string|null;canWrite:boolean};
export type WikiPublicArticle=WikiArticle&{authorParticipantId:string;publishedAt:string;articleFormat?:2;blocks?:DocumentBlock[]};
export type WikiPage<T>={items:T[];hasMore:boolean;enabled?:boolean;canWrite?:boolean};
export const wikiStates:Record<WikiState,string>={DRAFT:'Черновик',SUBMITTED:'На проверке',RETURNED:'На доработке',REJECTED:'Отклонена',PUBLISHED:'Опубликована',DISCARDED:'В архиве'};
export const wikiArticleId=(id:unknown):id is string=>typeof id==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id);
export const wikiArticlePath=(id:string)=>'/news/wiki-'+encodeURIComponent(id);
export const wikiAuthorPath=(id?:string)=>'/news?feed=wiki&view=write'+(id?'&article='+encodeURIComponent(id):'');
export const wikiForumPath='/news?feed=wiki&view=forum';
export const contributionRoute=(id:string)=>id.startsWith('wiki-')&&wikiArticleId(id.slice(5))?id.slice(5):null;
export function wikiDraftPayload(value:WikiDraft):WikiDraft {
 return {...value,blocks:value.blocks.flatMap((block):DocumentBlock[]=>{
  if(block.kind==='image')return [{...block,alt:block.alt.trim(),caption:block.caption.trim()}];
  if(block.kind==='list'){const items=block.items.filter(i=>i.trim());return items.length?[{...block,items,...(block.itemRuns?{itemRuns:block.itemRuns.filter((_,i)=>block.items[i].trim())}:{})}]:[];}
  if(block.kind==='link')return block.text.trim()||block.href.trim()?[block]:[];
  return block.text.trim()?[block]:[];
 }),sources:value.sources.filter(row=>row.label.trim()||row.href.trim())};
}

/** Advisory client readiness mirrors the server's published-document minimums;
 * the authoritative validation, ownership and revision checks remain server-side. */
export function wikiSubmissionReadiness(draft:WikiDraft){
 const value=wikiDraftPayload(draft),found=new Set<string>();
 const title=!!value.title.trim()&&value.title.length<=160&&!/[\x00-\x1f\x7f]/.test(value.title);
 const text=value.blocks.some(b=>b.kind!=='image'&&b.kind!=='link'&&(b.kind==='list'?b.items.some(i=>i.trim()):!!b.text.trim()));
 const source=value.sources.length>=1&&value.sources.length<=5&&value.sources.every(row=>{
  const href=row.href.trim(),label=row.label.trim();
  if(!label||row.label.length>120||!href||row.href.length>2048||/[\x00-\x1f\x7f]/.test(row.label)||/\s|\\/.test(href))return false;
  try{const u=new URL(href);if(u.protocol!=='https:'||!u.hostname||u.username||u.password||found.has(u.href))return false;found.add(u.href);return true}catch{return false}
 });
 return {title,text,source,ready:title&&text&&source};
}
