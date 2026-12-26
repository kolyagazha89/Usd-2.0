import {studioPath,studioWorkPath} from './studio-model.ts';

const object=(value:unknown):value is Record<string,unknown>=>Boolean(value)&&typeof value==='object'&&!Array.isArray(value);
const text=(value:unknown,max:number):value is string=>typeof value==='string'&&value.length<=max&&!/[\x00-\x1f\x7f]/.test(value);
const required=(value:unknown,max:number):value is string=>text(value,max)&&Boolean(value.trim());
const excerptText=(value:unknown):value is string=>typeof value==='string'&&value.length<=240&&!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value);
export const canFollowStudio=(id:string)=>required(id,160)&&id!=='.'&&id!=='..';
const count=(value:unknown):value is number=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=0;
export type StudioFeedFilters={city:string;service:string;q:string;following:boolean};
export const studioFeedFilters=(params:URLSearchParams):StudioFeedFilters=>({city:(params.get('city')??'').trim(),service:(params.get('service')??'').trim(),q:(params.get('q')??'').trim(),following:params.get('scope')==='following'});
export function studioFeedPath(filters:Partial<StudioFeedFilters>={}){
 const p=new URLSearchParams({feed:'works'});
 if(filters.city?.trim())p.set('city',filters.city.trim());
 if(filters.service?.trim())p.set('service',filters.service.trim());
 if(filters.q?.trim())p.set('q',filters.q.trim());
 if(filters.following)p.set('scope','following');
 return studioPath+'&'+p;
}
export function studioFeedRequest(filters:StudioFeedFilters,account:boolean,cursor?:string){
 const p=new URLSearchParams({city:filters.city,service:filters.service,q:filters.q});
 if(account&&filters.following)p.set('following','1');
 if(cursor)p.set('cursor',cursor);
 return '/studio-social/feed'+(account?'/me':'')+'?'+p;
}
export type StudioFeedWork={studioId:string;studioName:string;city:string;services:string[];workId:string|null;routeKey:string;title:string;coverPhotoId:string|null;excerpt:string;publishedAt:string|null;likes:number|null;commentCount:number|null;following?:boolean;liked?:boolean};
export type StudioFeedPage={protocol:1;enabled:boolean;items:StudioFeedWork[];nextCursor:string|null};
export const studioFeedKey=(item:StudioFeedWork)=>JSON.stringify([item.studioId,item.routeKey]);
// An exact historical catalogue ID may be valid even when it cannot enter
// the narrower public work URL grammar. Link to the real studio profile;
// never construct a second work route or a discussion path from that ID.
export const studioFeedWorkPath=(item:StudioFeedWork)=>studioWorkPath(item.studioId,item.routeKey);
function isWork(row:unknown,authenticated:boolean):row is StudioFeedWork{
 if(!object(row)||typeof row.studioId!=='string'||!canFollowStudio(row.studioId)||!required(row.studioName,160)||!required(row.city,80)||!Array.isArray(row.services)||row.services.length>8||!row.services.every(service=>required(service,64))||
  !required(row.routeKey,128)||!/^[a-z0-9_-]{1,128}$/i.test(row.routeKey)||!(row.workId===null||required(row.workId,128))||!required(row.title,200)||!(row.coverPhotoId===null||required(row.coverPhotoId,128))||!excerptText(row.excerpt)||
  !(row.publishedAt===null||text(row.publishedAt,40)&&Number.isFinite(Date.parse(row.publishedAt)))||!(row.likes===null||count(row.likes))||!(row.commentCount===null||count(row.commentCount)))return false;
 return authenticated?(typeof row.following==='boolean'&&(row.liked===undefined||typeof row.liked==='boolean')):row.following===undefined&&row.liked===undefined;
}
export function parseStudioFeed(raw:unknown,authenticated:boolean):StudioFeedPage|null{
 if(!object(raw)||raw.protocol!==1||typeof raw.enabled!=='boolean'||!Array.isArray(raw.items)||raw.items.length>24||!(raw.nextCursor===null||required(raw.nextCursor,4096)))return null;
 if(!raw.enabled&&(raw.items.length!==0||raw.nextCursor!==null))return null;
 if(!raw.items.every(row=>isWork(row,authenticated))||new Set(raw.items.map(studioFeedKey)).size!==raw.items.length)return null;
 return raw as StudioFeedPage;
}
export function parseStudioSocialStatus(raw:unknown):boolean|undefined{
 return object(raw)&&raw.protocol===1&&typeof raw.enabled==='boolean'?raw.enabled:undefined;
}
export type StudioFollow={following:boolean;followers:number};
export function parseStudioFollow(raw:unknown):StudioFollow|null{
 return object(raw)&&typeof raw.following==='boolean'&&count(raw.followers)?{following:raw.following,followers:raw.followers}:null;
}
export const studioFollowPath=(id:string)=>'/studio-social/studios/'+encodeURIComponent(id)+'/follow';
export type StudioRegistryItem={id:string;name:string;city:string;description:string;isPublished:boolean;isActive:boolean;ownerHidden:boolean;revision:string};
export function parseStudioRegistryItem(raw:unknown):StudioRegistryItem|null{
 if(!object(raw)||!required(raw.id,160)||!required(raw.name,160)||!required(raw.city,80)||typeof raw.description!=='string'||raw.description.length>3000||typeof raw.isPublished!=='boolean'||typeof raw.isActive!=='boolean'||typeof raw.ownerHidden!=='boolean'||!required(raw.revision,256))return null;
 return raw as StudioRegistryItem;
}
export type StudioRegistryPage={enabled:boolean;items:StudioRegistryItem[];page:number;hasMore:boolean};
export function parseStudioRegistryPage(raw:unknown,page:number):StudioRegistryPage|null{
 if(!object(raw)||typeof raw.enabled!=='boolean'||raw.page!==page||typeof raw.hasMore!=='boolean'||!Array.isArray(raw.items)||raw.items.length>100||!raw.items.every(row=>parseStudioRegistryItem(row)))return null;
 if(!raw.enabled&&(raw.items.length!==0||raw.hasMore))return null;
 if(new Set(raw.items.map(row=>(row as StudioRegistryItem).id)).size!==raw.items.length)return null;
 return raw as StudioRegistryPage;
}
export const studioRegistryPath='/studio-applications/admin/registry';
