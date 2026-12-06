import {useEffect,useRef} from 'react';
import {useViewState} from './view-state';

const BATCH_SIZE=10;
export function useIncrementalRows<T>(viewKey:string,rows:readonly T[],filterKey:string,batchSize=BATCH_SIZE){
 const [stored,setStored]=useViewState(viewKey+':visibleCount',batchSize);
 const signature=viewKey+'\0'+filterKey,previous=useRef(signature);
 const limit=previous.current===signature?Math.max(batchSize,Number(stored)||batchSize):batchSize;
 useEffect(()=>{if(previous.current!==signature){previous.current=signature;setStored(batchSize)}},[signature,setStored,batchSize]);
 return {rows:rows.slice(0,limit),showMore:()=>setStored(count=>Math.min(rows.length,Math.max(batchSize,Number(count)||batchSize)+batchSize)),reset:()=>setStored(batchSize),ensureVisible:(index:number)=>setStored(count=>Math.max(Number(count)||batchSize,Math.ceil((index+1)/batchSize)*batchSize))};
}

export function AdminLoadMore({label,total,shown,onMore,busy=false}:{label:string;total:number;shown:number;onMore:()=>void;busy?:boolean}){
 if(shown>=total)return null;
 return <div className="admin-load-more">
  <button type="button" className="secondary-button" aria-label={'Загрузить ещё: '+label} disabled={busy} onClick={onMore}>{busy?'Загрузка…':'Загрузить ещё'}</button>
 </div>;
}
