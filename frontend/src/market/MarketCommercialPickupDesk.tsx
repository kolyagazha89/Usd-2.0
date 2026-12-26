import {useCallback,useEffect,useRef,useState,type FormEvent} from 'react';
import {apiPost} from '../api';
import MarketPickupCamera from './MarketPickupCamera';
import {commercialOrdersPath,readCommercialPickupPreview,type CommercialPickupOrder,type CommercialPickupScope} from './market-commercial-operator-actions-model';
import {useCommercialCustodyJournal} from './market-commercial-custody-client';
import {marketPickupExpires,readCommercialPickupQr,responseStatus,type CommercialPickupCode,type PickupContext} from './market-pickup-proof-model';
import './market-event-pickup.css';
import './market-commercial-orders.css';

export type CommercialEntryScan=CommercialPickupCode&{id:number};
export type CommercialEntryState='checking'|'ready'|'none'|'error';
export type CommercialVenueContext=PickupContext;
type Preview={code:CommercialPickupCode|null;orders:CommercialPickupOrder[];expiresAt:string};

function Handover({operatorId,scope,order,claim,blocked,onLock,onIssued}:{operatorId:string;scope:CommercialPickupScope;order:CommercialPickupOrder;claim:Preview;blocked:boolean;onLock:(locked:boolean)=>void;onIssued:()=>void}){
 const [confirmed,setConfirmed]=useState(false);
 const journal=useCommercialCustodyJournal(operatorId,order.id,()=>{setConfirmed(false);onIssued();});
 const locked=journal.busy||Boolean(journal.pending);
 useEffect(()=>{onLock(locked);return()=>onLock(false);},[locked,onLock]);
 useEffect(()=>{setConfirmed(false);},[claim.code,blocked]);
 const total=order.items.reduce((sum,line)=>sum+line.quantity,0);
 const issue=()=>{
  if(!claim.code||!confirmed||blocked||locked||!marketPickupExpires(claim.expiresAt)||document.hidden)return;
  const requestKey=crypto.randomUUID();
  setConfirmed(false);
  void journal.run({orderRef:order.id,requestKey,action:'HANDOVER'},`${commercialOrdersPath}/${encodeURIComponent(order.id)}/handover`,{
   warehouseId:scope.warehouseId,stageId:scope.stageId,proof:claim.code.proof,...(claim.code.sportsToken?{sportsToken:claim.code.sportsToken}:{}),
   lines:order.items.map(line=>({lineId:line.id,quantity:line.quantity})),physicalHandoverConfirmed:true,
  });
 };
 return <div className="usd-co-handover">
  <h4>Заказ №{order.id.slice(0,8).toUpperCase()} · {total} шт.</h4>
  <ul className="usd-co-handover-items">{order.items.map(item=><li key={item.id}><span>{item.title}{item.variant&&<small>{item.variant}</small>}</span><strong>{item.quantity} шт.</strong></li>)}</ul>
  {journal.message&&<p role={journal.pending?'alert':'status'}>{journal.message}</p>}
  {journal.pending?<button className="usd-co-button" type="button" disabled={journal.busy||blocked} onClick={()=>void journal.reconcile()}>Сверить запись о выдаче</button>:
   claim.code&&<><label className="usd-co-confirm-check"><input type="checkbox" checked={confirmed} disabled={journal.busy||blocked} onChange={event=>setConfirmed(event.target.checked)}/>Все позиции фактически переданы покупателю.</label>
   <button className="usd-co-button usd-co-primary" type="button" disabled={!confirmed||journal.busy||blocked} onClick={issue}>Подтвердить выдачу</button></>}
 </div>;
}

