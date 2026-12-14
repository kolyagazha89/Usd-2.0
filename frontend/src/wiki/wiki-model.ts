export const wikiTopics={BASICS:'Основы',COMPONENTS:'Компоненты',INSTALLATION:'Установка',MEASUREMENTS:'Измерения'} as const;
export type WikiTopic=keyof typeof wikiTopics;
export type WikiSource={label:string;href:string};
export type WikiEditorial={topic:WikiTopic;author:string;reviewedOn:string;sources:WikiSource[]};
export type WikiArticle={id:string;title:string;excerpt?:string;body?:string;wiki:WikiEditorial};
export const newWikiEditorial=():WikiEditorial=>({topic:'BASICS',author:'',reviewedOn:'',sources:[{label:'',href:''}]});
export function wikiFilter(items:readonly WikiArticle[],topic:string,query:string){
 const key=query.trim().toLocaleLowerCase('ru').replaceAll('ё','е');
 return items.filter(row=>row.wiki&&(!topic||row.wiki.topic===topic)&&
  (!key||[row.title,row.excerpt,row.wiki.author].some(text=>text?.toLocaleLowerCase('ru').replaceAll('ё','е').includes(key))));
}
export type WikiEditorialScope='all'|'news'|'wiki';
type EditorialRow={title?:string;excerpt?:string;body?:string;wiki?:WikiEditorial|null};
const searchKey=(value:string)=>value.toLocaleLowerCase('ru').replaceAll('ё','е').trim();
export function wikiEditorialRows<T extends EditorialRow>(items:readonly T[],scope:WikiEditorialScope,query:string):T[]{
 const key=searchKey(query);
 return items.filter(row=>(scope==='all'||Boolean(row.wiki)===(scope==='wiki'))&&
  (!key||[row.title,row.excerpt,row.body,row.wiki?.author].some(value=>searchKey(String(value??'')).includes(key))));
}
export function wikiRelatedArticles(items:readonly WikiArticle[],article:WikiArticle):WikiArticle[]{
 return items.filter(row=>row.id!==article.id&&row.wiki.topic===article.wiki.topic).slice(0,3);
}
export const wikiPath='/news?feed=wiki';
export function wikiDate(value:string){
 const ms=Date.parse(value+'T00:00:00Z');
 return Number.isFinite(ms)?new Intl.DateTimeFormat('ru-RU',{year:'numeric',month:'long',day:'numeric',timeZone:'UTC'}).format(ms):value;
}
