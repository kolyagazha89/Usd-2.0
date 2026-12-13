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
export const wikiPath='/news?feed=wiki';
export function wikiDate(value:string){
 const ms=Date.parse(value+'T00:00:00Z');
 return Number.isFinite(ms)?new Intl.DateTimeFormat('ru-RU',{year:'numeric',month:'long',day:'numeric',timeZone:'UTC'}).format(ms):value;
}
