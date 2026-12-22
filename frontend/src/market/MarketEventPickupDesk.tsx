import {useCallback,useEffect,useLayoutEffect,useRef,useState} from 'react';
import {apiGet,apiPost} from '../api';
import MarketPickupCamera from './MarketPickupCamera';
import {marketIssueNeedsReadback} from './market-issue-recovery';
import {checkedPickupLines,marketPickupExpires,responseStatus,type PickupContext,type PickupPreview,type PickupOrder} from './market-pickup-proof-model';

export const eventPickupDeskPath='/market/sandbox/desk/pickup-proof';
export const pickupScope=(c:PickupContext)=>({stageId:c.stageId,warehouseId:c.warehouseId});
type ContextState={data?:PickupContext;loading:boolean;failed:boolean;denied:boolean};
export function useEventPickupContext(enabled:boolean){
 const [state,setState]=useState<ContextState>({loading:enabled,failed:false,denied:false}),[revision,refresh]=useState(0);
 useEffect(()=>{
  if(!enabled)return;
  let active=true;
  setState(previous=>({...previous,loading:true,failed:false}));
  apiGet<PickupContext>(eventPickupDeskPath+'/context').then(data=>{
   if(!active)return;
   if(!data?.stageId||!data?.warehouseId){setState(previous=>({...previous,loading:false,failed:true,denied:true}));return}
   setState({data,loading:false,failed:false,denied:false});
  },error=>{
   if(!active)return;
   const denied=[403,404].includes(responseStatus(error)??0);
   setState(previous=>({...previous,loading:false,failed:true,denied:previous.denied||denied}));
  });
  return()=>{active=false};
 },[enabled,revision]);
 return {...state,retry:()=>{setState(previous=>({...previous,loading:true,failed:false}));refresh(n=>n+1)}};
}
export type EventPickupEntryScan={id:number;proof:string;sportsToken?:string};
export type EventPickupEntryState='checking'|'ready'|'none'|'error';
type Receipt={proof:string;sportsToken?:string;preview:PickupPreview};
type Readback={order:PickupOrder;lines:ReturnType<typeof checkedPickupLines>};
type Verdict={issuedAt:string|null;partial:boolean;simulation:true};

