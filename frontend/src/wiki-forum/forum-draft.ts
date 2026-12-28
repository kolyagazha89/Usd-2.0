import type {DocumentBlock} from '../garage-journal/document-engine/model';

export type ForumPayload={requestKey:string;document:DocumentBlock[];title?:string;category?:string;tags?:string[];replyToId?:string};
export type ForumDraft={title:string;category:string;tags:string;blocks:DocumentBlock[];requestKey:string;replyToId?:string;pending?:ForumPayload};
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const blocks=(value:unknown):value is DocumentBlock[]=>Array.isArray(value)&&value.length<=80&&value.every(b=>b&&typeof b==='object'&&['paragraph','heading','quote','list','link'].includes(b.kind)&&(b.kind==='list'?Array.isArray(b.items)&&b.items.every((v:unknown)=>typeof v==='string'):typeof b.text==='string'));
export const forumDraftKey=(accountId:string,scope:string)=>'usd-forum-draft:'+encodeURIComponent(accountId)+':'+encodeURIComponent(scope);
export function readForumDraft(key?:string):ForumDraft|undefined{
 if(!key)return;
 try{const raw=sessionStorage.getItem(key);if(!raw||raw.length>300000)return;const d=JSON.parse(raw);
  if(!d||typeof d.title!=='string'||typeof d.category!=='string'||typeof d.tags!=='string'||typeof d.requestKey!=='string'||!UUID.test(d.requestKey)||!blocks(d.blocks)||(d.replyToId!==undefined&&(typeof d.replyToId!=='string'||!UUID.test(d.replyToId))))return;
  if(d.pending){const p=d.pending;if(p.requestKey!==d.requestKey||!blocks(p.document)||p.replyToId!==d.replyToId||p.title!==undefined&&typeof p.title!=='string'||p.category!==undefined&&typeof p.category!=='string'||p.tags!==undefined&&(!Array.isArray(p.tags)||!p.tags.every((t:unknown)=>typeof t==='string')))return;}
  return d;
 }catch{/* Storage optional. */}
}
export function saveForumDraft(key:string|undefined,draft:ForumDraft){if(!key)return;try{sessionStorage.setItem(key,JSON.stringify(draft))}catch{/* Storage optional. */}}
export function clearForumDraft(key?:string){if(!key)return;try{sessionStorage.removeItem(key)}catch{/* Storage optional. */}}
export function forumFilterParams(params:URLSearchParams){
 const value=(key:string)=>params.get(key)??'',page=value('fpage');
 const sort=value('sort'),filter=value('filter'),category=value('category'),tag=value('tag'),q=value('q');
 return {page:/^(0|[1-9]\d?)$/.test(page)?Number(page):0,sort:['recent','new','answers'].includes(sort)?sort:'recent',filter:['all','unanswered','solved'].includes(filter)?filter:'all',category:/^[a-z0-9][a-z0-9-]{0,63}$/.test(category)?category:'',tag:/^[\p{L}\p{N}][\p{L}\p{N}_-]{0,23}$/u.test(tag)?tag:'',q:q.trim().slice(0,100)};
}
export function forumTagsInput(text:string){
 const tags=text.split(',').map(s=>s.trim()).filter(Boolean);
 const normalized=tags.map(s=>s.normalize('NFC').toLocaleLowerCase('ru-RU').replace(/^#/,'').trim());
 return tags.length<=6&&tags.every(t=>t.length<=24)&&normalized.every(t=>/^[\p{L}\p{N}][\p{L}\p{N}_-]*$/u.test(t))&&new Set(normalized).size===tags.length?tags:undefined;
}
