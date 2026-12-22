import {useEffect,useRef,useState} from 'react';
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
type Receipt={proof:string;preview:PickupPreview};
type Readback={order:PickupOrder;lines:ReturnType<typeof checkedPickupLines>};
type Verdict={issuedAt:string|null;partial:boolean;simulation:true};

export default function MarketEventPickupDesk({context,onIssued,onScopeError,blocked,denied}:{
 context:PickupContext;onIssued:()=>void;onScopeError:()=>void;blocked:boolean;denied:boolean;
}){
 const [receipt,setReceipt]=useState<Receipt|null>(null),[orderId,setOrderId]=useState(''),[counts,setCounts]=useState<Record<string,number>>({});
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[note,setNote]=useState(''),[readback,setReadback]=useState<Readback|null>(null);
 const started=useRef(false),active=useRef(true);
 useEffect(()=>{active.current=true;return()=>{active.current=false}},[]);
 const scope=pickupScope(context);
 const order=receipt?.preview.orders.find(row=>row.id===orderId)??null;
 const lines=checkedPickupLines(order,counts);
 function clearReceipt(){setReceipt(null);setOrderId('');setCounts({})}
 useEffect(()=>{
  if(!receipt)return;
  const timer=window.setTimeout(()=>{
   // An expiring QR cannot supersede the result of a handoff already in flight.
   if(!started.current){clearReceipt();setError('Срок QR истёк. Попросите покупателя обновить USD ID и отсканируйте снова.')}
  },marketPickupExpires(receipt.preview.expiresAt));
  return()=>window.clearTimeout(timer);
 },[receipt]);
 useEffect(()=>{
  function hide(){if(document.hidden&&!started.current){clearReceipt();setNote('')}}
  document.addEventListener('visibilitychange',hide);
  return()=>document.removeEventListener('visibilitychange',hide);
 },[]);
 async function preview(proof:string){
  if(started.current||readback||blocked)return;
  started.current=true;setBusy(true);setError('');setNote('');clearReceipt();
  try{
   const next=await apiPost<PickupPreview>(eventPickupDeskPath+'/preview',{proof,...scope});
   if(!active.current)return;
   if(next?.simulation!==true||!next.orders.length||!marketPickupExpires(next.expiresAt)){
    setError('Нет доступных заказов на этой точке. Обновите USD ID покупателя перед повторным сканированием.');return
   }
   setReceipt({proof,preview:next});
   if(next.orders.length===1)setOrderId(next.orders[0].id);
  }catch(e){if(active.current){
   setError(responseStatus(e)===404?'QR устарел или на этой точке нет готового заказа. Попросите покупателя обновить USD ID.':'Не удалось проверить QR. Сканируйте снова после восстановления связи.');
   if([403,404].includes(responseStatus(e)??0))onScopeError();
  }}finally{started.current=false;if(active.current)setBusy(false)}
 }
 async function reconcile(attempt:Readback){
  try{
   const fresh=await apiGet<PickupOrder&{issuedAt:string|null;partial?:boolean}>('/market/sandbox/desk/'+encodeURIComponent(attempt.order.id));
   if(!active.current)return;
   if(fresh.method!=='EVENT'||!Array.isArray(fresh.items))throw new Error('Unconfirmed scope');
   const transferred=attempt.lines.every(item=>{
    const before=attempt.order.items.find(row=>row.id===item.lineId),now=fresh.items.find(row=>row.id===item.lineId);
    return before&&now&&now.issuedQuantity>=before.issuedQuantity+item.quantity
   });
   clearReceipt();setReadback(null);
   if(transferred){
    setError('');setNote('Количество сверено с сервером. Не выдавайте эти позиции повторно.');onIssued();
   }else setError('Выдача не подтверждена. Сверьте позиции по заказу и отсканируйте новый QR.');
  }catch(e){if(active.current){
   clearReceipt();setReadback(attempt);setError('Ответ о выдаче не получен. Не передавайте товар повторно до сверки.');
    if([403,404].includes(responseStatus(e)??0))onScopeError();
  }}
 }
 async function finishReadback(){
  if(!readback||started.current)return;
  started.current=true;setBusy(true);
  try{await reconcile(readback)}finally{started.current=false;if(active.current)setBusy(false)}
 }
 async function issue(){
  if(!receipt||!order||!lines.length||started.current||readback||blocked)return;
  if(!marketPickupExpires(receipt.preview.expiresAt)){
   clearReceipt();setError('QR устарел. Попросите покупателя обновить USD ID.');return
  }
  const attempt={order,lines};
  started.current=true;setBusy(true);setError('');setNote('');
  try{
   const result=await apiPost<Verdict>(eventPickupDeskPath+'/issue',{...scope,proof:receipt.proof,orderId,items:lines,confirmed:true});
   if(!active.current)return;
   if(result?.simulation!==true)throw new Error('Unconfirmed reply');
   clearReceipt();setNote(result.partial?'Позиции выданы. Для оставшихся товаров попросите покупателя обновить USD ID.':'Тестовая выдача подтверждена.');onIssued();
  }catch(e){if(active.current){
   if(marketIssueNeedsReadback(e))await reconcile(attempt);
   else{clearReceipt();setError('Не удалось подтвердить выдачу. Обновите USD ID перед повтором.');if([403,404].includes(responseStatus(e)??0))onScopeError()}
  }}finally{started.current=false;if(active.current)setBusy(false)}
 }
 if(denied)return null;
 return <section aria-label="Выдача по USD ID" className="usd-market-admin-card usd-market-pickup-workspace">
  <header className="usd-pickup-heading"><p>{context.stageName} · {context.warehouseName}</p><h2>Выдача на этапе</h2></header>
  <p className="usd-pickup-instruction">Попросите покупателя показать USD ID. Количество подтвердите после сканирования.</p>
  {!readback&&<MarketPickupCamera secondary={Boolean(receipt)} onProof={key=>void preview(key)} disabled={busy||blocked}/>}
  {busy&&<p role="status">Проверяем данные…</p>}
  {error&&<p role="alert">{error}</p>}
  {note&&<p role="status">{note}</p>}
  {readback&&<button type="button" className="secondary-button u-btn u-quiet" disabled={busy} onClick={()=>void finishReadback()}>Сверить заказ</button>}
  {receipt&&<div>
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
    <button type="button" className="secondary-button u-btn u-quiet" onClick={()=>setCounts(Object.fromEntries(order.items.map(item=>[item.id,item.quantity-item.issuedQuantity])))}>Выбрать всё</button>
    <button type="button" className="primary-button usd-retail-cta" disabled={!lines.length||busy||blocked} onClick={()=>void issue()}>Подтвердить выдачу{lines.length?' · '+lines.reduce((sum,line)=>sum+line.quantity,0)+' шт.':''}</button>
   </fieldset>}
  </div>}
 </section>;
}
