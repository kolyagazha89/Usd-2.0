import {studioContact,type StudioWork} from './studio-model.ts';
import type {StudioPageMeta} from './studio-catalog-model.ts';
import {validateDocument} from '../garage-journal/unified-editor-recovery.ts';

const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const text=(v:unknown,n:number):v is string=>typeof v==='string'&&v.length<=n&&!/[\x00-\x1f\x7f]/.test(v);
const nonempty=(v:unknown,n:number):v is string=>text(v,n)&&Boolean(v.trim());
export const workUuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
export const workRevision=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);
const date=(v:unknown):v is string|null=>v===null||text(v,40)&&Number.isFinite(Date.parse(v));
const safeRoute=(v:unknown):v is string=>nonempty(v,128)&&/^[a-z0-9_-]+$/i.test(v);
const shortText=(v:unknown,n:number):v is string=>typeof v==='string'&&v.length<=n&&!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(v);
export const publicPortfolioEndpoint=(id:string,page:number)=>'/studios/public/'+encodeURIComponent(id)+'/portfolio?page='+page;
export const ownerPortfolioEndpoint=(id:string)=>'/studio-applications/me/cabinet/'+encodeURIComponent(id)+'/portfolio';
export type WorkMembership='LISTED'|'ARCHIVED';
export type OwnerWorkSummary={id:string;routeKey:string;legacyAlias?:string|null;membership:WorkMembership;position:string;revision:string;title:string;coverPhotoId?:string|null;firstPublishedAt:string|null;unsupported?:true};
export type OwnerWorkDetail={protocol:2;revision:string;item:OwnerWorkSummary&{work:StudioWork}};
export type OwnerPortfolioPage={protocol:2;enabled:boolean;revision:string|null;items:OwnerWorkSummary[];nextCursor:string|null};
export function ownerPortfolioRequest(id:string,membership:WorkMembership,cursor?:string){return ownerPortfolioEndpoint(id)+'?'+new URLSearchParams({membership,...(cursor?{cursor}:{})});}
function parseSummary(v:unknown):v is OwnerWorkSummary{
 return record(v)&&workUuid(v.id)&&safeRoute(v.routeKey)&&(v.legacyAlias===null||v.legacyAlias===undefined||safeRoute(v.legacyAlias))&&(v.membership==='LISTED'||v.membership==='ARCHIVED')&&typeof v.position==='string'&&/^(0|[1-9]\d{0,18})$/.test(v.position)&&workRevision(v.revision)&&nonempty(v.title,200)&&(v.coverPhotoId===null||v.coverPhotoId===undefined||nonempty(v.coverPhotoId,128))&&date(v.firstPublishedAt)&&(v.unsupported===undefined||v.unsupported===true&&v.membership==='ARCHIVED'&&(v.coverPhotoId===null||v.coverPhotoId===undefined));
}
export function parseOwnerPortfolioPage(raw:unknown,membership:WorkMembership):OwnerPortfolioPage|null{
 if(!record(raw)||raw.protocol!==2||typeof raw.enabled!=='boolean'||!Array.isArray(raw.items)||raw.items.length>24||!(raw.nextCursor===null||nonempty(raw.nextCursor,4096)))return null;
 if(!raw.enabled)return raw.revision===null&&!raw.items.length&&raw.nextCursor===null?raw as OwnerPortfolioPage:null;
 if(!workRevision(raw.revision)||!raw.items.every(row=>parseSummary(row)&&row.membership===membership)||new Set(raw.items.map(row=>row.id)).size!==raw.items.length)return null;
 return raw as OwnerPortfolioPage;
}
function readableWork(v:unknown):v is StudioWork{
 if(!record(v)||!workUuid(v.id)||!nonempty(v.title,200)||v.description!==undefined&&!shortText(v.description,20000)||v.url!==undefined&&v.url!==null&&(!nonempty(v.url,2048)||!studioContact(v.url)))return false;
 const photos=v.photos===undefined?[]:v.photos;
 if(!Array.isArray(photos)||photos.length>6||!photos.every(photo=>record(photo)&&nonempty(photo.id,128)&&(photo.caption===undefined||shortText(photo.caption,1000)))||new Set(photos.map(photo=>photo.id)).size!==photos.length)return false;
 if(v.articleFormat!==undefined&&v.articleFormat!==2)return false;
 if(v.articleBlocks===undefined)return v.articleFormat===undefined;
 return Array.isArray(v.articleBlocks)&&v.articleBlocks.length>0&&v.articleBlocks.length<=40&&validateDocument({format:2,blocks:v.articleBlocks},v.articleFormat!==2)==='ok';
}
export function parseOwnerWork(raw:unknown,expected:string):OwnerWorkDetail|null{
 if(!record(raw)||raw.protocol!==2||!workRevision(raw.revision)||!record(raw.item))return null;
 const item:Record<string,unknown>=raw.item;const work=item.work;
 if(!parseSummary(item)||item.unsupported===true||!readableWork(work)||work.id!==item.id||work.title!==item.title)return null;
 if(raw.item.id!==expected&&raw.item.routeKey!==expected&&raw.item.legacyAlias!==expected)return null;
 return raw as OwnerWorkDetail;
}
export type PublicPortfolioItem=StudioWork&{workId:string|null;publishedAt:string|null;id:string};
export type PublicPortfolioPage=StudioPageMeta&{protocol:1;enabled:boolean;relational:boolean;items:PublicPortfolioItem[]};
function publicWork(v:unknown):v is PublicPortfolioItem{
 if(!record(v)||!safeRoute(v.id)||!(v.workId===null||workUuid(v.workId))||!nonempty(v.title,200)||!date(v.publishedAt)||v.description!==undefined&&!shortText(v.description,1000)||v.articleBlocks!==undefined||v.articleFormat!==undefined)return false;
 return v.photos===undefined||Array.isArray(v.photos)&&v.photos.length<=1&&v.photos.every(photo=>record(photo)&&nonempty(photo.id,128)&&(photo.caption===undefined||shortText(photo.caption,1000)));
}
export function parsePublicPortfolio(raw:unknown,page:number):PublicPortfolioPage|null{
 if(!record(raw)||raw.protocol!==1||typeof raw.enabled!=='boolean'||typeof raw.relational!=='boolean'||raw.page!==page||raw.pageSize!==24||!Number.isSafeInteger(raw.total)||Number(raw.total)<0||!Array.isArray(raw.items)||!raw.items.every(publicWork))return null;
 const total=Number(raw.total),last=Math.max(0,Math.ceil(total/24)-1);
 if(raw.items.length!==Math.min(24,Math.max(0,total-page*24))||raw.previousPage!==(page>0?Math.min(page-1,last):null)||raw.nextPage!==(page<last?page+1:null)||new Set(raw.items.map(item=>item.id)).size!==raw.items.length)return null;
 if(!raw.enabled||!raw.relational){if(total||raw.items.length)return null;}
 return raw as PublicPortfolioPage;
}
