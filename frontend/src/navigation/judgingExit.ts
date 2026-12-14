import {useEffect,useLayoutEffect,useRef} from 'react';

// Only the mounted editor owns this guard. No scores, identities or drafts leave it.
type Origin={url:string;position:number|undefined;state:unknown};
let protectedEntry:Origin|undefined;

function navigationIndex():number|undefined{
 const nav=(window as Window&{navigation?:{currentEntry?:{index:number}}}).navigation;
 return nav?.currentEntry?.index;
}

function position():number|undefined{
 return navigationIndex()??window.history.state?.usdRoutePosition;
}

// Older WebKit needs a relative index for Back/Forward. Store only a number
// alongside the existing scroll offset, never the contents of the editor.
export function routeState(){
 if(navigationIndex()!==undefined)return {usdScrollY:0};
 const {history}=window;
 const current=history.state?.usdRoutePosition??0;
 if(history.state?.usdRoutePosition==null)history.replaceState({...history.state,usdRoutePosition:current},'');
 return {usdScrollY:0,usdRoutePosition:current+1};
}

export function useJudgingExit(pending:boolean,checking:boolean){
 const retry=useRef<HTMLButtonElement>(null);
 useLayoutEffect(()=>{
  if(!pending)return;
  const entry={url:window.location.href,position:position(),state:window.history.state};
  protectedEntry=entry;
  const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue=''};
  window.addEventListener('beforeunload',warn);
  return ()=>{
   window.removeEventListener('beforeunload',warn);
   if(protectedEntry===entry)protectedEntry=undefined;
  };
 },[pending]);
 useEffect(()=>{
  if(!pending||checking)return;
  retry.current?.focus({preventScroll:true});
  retry.current?.scrollIntoView?.({block:'center',behavior:'instant'});
 },[pending,checking]);
 return retry;
}

export function allowJudgingExit(){
 return !protectedEntry||window.confirm('Замеры ещё не сверены с протоколом. Если выйти, введённые значения исчезнут из формы. Выйти без сверки?');
}

// The router has not committed the pop yet. On cancellation restore the original
// history entry, not a second editor. Ignore the resulting compensating pop.
export function allowJudgingHistoryChange(){
 const origin=protectedEntry;
 if(!origin)return true;
 if(window.location.href===origin.url)return false;
 if(allowJudgingExit())return true;
 const destination=position();
 if(origin.position!==undefined&&destination!==undefined&&destination!==origin.position){
  window.history.go(origin.position-destination);
 }else{
  // Older browsers may have neither Navigation API nor a numbered SPA entry.
  window.history.pushState(origin.state,'',origin.url);
 }
 return false;
}
