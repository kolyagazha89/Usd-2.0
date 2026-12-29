import {useEffect,useRef,useState} from 'react';
import {apiReadWiki} from '../api';
const noNews:unknown[]=[];
export const wikiPublicationClosed='usd:wiki-publication-closed';

/** No retained publication result survives an entry/foreground check. The
 * original site settings can seed only the initial non-Wiki menu; all Wiki
 * routes use a fresh CMS flag and the authoritative community catalogue. */
export function useWikiPublicationAuthority(scope:string,accountId?:string,initialEnabled=false){
 const [revision,retry]=useState(0),[activated,activate]=useState(scope!=='outside'||initialEnabled);
 const active=activated||scope!=='outside'||revision>0||initialEnabled;
 if(active&&!activated)activate(true);
 const routeKey=JSON.stringify([scope,accountId??null,revision]),[identity,setIdentity]=useState({key:routeKey,epoch:0});
 if(identity.key!==routeKey)setIdentity({key:routeKey,epoch:identity.epoch+1});
 const key=JSON.stringify([routeKey,identity.epoch]);
 const closedKey=useRef('');
 const [snapshot,setSnapshot]=useState<{key:string;status:'ready'|'off'|'failed';news?:unknown[]}>();
 useEffect(()=>{
  if(!active)return;
  let alive=true;
  void (async()=>{
   try{
    const response=await apiReadWiki<any>('/site-settings/public?view=compact');
    const settings=response?.settings??response;
    if(!alive||closedKey.current===key)return;
    if(settings?.features?.wiki===false){setSnapshot({key,status:'off'});return;}
    if(settings?.features?.wiki!==true)throw new Error('Unconfirmed Wiki settings');
    const publication=await apiReadWiki<{enabled?:boolean}>('/wiki/public?topic=&q=&page=0');
    if(!alive||closedKey.current===key)return;
    if(publication?.enabled===false){setSnapshot({key,status:'off'});return;}
    if(publication?.enabled!==true)throw new Error('Unconfirmed Wiki publication');
    setSnapshot({key,status:'ready',news:Array.isArray(settings.news)?settings.news:[]});
   }catch{if(alive&&closedKey.current!==key)setSnapshot({key,status:'failed'})}
  })();
  return()=>{alive=false};
 },[key,active]);
 useEffect(()=>{
  const refresh=()=>retry(n=>n+1),foreground=()=>{if(document.visibilityState==='visible')refresh()},restored=(event:PageTransitionEvent)=>{if(event.persisted)refresh()};
  const closed=()=>{if(active){closedKey.current=key;setSnapshot({key,status:'off'})}else refresh()};
  window.addEventListener('focus',foreground);window.addEventListener('pageshow',restored);document.addEventListener('visibilitychange',foreground);window.addEventListener(wikiPublicationClosed,closed);
  return()=>{window.removeEventListener('focus',foreground);window.removeEventListener('pageshow',restored);document.removeEventListener('visibilitychange',foreground);window.removeEventListener(wikiPublicationClosed,closed)};
 },[key,active]);
 const current=identity.key===routeKey&&snapshot?.key===key?snapshot:undefined;
 return {status:!active?'idle':current?.status??'pending',news:current?.news??noNews,retry:()=>retry(n=>n+1)} as const;
}
