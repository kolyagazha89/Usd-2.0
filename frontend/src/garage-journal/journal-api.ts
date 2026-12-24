import {useEffect,useState} from 'react';
import {apiGet} from '../api';
import type {RichArticleBlock} from './rich-article-types';

export type ArticleBlock={kind:'paragraph'|'heading'|'quote';text:string}|{kind:'list';items:string[]}|{kind:'link';text:string;href:string}|{kind:'image';assetId:string;alt:string;caption:string;cover?:true};
export type ArticlePhoto=Extract<ArticleBlock,{kind:'image'}>;
export type PublicEntry={id:string;title:string;body:string;blocks?:RichArticleBlock[]|null;articleFormat?:2;publishedAt:string|null};
export type FeedEntry={id:string;title:string;publishedAt:string;description:string;cover?:ArticlePhoto;car:{id:string;brand:string;model:string}};
export type JournalEntry=PublicEntry&{status:'DRAFT'|'PENDING'|'PUBLISHED';version:number;reviewReason:string|null;updatedAt:string};
export type ModeratorEntry=JournalEntry&{submittedAt:string|null;car:{id:string;brand:string;model:string}};
export type JournalPage<T>={enabled:boolean;items:T[];hasMore:boolean;canSubmit?:boolean;canPrepareDraft?:boolean;canPublishPhotos?:boolean;unifiedEditor?:boolean};
/** Same authenticated SPA navigation only: authoring may start while offline. All writes recheck on the server. */
export type JournalWriterSeed={capabilities:Pick<JournalPage<JournalEntry>,'enabled'|'canPrepareDraft'|'canSubmit'|'canPublishPhotos'|'unifiedEditor'>;restore:boolean};
export const garageFollowingLink='/news?feed=garage&view=following';
export const garageFeedPage=(value:string|null)=>/^(0|[1-9]\d?)$/.test(value??'')?Number(value):0;
export const garageFeedLink=(following:boolean,page=0)=>(following?garageFollowingLink:'/news?feed=garage')+(page?'&page='+page:'');
export const journalFromFeed=(carId:string,entryId:string,following:boolean,page:number)=>
 journalLink(carId,entryId)+'&source='+(following?'following':'garage')+(page?'&feedPage='+page:'');

export const journalCarPath=(id:string)=>'/garage-journal/cars/'+encodeURIComponent(id);
export const journalLink=(carId:string,entryId:string)=>'/cars/'+encodeURIComponent(carId)+'?journal='+encodeURIComponent(entryId);
export const journalMessage=(error:unknown,fallback:string)=>error instanceof Error?error.message:fallback;
export const journalDate=(value?:string|null)=>value?new Date(value).toLocaleDateString('ru-RU',{year:'numeric',month:'long',day:'numeric'}):'';
export const journalStatus={DRAFT:'Черновик',PENDING:'Черновик',PUBLISHED:'Опубликована'} as const;

export function useJournalPage<T,Response extends JournalPage<T>=JournalPage<T>>(path:string,{keepOnFailure=false,initialData,paused=false}:{keepOnFailure?:boolean;initialData?:Response;paused?:boolean}={}){
 if((window as Window&{__USD_VENUE_MODE__?:unknown}).__USD_VENUE_MODE__===true)path='';

 const [state,setState]=useState<{path:string;data:Response|null;error:unknown}>(()=>({path:initialData?path:'',data:initialData??null,error:null}));
 const [serial,refresh]=useState(0);
 useEffect(()=>{
  if(!path||paused||serial===0&&initialData)return;
  let live=true;
  apiGet<Response>(path).then(data=>{if(live)setState({path,data,error:null})}).catch(error=>{
   const status=(error as {status?:number}|null)?.status;
   const transient=typeof status!=='number'||status>=500;
   if(live)setState(previous=>({path,data:keepOnFailure&&transient&&previous.path===path?previous.data:null,error}));
  });
  return()=>{live=false};
 },[path,serial,keepOnFailure,Boolean(initialData),paused]);
 return {data:state.path===path?state.data:null,error:state.path===path?state.error:null,refresh:()=>refresh(n=>n+1)};
}
