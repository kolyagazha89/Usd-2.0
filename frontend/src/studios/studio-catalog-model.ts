import {studioContact,studioWorkRoute,studioWorkKey} from './studio-model.ts';
import type {PublicPartner} from '../public/partner-model.ts';
import {studioPlacement} from '../public/partner-model.ts';
const object=(x:unknown):x is Record<string,unknown>=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const text=(x:unknown,max:number):x is string=>typeof x==='string'&&x.length<=max&&!/[\u0000-\u001f\u007f]/.test(x);
const integer=(x:unknown,min:number,max=Number.MAX_SAFE_INTEGER):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min&&x<=max;
export const studioCataloguePage=(value:string|null)=>value&&/^(0|[1-9]\d*)$/.test(value)&&Number.isSafeInteger((Number(value)+1)*100)?Number(value):0;
export type StudioCatalogMode='pending'|'legacy'|'v1'|'unknown'|'invalid';
export function studioCatalogMode(response:unknown,pending=false):StudioCatalogMode{
 if(pending&&!response)return 'pending';
 if(!object(response)||!object(response.settings))return 'unknown';
 const settings=response.settings;
 if(settings.studioCatalog!==undefined){
  return object(settings.studioCatalog)&&settings.studioCatalog.protocol===1&&object(settings.features)&&typeof settings.features.usdPro==='boolean'&&Array.isArray(settings.partners)?'v1':'invalid';
 }
 return object(settings.features)&&typeof settings.features.usdPro==='boolean'&&Array.isArray(settings.partners)?'legacy':'unknown';
}
export type StudioCatalogRoute={kind:'list';city:string;q:string;page:number}|{kind:'detail';id:string}|{kind:'work';id:string;workId:string};
export function studioCatalogRoute(path:string):StudioCatalogRoute|null{
 const project=studioWorkRoute(path);if(project)return {kind:'work',id:project.studioId,workId:project.workId};
 const params=new URLSearchParams(path.split('?')[1]??''),id=params.get('studio');
 if(params.has('work'))return null; // Invalid legacy-work queries may not become a studio/list request.
 if(id)return text(id,160)&&id.trim()&&id!=='.'&&id!=='..'?{kind:'detail',id}:null;
 const city=params.get('city')??'',q=params.get('q')??'';
 if(!text(city,80)||!text(q,100))return null;
 return {kind:'list',city:city.trim(),q:q.trim(),page:studioCataloguePage(params.get('page'))};
}
export function studioCatalogRequest(route:StudioCatalogRoute){
 if(route.kind==='list')return '/studios/public?'+new URLSearchParams({page:String(route.page),city:route.city,q:route.q});
 return '/studios/public/'+encodeURIComponent(route.id)+(route.kind==='work'?'/works/'+encodeURIComponent(route.workId):'');
}
export function studioCatalogCitiesRequest(page:number,q:string){return '/studios/public/cities?'+new URLSearchParams({page:String(page),q:q.trim()});}
export type StudioPageMeta={page:number;pageSize:number;total:number;previousPage:number|null;nextPage:number|null};
export type StudioCatalogPage=StudioPageMeta&{cities:string[];citiesTotal:number;nextCityPage:number|null};
export type StudioPublication={partners:PublicPartner[];enabled:boolean;catalogue?:StudioCatalogPage;portfolio?:{protocol:1;pageSize:24};compact?:true};
function pageMeta(raw:Record<string,unknown>,page:number,size:number,count:number):StudioPageMeta|null{
 if(raw.page!==page||raw.pageSize!==size||!integer(raw.total,0)||count!==Math.min(size,Math.max(0,raw.total-page*size)))return null;
 const last=Math.max(0,Math.ceil(raw.total/size)-1),previousPage=page>0?Math.min(page-1,last):null,nextPage=page<last?page+1:null;
 return raw.previousPage===previousPage&&raw.nextPage===nextPage?{page,pageSize:size,total:raw.total,previousPage,nextPage}:null;
}
function cityList(x:unknown,length:number):x is string[]{
 return Array.isArray(x)&&x.length===length&&x.every(y=>text(y,80)&&y.trim())&&new Set(x).size===x.length; // The server owns locale-specific grouping; do not fold distinct native-language labels here.
}
function studioItem(raw:unknown,kind:'list'|'detail'|'work',id?:string,workId?:string):PublicPartner|null{
 if(!object(raw)||!text(raw.id,160)||!raw.id.trim()||raw.id==='.'||raw.id==='..'||id!==undefined&&raw.id!==id||raw.tier!=='STUDIO'||raw.isActive!==undefined&&raw.isActive!==true||raw.hiddenByOwner!==undefined&&raw.hiddenByOwner!==false||raw.ownerHidden!==undefined&&raw.ownerHidden!==false||raw.isPublished!==true||studioPlacement(raw)==='PARTNERS')return null;
 const profile=raw.studioProfile;
 if(!object(profile)||!text(profile.city,80)||!profile.city.trim()||!text(profile.verifiedOn,10)||!/^\d{4}-\d{2}-\d{2}$/.test(profile.verifiedOn)||!Array.isArray(profile.services)||!profile.services.every(s=>text(s,64)&&s.trim())||!text(profile.contactUrl,2048)||!studioContact(profile.contactUrl))return null;
 if(profile.logoPhotoId!==undefined&&!text(profile.logoPhotoId,128))return null;
 const works=profile.works;
 if(works!==undefined&&(!Array.isArray(works)||works.some(w=>!object(w)||!text(w.title,200)||w.id!==undefined&&!text(w.id,128)||w.photos!==undefined&&(!Array.isArray(w.photos)||w.photos.some(p=>!object(p)||!text(p.id,128))))))return null;
 if(kind==='list'&&Array.isArray(works)&&(works.length>1||works.some(w=>w.articleBlocks!==undefined||w.description!==undefined||!Array.isArray(w.photos)||w.photos.length!==1)))return null;
 // The old publisher allowed optional descriptive fields to be absent/null. Never let a malformed
 // legacy CMS value break an otherwise valid approved card or leak non-text content into the UI.
 const item={...raw,name:typeof raw.name==='string'?raw.name:undefined,description:typeof raw.description==='string'?raw.description:undefined} as unknown as PublicPartner;
 if(kind==='work'&&(item.studioProfile?.works?.length!==1||studioWorkKey(item.studioProfile.works[0],0)!==workId))return null;
 return item;
}
/** An explicitly versioned, bounded, feature-gated publication. No legacy fallback on errors. */
export function parseStudioCatalog(raw:unknown,route:StudioCatalogRoute):StudioPublication|null{
 if(!object(raw)||raw.protocol!==1||typeof raw.enabled!=='boolean')return null;
 if(route.kind!=='list'){
  if(raw.item===null)return {compact:true,enabled:raw.enabled,partners:[]};
  const item=raw.enabled?studioItem(raw.item,route.kind,route.id,route.kind==='work'?route.workId:undefined):null;
  if(raw.portfolio!==undefined&&(!object(raw.portfolio)||raw.portfolio.protocol!==1||raw.portfolio.pageSize!==24))return null;
  if(route.kind==='detail'&&raw.portfolio!==undefined&&item?.studioProfile?.works!==undefined)return null;
  return item?{compact:true,enabled:true,partners:[item],...(route.kind==='detail'&&raw.portfolio!==undefined?{portfolio:{protocol:1 as const,pageSize:24 as const}}:{})}:null;
 }
 if(!Array.isArray(raw.items))return null;
 const meta=pageMeta(raw,route.page,24,raw.items.length);
 if(!meta||!integer(raw.citiesTotal,0)||meta.total>0&&raw.citiesTotal===0||!cityList(raw.cities,Math.min(100,raw.citiesTotal))||raw.nextCityPage!==(raw.citiesTotal>100?1:null))return null;
 if(!raw.enabled&&(meta.total!==0||raw.citiesTotal!==0))return null;
 const rows=raw.items.map(row=>studioItem(row,'list'));
 if(rows.some(row=>!row)||new Set(rows.map(row=>row!.id)).size!==rows.length)return null;
 return {compact:true,enabled:raw.enabled,partners:rows as PublicPartner[],catalogue:{...meta,cities:raw.cities,citiesTotal:raw.citiesTotal,nextCityPage:raw.nextCityPage as number|null}};
}
export type StudioCityPage=StudioPageMeta&{enabled:boolean;items:string[]};
export function parseStudioCities(raw:unknown,page:number):StudioCityPage|null{
 if(!object(raw)||raw.protocol!==1||typeof raw.enabled!=='boolean'||!Array.isArray(raw.items))return null;
 const meta=pageMeta(raw,page,100,raw.items.length);
 return meta&&cityList(raw.items,raw.items.length)&&(raw.enabled||meta.total===0)?{...meta,enabled:raw.enabled,items:raw.items}:null;
}
