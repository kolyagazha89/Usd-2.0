import {useEffect,useState} from 'react';
import {apiGet} from '../api';

export type ArticleBlock={kind:'paragraph'|'heading'|'quote';text:string}|{kind:'list';items:string[]}|{kind:'link';text:string;href:string}|{kind:'image';assetId:string;alt:string;caption:string};
export type ArticlePhoto=Extract<ArticleBlock,{kind:'image'}>;
export type PublicEntry={id:string;title:string;body:string;blocks?:ArticleBlock[]|null;publishedAt:string|null};
export type FeedEntry={id:string;title:string;publishedAt:string;description:string;cover?:ArticlePhoto;car:{id:string;brand:string;model:string}};
export type JournalEntry=PublicEntry&{status:'DRAFT'|'PENDING'|'PUBLISHED';version:number;reviewReason:string|null;updatedAt:string};
export type ModeratorEntry=JournalEntry&{submittedAt:string|null;car:{id:string;brand:string;model:string}};
export type JournalPage<T>={enabled:boolean;items:T[];hasMore:boolean;canSubmit?:boolean};
export const garageFollowingLink='/news?feed=garage&view=following';
export const journalCarPath=(id:string)=>'/garage-journal/cars/'+encodeURIComponent(id);
export const journalLink=(carId:string,entryId:string)=>'/cars/'+encodeURIComponent(carId)+'?journal='+encodeURIComponent(entryId);
export const journalMessage=(error:unknown,fallback:string)=>error instanceof Error?error.message:fallback;
export const journalDate=(value?:string|null)=>value?new Date(value).toLocaleDateString('ru-RU',{year:'numeric',month:'long',day:'numeric'}):'';
export const journalStatus={DRAFT:'Черновик',PENDING:'Черновик',PUBLISHED:'Опубликована'} as const;

export function useJournalPage<T,Response extends JournalPage<T>=JournalPage<T>>(path:string){
 if((window as Window&{__USD_VENUE_MODE__?:unknown}).__USD_VENUE_MODE__===true)path='';

 const [state,setState]=useState<{path:string;data:Response|null;error:unknown}>({path:'',data:null,error:null});
 const [serial,refresh]=useState(0);
 useEffect(()=>{
  if(!path)return;
  let live=true;
  apiGet<Response>(path).then(data=>{if(live)setState({path,data,error:null})}).catch(error=>{if(live)setState({path,data:null,error})});
  return()=>{live=false};
 },[path,serial]);
 return {data:state.path===path?state.data:null,error:state.path===path?state.error:null,refresh:()=>refresh(n=>n+1)};
}
