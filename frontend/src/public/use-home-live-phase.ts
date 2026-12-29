import {useEffect,useState} from 'react';
import {eventPhase,LIVE_STAGE_WINDOW_MS} from './passport-model';
import {stageStartTimestamp} from './premium-model';

/** Keep the live window correct even on a homepage left open across Moscow midnight. */
export function useHomeLivePhase(stage:any,live:any,enabled:boolean){
 const [clock,setClock]=useState(0);
 const start=stage?.status==='PUBLISHED'&&stage.isDeleted!==true&&live?.enabled===true&&live.stageId===stage.id
  ?stageStartTimestamp(stage):null;
 const now=Date.now();
 const active=enabled&&start!==null&&eventPhase(stage,live,now)==='live';
 const boundary=enabled&&start!==null?(now<start?start:now<start+LIVE_STAGE_WINDOW_MS?start+LIVE_STAGE_WINDOW_MS:null):null;
 useEffect(()=>{
  if(!enabled)return;
  const refresh=()=>setClock(value=>value+1);
  // Long browser timeouts overflow at ~24.8 days. Recompute the boundary
  // after a bounded wait, and immediately whenever the tab becomes visible.
  const timer=boundary===null?undefined:window.setTimeout(refresh,Math.min(2147483647,Math.max(0,boundary-Date.now())));
  const onVisible=()=>{if(!document.hidden)refresh()};
  window.addEventListener('focus',onVisible);
  document.addEventListener('visibilitychange',onVisible);
  return()=>{window.clearTimeout(timer);window.removeEventListener('focus',onVisible);document.removeEventListener('visibilitychange',onVisible)};
 },[enabled,boundary,clock]);
 return active;
}