export default function MarketEventPickupDesk({
 context,onIssued,onScopeError,blocked,denied,embedded=false,entryScan,onEntryScanConsumed,onBusyChange,onEntryState,
}:{
 context:PickupContext;onIssued:()=>void;onScopeError:()=>void;blocked:boolean;denied:boolean;
 embedded?:boolean;entryScan?:EventPickupEntryScan;onEntryScanConsumed?:(id:number)=>void;
 onBusyChange?:(locked:boolean)=>void;onEntryState?:(state:EventPickupEntryState,orderCount?:number)=>void;
}){
 const [receipt,setReceipt]=useState<Receipt|null>(null),[orderId,setOrderId]=useState(''),[counts,setCounts]=useState<Record<string,number>>({});
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[note,setNote]=useState(''),[readback,setReadback]=useState<Readback|null>(null);
 const [entryState,setEntryState]=useState<EventPickupEntryState>('none');
 const started=useRef(false),active=useRef(true);
 const scanVersion=useRef(0),previewInFlight=useRef(false),lastEntryScan=useRef(-1);
 const onBusy=useRef(onBusyChange),reportEntry=useRef(onEntryState);
 onBusy.current=onBusyChange;reportEntry.current=onEntryState;
 const {stageId,warehouseId}=context;
 const scope={stageId,warehouseId};
 const order=receipt?.preview.orders.find(row=>row.id===orderId)??null;
 const lines=checkedPickupLines(order,counts);
 const clearReceipt=useCallback(()=>{setReceipt(null);setOrderId('');setCounts({})},[]);
 const forgetScan=useCallback(()=>{
  ++scanVersion.current;clearReceipt();setEntryState('none');
  // A read can be abandoned when the context changes. Do not unlock an
  // explicit stock write (or its mandatory readback) in that situation.
  if(previewInFlight.current){previewInFlight.current=false;started.current=false;setBusy(false)}
 },[clearReceipt]);
 useLayoutEffect(()=>{
  active.current=true;
  return()=>{active.current=false;++scanVersion.current};
 },[]);
 useLayoutEffect(()=>{
  if(blocked||denied)forgetScan();
 },[blocked,denied,forgetScan]);
 useLayoutEffect(()=>{forgetScan();setError('');setNote('')},[stageId,warehouseId,forgetScan]);
 const orderCount=!blocked&&!denied&&receipt?receipt.preview.orders.length:undefined;
 const reportedState=blocked||denied?'none':entryState;
 useEffect(()=>{reportEntry.current?.(reportedState,reportedState==='ready'?orderCount:undefined)},[reportedState,orderCount]);
 useEffect(()=>{
  if(!receipt)return;
  const timer=window.setTimeout(()=>{
   // An expiring QR cannot supersede the result of a handoff already in flight.
   if(!started.current){clearReceipt();setEntryState('none');setError('Срок QR истёк. Попросите покупателя обновить USD ID и отсканируйте снова.')}
  },marketPickupExpires(receipt.preview.expiresAt));
  return()=>window.clearTimeout(timer);
 },[receipt,clearReceipt]);
 useEffect(()=>{
  function discardScan(){forgetScan();setNote('');if(!readback)setError('')}
  function hide(){if(document.hidden)discardScan()}
  document.addEventListener('visibilitychange',hide);window.addEventListener('pagehide',discardScan);
  window.addEventListener('usd:auth-context-changed',discardScan);
  return()=>{document.removeEventListener('visibilitychange',hide);window.removeEventListener('pagehide',discardScan);
   window.removeEventListener('usd:auth-context-changed',discardScan)};
 },[forgetScan,readback]);
 const preview=useCallback(async(proof:string,sportsToken?:string)=>{
  if(readback||blocked||denied||document.hidden||(started.current&&!previewInFlight.current))return;
  const version=++scanVersion.current;
  previewInFlight.current=true;started.current=true;setBusy(true);setError('');setNote('');clearReceipt();setEntryState('checking');
  try{
   const next=await apiPost<PickupPreview>(eventPickupDeskPath+'/preview',{
    proof,stageId,warehouseId,...(sportsToken?{sportsToken}:{}),
   });
   if(!active.current||version!==scanVersion.current)return;
   if(next?.simulation!==true||!Array.isArray(next.orders)){
    setEntryState('error');setError('Не удалось проверить QR. Сканируйте снова после восстановления связи.');return
   }
   if(!next.orders.length||!marketPickupExpires(next.expiresAt)){
    setEntryState('none');setError('Нет доступных заказов на этой точке. Обновите USD ID покупателя перед повторным сканированием.');return
   }
   setReceipt({proof,sportsToken,preview:next});setEntryState('ready');
   if(next.orders.length===1)setOrderId(next.orders[0].id);
  }catch(e){if(active.current&&version===scanVersion.current){
   const status=responseStatus(e);
   setEntryState(status===404?'none':'error');
   setError(status===404?'QR устарел или на этой точке нет готового заказа. Попросите покупателя обновить USD ID.':'Не удалось проверить QR. Сканируйте снова после восстановления связи.');
   if([403,404].includes(status??0))onScopeError();
  }}finally{if(version===scanVersion.current){previewInFlight.current=false;started.current=false;if(active.current)setBusy(false)}}
 },[blocked,denied,readback,stageId,warehouseId,clearReceipt,onScopeError]);
 useEffect(()=>{
  if(!embedded||!entryScan||entryScan.id<=lastEntryScan.current)return;
  let attached=true;
  queueMicrotask(()=>{
   if(!attached||entryScan.id<=lastEntryScan.current)return;
   lastEntryScan.current=entryScan.id;
   // The caller must drop the handoff so a remount never replays it.
   onEntryScanConsumed?.(entryScan.id);
   void preview(entryScan.proof,entryScan.sportsToken);
  });
  return()=>{attached=false};
 },[embedded,entryScan,onEntryScanConsumed,preview]);
 async function reconcile(attempt:Readback):Promise<boolean>{
  try{
   const fresh=await apiGet<Pick<PickupOrder,'method'|'items'>>('/market/sandbox/desk/'+encodeURIComponent(attempt.order.id));
   if(!active.current)return false;
   if(fresh.method!=='EVENT'||!Array.isArray(fresh.items))throw new Error('Unconfirmed scope');
   // The server readback route is scoped to the locked order ID. Its
   // payload identifies the requested order by globally unique line IDs.
   const observed=attempt.lines.map(item=>{
    const before=attempt.order.items.find(row=>row.id===item.lineId),now=fresh.items.find(row=>row.id===item.lineId);
    if(!before||!now||now.quantity!==before.quantity||!Number.isInteger(now.issuedQuantity)||
       now.issuedQuantity<before.issuedQuantity||now.issuedQuantity>now.quantity)throw new Error('Unconfirmed line');
    return {delta:now.issuedQuantity-before.issuedQuantity,expected:item.quantity};
   });
   const transferred=observed.every(item=>item.delta>=item.expected);
   if(!transferred&&observed.some(item=>item.delta!==0))throw new Error('Unconfirmed partial transfer');
   clearReceipt();setReadback(null);
   if(transferred){
    setEntryState('none');setError('');setNote('Количество сверено с сервером. Не выдавайте эти позиции повторно.');onIssued();
   }else{setEntryState('error');setError('Выдача не подтверждена. Сверьте позиции по заказу и отсканируйте новый QR.')}
   return true;
  }catch(e){if(active.current){
   clearReceipt();setReadback(attempt);setEntryState('error');setError('Ответ о выдаче не получен. Не передавайте товар повторно до сверки.');
   if([403,404].includes(responseStatus(e)??0))onScopeError();
  }return false}
 }
 async function finishReadback(){
  if(!readback||started.current)return;
  started.current=true;setBusy(true);
  try{
   if(await reconcile(readback))onBusy.current?.(false);
  }finally{started.current=false;if(active.current)setBusy(false)}
 }
 async function issue(){
  if(!receipt||!order||!lines.length||started.current||readback||blocked||denied||document.hidden)return;
  if(!marketPickupExpires(receipt.preview.expiresAt)){
   clearReceipt();setEntryState('none');setError('QR устарел. Попросите покупателя обновить USD ID.');return
  }
  const attempt={order,lines};
  let resolved=true;
  started.current=true;setBusy(true);setError('');setNote('');onBusy.current?.(true);
  try{
   const result=await apiPost<Verdict>(eventPickupDeskPath+'/issue',{
    ...scope,proof:receipt.proof,...(receipt.sportsToken?{sportsToken:receipt.sportsToken}:{}),orderId,items:lines,confirmed:true,
   });
   if(!active.current)return;
   if(result?.simulation!==true)throw new Error('Unconfirmed reply');
   clearReceipt();setEntryState('none');setNote(result.partial?'Позиции выданы. Для оставшихся товаров попросите покупателя обновить USD ID.':'Тестовая выдача подтверждена.');onIssued();
  }catch(e){if(active.current){
   if(marketIssueNeedsReadback(e))resolved=await reconcile(attempt);
   else{clearReceipt();setEntryState('error');setError('Не удалось подтвердить выдачу. Обновите USD ID перед повтором.');if([403,404].includes(responseStatus(e)??0))onScopeError()}
  }}finally{
   started.current=false;
   if(active.current){setBusy(false);if(resolved)onBusy.current?.(false)}
  }
 }
 if(denied)return null;
 return <section aria-label="Выдача по USD ID" className={embedded?'panel usd-market-pickup-workspace':'usd-market-admin-card usd-market-pickup-workspace'}>
  {embedded?<header className="usd-pickup-heading"><h2>Выдача заказа</h2><p>Тестовая выдача · {context.warehouseName}</p></header>:<>
   <header className="usd-pickup-heading"><p>{context.stageName} · {context.warehouseName}</p><h2>Выдача на этапе</h2></header>
   <p className="usd-pickup-instruction">Попросите покупателя показать USD ID. Количество подтвердите после сканирования.</p>
   {!readback&&<MarketPickupCamera secondary={Boolean(receipt)} onProof={key=>void preview(key)} disabled={busy||blocked}/>}
  </>}
  {embedded&&!receipt&&!busy&&!error&&!note&&!blocked&&<p>Попросите покупателя открыть «Мой USD ID» и отсканируйте свежий QR в этом окне.</p>}
  {busy&&<p role="status">Проверяем данные…</p>}
  {error&&<p role="alert">{error}</p>}
  {note&&<p role="status">{note}</p>}
  {readback&&<button type="button" className="secondary-button u-btn u-quiet" disabled={busy} onClick={()=>void finishReadback()}>Сверить заказ</button>}
  {!blocked&&receipt&&<div>
   {receipt.preview.orders.length>1&&<fieldset disabled={busy||blocked}>
    <legend>Выберите готовый заказ</legend>
    {receipt.preview.orders.map(item=><label key={item.id}><input type="radio" name="pickup-ready-order" checked={orderId===item.id}
     onChange={()=>{setOrderId(item.id);setCounts({})}}/> Заказ {item.id.slice(0,8)} · {item.location} · {item.items.filter(line=>line.quantity>line.issuedQuantity).length} поз.</label>)}
   </fieldset>}
   {order&&<fieldset disabled={busy||blocked}>
    <legend>Отметьте позиции к выдаче · {order.id.slice(0,8)}</legend>
    {order.items.filter(item=>item.quantity>item.issuedQuantity).map(item=><label key={item.id}>{item.title} · {item.variant}<input
     type="number" inputMode="numeric" min={0} max={item.quantity-item.issuedQuantity} step={1} value={counts[item.id]??0}
     onChange={event=>{const n=Number(event.target.value);setCounts(prev=>({...prev,[item.id]:Number.isInteger(n)?Math.min(item.quantity-item.issuedQuantity,Math.max(0,n)):0}))}}/>
     <small>Доступно к выдаче: {item.quantity-item.issuedQuantity}</small></label>)}
    <button type="button" className={embedded?"secondary-button":"secondary-button u-btn u-quiet"} onClick={()=>setCounts(Object.fromEntries(order.items.map(item=>[item.id,item.quantity-item.issuedQuantity])))}>Выбрать всё</button>
    <button type="button" className={embedded?"primary-button":"primary-button usd-retail-cta"} disabled={!lines.length||busy||blocked} onClick={()=>void issue()}>Подтвердить выдачу{lines.length?' · '+lines.reduce((sum,line)=>sum+line.quantity,0)+' шт.':''}</button>
   </fieldset>}
  </div>}
 </section>;
}
