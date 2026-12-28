import {BadRequestException} from '@nestjs/common';
import {normalizeRichArticle} from '../garage-journal/journal-rich-document';
import {wikiTopics} from '../site-settings/wiki-editorial';

export type WikiTopic=typeof wikiTopics[number];
export type WikiSource={label:string;href:string};
const bad=(message:string):never=>{throw new BadRequestException(message)};
const text=(value:unknown,max:number,required=false)=>{
 if(typeof value!=='string'||value.length>max||/[\x00-\x1f\x7f]/.test(value)||required&&!value.trim())return bad('Проверьте заголовок, описание и источники статьи.');
 return value.trim();
};
export const wikiSearchKey=(value:string)=>value.normalize('NFKC').toLocaleLowerCase('ru').replaceAll('ё','е').trim();
export const wikiArticleId=(value:unknown):value is string=>typeof value==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value);
export const emptyWikiDraft=()=>({title:'',excerpt:'',topic:'BASICS' as WikiTopic,blocks:[],sources:[]});
function sources(raw:unknown,required:boolean){
 if(!Array.isArray(raw)||raw.length>5||required&&!raw.length)return bad('Добавьте от 1 до 5 проверяемых источников.');
 const found=new Set<string>();
 return raw.map((entry):WikiSource=>{
  if(!entry||typeof entry!=='object'||Array.isArray(entry)||Object.keys(entry).some(k=>!['label','href'].includes(k)))return bad('Некорректный источник.');
  const label=text(entry.label,120,required),href=text(entry.href,2048,required);
  // Private drafts may contain a citation that is still being written.
  // Every provided URL remains strictly validated; submission requires both.
  if(!href)return {label,href:''};
  try{
   const url=new URL(href);
   if(url.protocol!=='https:'||!url.hostname||url.username||url.password||/\s|\\/.test(href)||found.has(url.href))throw Error();
   found.add(url.href);return {label,href:url.href};
  }catch{return bad('Укажите уникальную HTTPS-ссылку на источник без логина и пароля.');}
 });
}
export function normalizeWikiContribution(raw:unknown,assets:ReadonlySet<string>,required=false){
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return bad('Некорректный черновик.');
 const row=raw as Record<string,unknown>;
 if(Object.keys(row).some(k=>!['title','excerpt','topic','blocks','sources'].includes(k)))return bad('Неизвестное поле статьи.');
 if(!wikiTopics.includes(row.topic as WikiTopic))return bad('Выберите тему.');
 const title=text(row.title,160,required),excerpt=text(row.excerpt,400);
 const doc=normalizeRichArticle(row.blocks,undefined,id=>wikiArticleId(id)&&assets.has(id));
 if(required&&!doc.blocks.some(block=>block.kind!=='image'&&block.kind!=='link'&&(block.kind==='list'?block.items.some(Boolean):!!block.text.trim())))return bad('Добавьте полезный текст статьи.');
 return {title,excerpt,topic:row.topic as WikiTopic,blocks:doc.blocks,sources:sources(row.sources,required)};
}
export type WikiDraft=ReturnType<typeof normalizeWikiContribution>;
export const wikiDraftSearch=(draft:WikiDraft)=>wikiSearchKey([draft.title,draft.excerpt,...draft.blocks.map(b=>b.kind==='image'?b.caption:b.kind==='list'?b.items.join(' '):b.text)].join(' '));
export const wikiPhotoIds=(draft:WikiDraft)=>draft.blocks.flatMap(b=>b.kind==='image'?[b.assetId]:[]);