/** A short-lived preview is kept in memory only. Admin order views restrict it to their own order. */
export default function MarketCommercialPickupDesk({operatorId,scope,expectedOrderRef,entryScan,embedded=false,blocked=false,onConsumed,onEntryState,onBusyChange,onIssued}: {
 operatorId:string;scope:CommercialPickupScope;expectedOrderRef?:string;entryScan?:CommercialEntryScan;embedded?:boolean;blocked?:boolean;
 onConsumed?:(id:number)=>void;onEntryState?:(state:CommercialEntryState,count?:number)=>void;onBusyChange?:(locked:boolean)=>void;onIssued?:()=>void;
}){
 const [receipt,setReceipt]=useState<Preview|null>(null),[selection,select]=useState(''),[raw,setRaw]=useState('');
 const [state,setState]=useState<CommercialEntryState>('none'),[error,setError]=useState(''),[notice,setNotice]=useState(''),[locked,setLocked]=useState(false);
 const version=useRef(0),lastScan=useRef(-1),lock=useRef(false),active=useRef(false);
 const report=useRef(onBusyChange);report.current=onBusyChange;
 const {warehouseId,stageId}=scope;
 const childLock=useCallback((value:boolean)=>{lock.current=value;setLocked(value);report.current?.(value);},[]);
 const clear=useCallback(()=>{
  ++version.current;setRaw('');setState('none');
  setReceipt(current=>lock.current&&current?{...current,code:null}:null);
  if(!lock.current)select('');
 },[]);
 const check=useCallback(async(code:CommercialPickupCode)=>{
  if(blocked||lock.current||document.hidden)return;
  const scan=++version.current;
  setReceipt(null);select('');setState('checking');setError('');setNotice('');setRaw('');
  try{
   const response=await apiPost<unknown>(commercialOrdersPath+'/pickup/preview',{warehouseId,stageId,...code});
   if(!active.current||scan!==version.current)return;
   const result=readCommercialPickupPreview(response,{warehouseId,stageId},expectedOrderRef);
   if(!result||!marketPickupExpires(result.expiresAt)){setState('none');setError('Нет готового заказа на этой точке или QR истёк. Попросите покупателя обновить USD ID.');return;}
   setReceipt({code,orders:result.orders,expiresAt:result.expiresAt});
   if(result.orders.length===1)select(result.orders[0].id);
   setState('ready');
  }catch(e){if(active.current&&scan===version.current){
   const missing=responseStatus(e)===404;
   setState(missing?'none':'error');setError(missing?'Нет готового заказа на этой точке или QR истёк.':'Проверить выдачу не удалось. Попробуйте снова после восстановления связи.');
  }}
 },[blocked,warehouseId,stageId,expectedOrderRef]);
 useEffect(()=>{active.current=true;return()=>{active.current=false;++version.current;};},[]);
 useEffect(()=>{clear();setError('');setNotice('');},[warehouseId,stageId,expectedOrderRef,blocked,clear]);
 useEffect(()=>{
  if(!entryScan||entryScan.id<=lastScan.current||blocked)return;
  let current=true;
  queueMicrotask(()=>{
   if(!current||entryScan.id<=lastScan.current)return;
   lastScan.current=entryScan.id;onConsumed?.(entryScan.id);
   void check({proof:entryScan.proof,...(entryScan.sportsToken?{sportsToken:entryScan.sportsToken}:{})});
  });
  return()=>{current=false;};
 },[entryScan,blocked,check,onConsumed]);
 useEffect(()=>{onEntryState?.(blocked?'none':state,!blocked&&state==='ready'?receipt?.orders.length:undefined);},[blocked,state,receipt?.orders.length,onEntryState]);
 useEffect(()=>{
  const hide=()=>{if(document.hidden)clear();};
  window.addEventListener('pagehide',clear);window.addEventListener('usd:auth-context-changed',clear);document.addEventListener('visibilitychange',hide);
  return()=>{window.removeEventListener('pagehide',clear);window.removeEventListener('usd:auth-context-changed',clear);document.removeEventListener('visibilitychange',hide);};
 },[clear]);
 useEffect(()=>{
  if(!receipt?.code)return;
  const timer=window.setTimeout(()=>{
   if(lock.current){setReceipt(current=>current?{...current,code:null}:null);return;}
   clear();setError('QR истёк. Обновите USD ID перед выдачей.');
  },marketPickupExpires(receipt.expiresAt));
  return()=>window.clearTimeout(timer);
 },[receipt,clear]);
 const order=receipt?.orders.find(item=>item.id===selection);
 function paste(event:FormEvent){
  event.preventDefault();
  const parsed=readCommercialPickupQr(raw,window.location.origin);setRaw('');
  if(parsed){void check(parsed);return;}
  setError('Нужен свежий USD ID для получения заказа. Постоянный или тестовый QR не подходит.');
 }
 function issued(id:string){
  const remaining=receipt?.orders.filter(item=>item.id!==id)??[];
  if(receipt?.code&&marketPickupExpires(receipt.expiresAt)&&remaining.length){
   setReceipt({...receipt,orders:remaining});select(remaining.length===1?remaining[0].id:'');setState('ready');
  }else{
   ++version.current;setRaw('');setReceipt(null);select('');setState('none');
  }
  setNotice('Выдача записана. Если чек передачи ещё не подтверждён, проверьте его в карточке заказа.');onIssued?.();
 }
 return <section className={embedded?'panel usd-market-pickup-workspace usd-co-pickup':'usd-co-pickup'} aria-label="Коммерческая выдача по USD ID">
  {embedded&&<header className="usd-pickup-heading"><h2>Выдача заказа</h2></header>}
  {!locked&&!receipt&&<>
   <p>{embedded?'Попросите покупателя открыть «Мой USD ID» с выбранной точкой.':'Отсканируйте свежий USD ID покупателя на этой точке.'}</p>
   {!embedded&&<><MarketPickupCamera onCommercialProof={value=>void check(value)} disabled={blocked||state==='checking'} secondary={Boolean(order)}/>
    <details className="usd-co-pickup-paste"><summary>Вставить ссылку или код</summary><form onSubmit={paste} className="usd-co-paste-form">
     <label>Ссылка или код USD ID<input type="password" autoComplete="off" autoCapitalize="off" spellCheck={false} value={raw} onChange={e=>setRaw(e.target.value)} maxLength={256}/></label>
     <button type="submit" className="usd-co-button" disabled={!raw.trim()||blocked||state==='checking'}>Проверить USD ID</button>
    </form></details></>}
  </>}
  {state==='checking'&&<p role="status">Проверяем готовые заказы…</p>}
  {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
  {receipt&&receipt.orders.length>1&&<label>Готовый заказ<select aria-label="Готовый заказ" value={selection} disabled={locked||blocked} onChange={event=>select(event.target.value)}>
   <option value="">Выберите заказ</option>{receipt.orders.map(item=><option key={item.id} value={item.id}>№{item.id.slice(0,8).toUpperCase()} · {item.location}</option>)}
  </select></label>}
  {!embedded&&receipt&&!locked&&<button type="button" className="usd-co-button usd-co-text-button" disabled={blocked} onClick={()=>{clear();setError('');}}>Сканировать другой USD ID</button>}
  {receipt&&order&&<Handover key={order.id} operatorId={operatorId} scope={scope} order={order} claim={receipt} blocked={blocked} onLock={childLock} onIssued={()=>issued(order.id)}/>}
 </section>;
}
