import {useEffect,useRef,useState} from 'react';
import {apiPost} from '../api';
import {feeQuoteReady,feeSelection,readFeeQuote,type FeeQuoteState} from './entry-fee-view';
export function useEntryFeeQuote(active:boolean,viewer:string,stageId:string|undefined,carId:string,classIds:readonly string[]){
 const selection=active?feeSelection(stageId,carId,classIds):null;
 const [revision,setRevision]=useState(0);
 const identity=selection?JSON.stringify([viewer,selection,revision]):'';
 // A→B→A is a fresh selection, not permission to reuse A's old tariff.
 const generation=useRef({identity:'',sequence:0});
 if(generation.current.identity!==identity)generation.current={identity,sequence:generation.current.sequence+1};
 const key=identity?identity+':'+generation.current.sequence:'';
 const [snapshot,setSnapshot]=useState<{key:string;state:FeeQuoteState}>();
 const state:FeeQuoteState=key?(snapshot?.key===key?snapshot.state:{kind:'loading'}):{kind:'idle'};
 const latest=useRef({key,state});latest.current={key,state};
 useEffect(()=>{
  if(!selection)return;
  let current=true;
  const timer=window.setTimeout(()=>{
   apiPost<unknown>('/registrations/me/fee-quote',selection).then(value=>{if(current)setSnapshot({key,state:readFeeQuote(value,selection)})},()=>{if(current)setSnapshot({key,state:{kind:'error'}})});
  },200);
  return()=>{current=false;window.clearTimeout(timer)};
 },[key]);
 const retry=()=>{latest.current={key:'',state:{kind:'loading'}};setRevision(n=>n+1);};
 return {state,ready:feeQuoteReady(state),retry,isCurrent:()=>latest.current.key===key&&latest.current.state===state&&feeQuoteReady(state)};
}
