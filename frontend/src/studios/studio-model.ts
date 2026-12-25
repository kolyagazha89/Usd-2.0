import type {ArticleBlock} from '../garage-journal/journal-api.ts';
export type StudioPhoto={id:string;caption?:string};
export type StudioWork={id?:string;title:string;description?:string;articleFormat?:2;articleBlocks?:ArticleBlock[];url?:string;photos?:StudioPhoto[]};
export type StudioProfile={logoPhotoId?:string;city:string;verifiedOn:string;services:string[];contactUrl:string;portfolioUrl?:string|null;works?:StudioWork[]};
export function studioWorkIncludesProjectLink(work:Pick<StudioWork,'articleBlocks'>,url:string){
 return Boolean(url&&work.articleBlocks?.some(block=>block.kind==='link'&&studioContact(block.href)===url));
}
export const studioPath='/usd-pro?view=studios';
export const studioCabinetPath=studioPath+'&cabinet=1';
export const studioWorkKey=(work:StudioWork,index:number)=>work.id??'project-'+(index+1);
export const studioWorkPath=(studioId:string,workId:string)=>'/usd-pro/'+encodeURIComponent(studioId)+'/works/'+encodeURIComponent(workId);
export function studioWorkRoute(path:string){
 const match=/^\/usd-pro\/([a-z0-9_-]{1,128})\/works\/([a-z0-9_-]{1,128})$/i.exec(path.split('?')[0]);
 return match?{studioId:match[1],workId:match[2]}:null;
}
export const studioCardPath=(id:string)=>studioPath+'&studio='+encodeURIComponent(id);
export function studioBrowsePath(city:string,search:string,page=0){
 const params=new URLSearchParams({view:'studios'});
 if(city.trim())params.set('city',city.trim());
 if(search.trim())params.set('q',search.trim());
 if(Number.isSafeInteger(page)&&page>0)params.set('page',String(page));
 return '/usd-pro?'+params.toString();
}
export function studioContact(value?:string|null){
 if(!value)return '';
 try{const parsed=new URL(value);return parsed.protocol==='https:'&&!parsed.username&&!parsed.password?parsed.href:''}
 catch{return ''}
}

export function freshStudioProfile():StudioProfile{return {city:'',verifiedOn:'',services:[],contactUrl:'',portfolioUrl:''}}
const studioSearchKey=(value:string)=>value.trim().toLocaleLowerCase('ru').replaceAll('ё','е');
export function studioFilter<T extends {name?:string;studioProfile?:StudioProfile}>(rows:readonly T[],city:string,search:string){
 const key=studioSearchKey(search);
 return rows.filter(row=>row.studioProfile&&(!city||row.studioProfile.city===city)&&
  (!key||[row.name,...row.studioProfile.services].some(value=>value&&studioSearchKey(value).includes(key))));
}
export function studioServicePreview(services:readonly string[],search:string){
 const key=studioSearchKey(search);
 const marked=services.map(service=>({service,matched:Boolean(key&&studioSearchKey(service).includes(key))}));
 const matches=marked.filter(item=>item.matched);
 const shown=[...matches,...marked.filter(item=>!item.matched).slice(0,Math.max(0,3-matches.length))];
 return {shown,more:services.length-shown.length};
}
