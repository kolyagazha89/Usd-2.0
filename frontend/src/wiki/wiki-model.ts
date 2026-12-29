export const wikiTopics={BASICS:'Основы',COMPONENTS:'Компоненты',INSTALLATION:'Установка',MEASUREMENTS:'Измерения'} as const;
export type WikiTopic=keyof typeof wikiTopics;
export type WikiSource={label:string;href:string};
export type WikiEditorial={topic:WikiTopic;author:string;reviewedOn:string;sources:WikiSource[]};
export type WikiArticle={id:string;title:string;excerpt?:string;body?:string;blocks?:unknown;wiki:WikiEditorial};
export const newWikiEditorial=():WikiEditorial=>({topic:'BASICS',author:'',reviewedOn:'',sources:[{label:'',href:''}]});
export function wikiFilter(items:readonly WikiArticle[],topic:string,query:string){
 const key=searchKey(query);
 return items.filter(row=>row.wiki&&(!topic||row.wiki.topic===topic)&&
  (!key||[row.title,row.excerpt,row.body,row.wiki.author,...wikiBlockSearch(row.blocks)].some(text=>searchKey(String(text??'')).includes(key))));
}
export type WikiEditorialScope='all'|'news'|'wiki';
type EditorialRow={title?:string;excerpt?:string;body?:string;wiki?:WikiEditorial|null};
const searchKey=(value:string)=>value.normalize('NFKC').toLocaleLowerCase('ru').replaceAll('ё','е').trim();
const wikiBlockSearch=(raw:unknown):string[]=>Array.isArray(raw)?raw.flatMap(block=>{if(!block||typeof block!=='object')return [];if(block.kind==='image')return typeof block.caption==='string'?[block.caption]:[];if(block.kind==='list')return Array.isArray(block.items)?block.items.filter((item:unknown):item is string=>typeof item==='string'):[];return typeof block.text==='string'?[block.text]:[]}):[];
export function wikiEditorialRows<T extends EditorialRow>(items:readonly T[],scope:WikiEditorialScope,query:string):T[]{
 const key=searchKey(query);
 return items.filter(row=>(scope==='all'||Boolean(row.wiki)===(scope==='wiki'))&&
  (!key||[row.title,row.excerpt,row.body,row.wiki?.author].some(value=>searchKey(String(value??'')).includes(key))));
}
export function wikiRelatedArticles(items:readonly WikiArticle[],article:WikiArticle):WikiArticle[]{
 return items.filter(row=>row.id!==article.id&&row.wiki.topic===article.wiki.topic).slice(0,3);
}
import {wikiPath} from './wiki-route-model.ts';
export {wikiPath};
export function wikiCatalogParams(topic:string,query:string,page:number){const p=new URLSearchParams();if(Object.hasOwn(wikiTopics,topic))p.set('topic',topic);if(query.trim())p.set('q',query.trim().slice(0,100));if(Number.isSafeInteger(page)&&page>0&&page<=10000)p.set('wikiPage',String(page));return p;}
export function wikiCatalogPath(topic='',query='',page=0){const p=wikiCatalogParams(topic,query,page);return wikiPath+(p.size?'?'+p:'');}
export function wikiCatalogReturnPath(path:string){const p=new URLSearchParams(path.split('?')[1]??''),raw=p.get('wikiPage')??'0';return wikiCatalogPath(p.get('topic')??'',p.get('q')??'',/^\d{1,5}$/.test(raw)?Number(raw):0);}
export function wikiReaderPath(path:string,topic:string,query:string,page:number){const p=wikiCatalogParams(topic,query,page);return path+(p.size?'?'+p:'');}
export function wikiDate(value:string){
 const ms=Date.parse(value+'T00:00:00Z');
 return Number.isFinite(ms)?new Intl.DateTimeFormat('ru-RU',{year:'numeric',month:'long',day:'numeric',timeZone:'UTC'}).format(ms):value;
}
