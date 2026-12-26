import {useEffect,useRef,useState} from 'react';
import {apiGet} from '../api';
import {price} from './market-model';
import {MarketPostIssueIntent} from './MarketPostIssueIntent';
import {splitSettlementItems,coherentSplitSettlement,postIssueStorageKey,type SplitSettlementItem} from './market-post-issue-intent-model';

const stateText={READY:'Готово к проверке',BLOCKED:'Только сверка',SUBMITTED:'Ожидает сверки',OBSERVED:'Чек найден',REGISTERED:'Чек подтверждён',VERIFIED:'Подтверждён'} as const;
/** One authorized list per opened order. Only the operator's selected actual issue is read in detail. */
export function MarketSplitSettlementIntents({orderId,grossMinor,operatorId,disabled,onChange}:{orderId:string;grossMinor:number;operatorId:string;disabled:boolean;onChange:()=>void}){
 const [items,setItems]=useState<SplitSettlementItem[]|null>(null),[selected,setSelected]=useState(''),[busy,setBusy]=useState(true),[childBusy,setChildBusy]=useState(false),[seen,setSeen]=useState(false),[failed,setFailed]=useState(false);
 const live=useRef(false),locked=useRef(false),last=useRef<SplitSettlementItem[]|null>(null);
 function accept(next:SplitSettlementItem[]|null){
  if(!live.current)return false;
  if(!next||!coherentSplitSettlement(last.current,next)){
   // The list itself lost authority. Clear amount, selection and write controls immediately.
   setItems(null);setSelected('');setFailed(true);return false;
  }
  last.current=next;setItems(next);setFailed(false);if(next.length)setSeen(true);
  setSelected(old=>next.some(item=>item.target.operationKey===old)?old:'');return true;
 }
 async function read(){
  if(locked.current||!live.current)return;locked.current=true;setBusy(true);setFailed(false);
  try{const next=splitSettlementItems(await apiGet<unknown>('/market/admin/sandbox/orders/'+encodeURIComponent(orderId)+'/split-settlement-intents/availability'),orderId,grossMinor);if(!next)throw Error();accept(next);}
  catch{if(live.current){setItems(null);setSelected('');setFailed(true)}}
  finally{locked.current=false;if(live.current)setBusy(false)}
 }
 useEffect(()=>{
  live.current=true;void read();const close=()=>{live.current=false;last.current=null;setItems(null);setSelected('');setSeen(false);};
  window.addEventListener('usd:auth-context-changed',close);window.addEventListener('usd:session-expired',close);
  return()=>{live.current=false;window.removeEventListener('usd:auth-context-changed',close);window.removeEventListener('usd:session-expired',close)};
 },[orderId,grossMinor,operatorId]);
 if(!seen&&!items?.length)return null;
 const chosen=items?.find(item=>item.target.operationKey===selected);
 const pendingKeys=new Set<string>();try{for(const item of items??[]){if(sessionStorage.getItem(postIssueStorageKey(operatorId,item.target))!==null)pendingKeys.add(item.target.operationKey!);}}catch{/* writer itself checks availability of browser storage */}
 return <section className="usd-market-split-intents" aria-label="Чеки раздельной выдачи" aria-busy={busy||childBusy}>
  <div className="usd-market-post-issue-head"><h4>Чеки раздельной выдачи</h4><small>Песочница ЮKassa</small></div>
  {items?.length?<><p>Выберите выдачу из складского журнала. Новый чек не создаёт выдачу.</p>
   <fieldset className="usd-market-split-list" disabled={disabled||busy||childBusy}><legend>Операции выдачи</legend>
    {items.map(item=>{const key=item.target.operationKey!,prefix=key.slice(0,8),label=items.filter(row=>row.target.operationKey!.slice(0,8)===prefix).length>1?key:prefix;
     return <label key={key} className="usd-market-split-option"><input type="radio" name={'market-split-'+orderId} checked={selected===key} onChange={()=>setSelected(key)}/><span><strong>Выдача №{label}</strong><small>{pendingKeys.has(key)?'Нужна сверка':pendingKeys.size&&item.capability.state==='READY'?'Ожидает сверки другой выдачи':stateText[item.capability.state]} · {item.target.quantity} шт.</small></span><strong>{price(item.capability.terms!.totalMinor)}</strong></label>;
    })}
   </fieldset>
   {!chosen&&<p className="usd-market-intent-muted">Выберите одну выдачу, чтобы проверить её чек.</p>}
   {chosen&&<MarketPostIssueIntent key={chosen.target.operationKey} target={chosen.target} operatorId={operatorId} disabled={disabled||busy} showUnavailable onChange={onChange} onBusyChange={setChildBusy} onSplitRead={accept}/>}
  </>:!busy&&<p role="alert">{failed?'Не удалось проверить состав выдач.':'Состав раздельной выдачи не подтверждён.'} Новые чеки недоступны.</p>}
  {!chosen&&<button type="button" className="secondary-button" disabled={disabled||busy||childBusy} onClick={()=>void read()}>Обновить список выдач</button>}
 </section>;
}
