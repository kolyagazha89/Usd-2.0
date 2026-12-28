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
  if(block.kind==='list')return block.items.some(i=>i.trim())?[block]:[];
  if(block.kind==='link')return block.text.trim()||block.href.trim()?[block]:[];
  return block.text.trim()?[block]:[];
 }),sources:value.sources.filter(row=>row.label.trim()||row.href.trim())};
}
