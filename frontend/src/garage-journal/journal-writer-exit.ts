import {useLayoutEffect} from 'react';

const message='Браузер не смог сохранить копию. Если выйти сейчас, несохранённый текст пропадёт. Выйти без сохранения?';
type Guard={url:string;state:unknown;position?:number;allowOnce:boolean;message:string};
let guard:Guard|undefined;
function historyIndex(){
 return (window as Window&{navigation?:{currentEntry?:{index:number}}}).navigation?.currentEntry?.index??window.history.state?.usdRoutePosition;
}
export function useJournalWriterExit(unprotected:boolean,exitMessage=message){
 useLayoutEffect(()=>{
  if(!unprotected)return;
  const current={url:window.location.href,state:window.history.state,position:historyIndex(),allowOnce:false,message:exitMessage};
  guard=current;
  const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue=''};
  window.addEventListener('beforeunload',warn);
  return()=>{window.removeEventListener('beforeunload',warn);if(guard===current)guard=undefined};
 },[unprotected,exitMessage]);
}
// An intentional exit can hand the same confirmation to the ensuing popstate.
export function journalWriterHasUnprotectedText(){return guard?.url===window.location.href}
export function allowJournalWriterExit(){
 if(!guard)return true;
 if(!window.confirm(guard.message))return false;
 const current=guard;current.allowOnce=true;
 window.setTimeout(()=>{if(guard===current)current.allowOnce=false},1000);
 return true;
}
export function allowJournalWriterHistoryChange(){
 const current=guard;
 if(!current)return true;
 if(window.location.href===current.url)return false;
 if(current.allowOnce){current.allowOnce=false;return true}
 if(window.confirm(current.message))return true;
 const destination=historyIndex();
 if(Number.isInteger(destination)&&current.position!==undefined&&destination!==current.position)
  window.history.go(current.position-destination);
 else window.history.pushState(current.state,'',current.url);
 return false;
}
