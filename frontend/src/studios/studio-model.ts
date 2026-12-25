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
const canonicalStudioSegment=/^[a-z0-9_-]{1,128}$/i;
const canonicalPublicWork=/^(?:[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}|project-[1-8])$/;
/* Historic studio IDs can contain regional letters or exceed the original path cap.
 * Do not widen the public Nginx path or discussion/redirect ACL. A cold link to
 * /usd-pro already works; only this explicit read-only query form accepts those IDs. */
function legacyStudioKey(id:string){return id.length<=160&&/^[\p{L}\p{N}\p{M}_-]+$/u.test(id)&&!canonicalStudioSegment.test(id);}
function legacyStudioWorkPath(studioId:string,workId:string){return '/usd-pro?'+new URLSearchParams({view:'studios',studio:studioId,work:workId});}
export function studioWorkPath(studioId:string,workId:string){
 if(canonicalStudioSegment.test(studioId)&&canonicalStudioSegment.test(workId))return '/usd-pro/'+encodeURIComponent(studioId)+'/works/'+encodeURIComponent(workId);
 if(legacyStudioKey(studioId)&&canonicalPublicWork.test(workId))return legacyStudioWorkPath(studioId,workId);
 return ''; // An unsafe/ambiguous historical key must not generate a broken or redirected work link.
}
export type StudioWorkRoute={studioId:string;workId:string;legacyQuery?:true};
export function studioWorkRoute(path:string):StudioWorkRoute|null{
 const match=/^\/usd-pro\/([a-z0-9_-]{1,128})\/works\/([a-z0-9_-]{1,128})$/i.exec(path.split('?')[0]);
 if(match)return {studioId:match[1],workId:match[2]};
 const [base,query,...rest]=path.split('?');
 if(base!=='/usd-pro'||!query||rest.length||path.includes('#'))return null;
 const params=new URLSearchParams(query),studioId=params.get('studio'),workId=params.get('work');
 // URLSearchParams decodes once. Canonical string equality rejects duplicate/extra params,
 // alternate encodings, separator tricks and any doubly encoded token.
 if(params.size!==3||params.get('view')!=='studios'||!studioId||!workId||!legacyStudioKey(studioId)||!canonicalPublicWork.test(workId)||path!==legacyStudioWorkPath(studioId,workId))return null;
 return {studioId,workId,legacyQuery:true};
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
