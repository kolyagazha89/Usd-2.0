import {useState,type FormEvent} from 'react';
import {apiPatch,apiPost} from '../api';
import {usePublicResource} from '../public/use-public-resource';
import Documents from './MarketTransferDocuments';
import {marketTime} from './market-model';

type Point={id:string;name:string;isActive:boolean};
type Choice={sku:{id:string;code:string;variant:string;inventory:{warehouseId:string;onHand:number;reserved:number}[]};title:string};
type Transfer={id:string;state:'IN_TRANSIT'|'RECEIVED'|'RETURNED';quantity:number;from:{name:string};to:{name:string};
 sku:{code:string;variant:string;product:{title:string}};createdAt:string;closedAt:string|null;reason:string;closedReason:string|null};
const endpoint='/market/admin/sandbox/transfers';
const status={IN_TRANSIT:'В пути',RECEIVED:'Принято на точке',RETURNED:'Возвращено отправителю'} as const;

export default function MarketTransfers({points,variants,onChange,operatorId}:{operatorId:string;points:Point[];variants:Choice[];onChange:()=>void}){
 const [legacyOpen,setLegacyOpen]=useState(false);
 const warehouses=points.filter(row=>row.isActive);
 const [sku,setSku]=useState(''),[from,setFrom]=useState(''),[to,setTo]=useState(''),[quantity,setQuantity]=useState(1),[reason,setReason]=useState('');
 const [page,setPage]=useState(0),[choice,setChoice]=useState<{id:string;action:'RECEIVE'|'RETURN'}|null>(null),[closeReason,setCloseReason]=useState('');
 const [key,setKey]=useState<string|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const resource=usePublicResource<{items:Transfer[];hasMore:boolean;transferDocuments?:{available:boolean;dispatchEnabled:boolean}}>(endpoint+'?page='+page);
 const caps=resource.data?.transferDocuments;
 const balance=variants.find(row=>row.sku.id===sku)?.sku.inventory.find(row=>row.warehouseId===from);
 const count=balance?balance.onHand-balance.reserved:0;
 const valid=Boolean(sku&&from&&to&&to!==from&&Number.isInteger(quantity)&&quantity>0&&quantity<=count&&reason.trim());
 function changed(){setKey(null);setError('');setNotice('')}
 async function dispatch(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(!valid||busy)return;
  setBusy(true);setError('');setNotice('');
  const requestKey=key??crypto.randomUUID();setKey(requestKey);
  try{
   await apiPost(endpoint,{skuId:sku,fromId:from,toId:to,quantity,reason:reason.trim(),requestKey});
   setKey(null);setReason('');setQuantity(1);setPage(0);setNotice('Тестовый товар отправлен. На второй точке он появится только после приёмки.');resource.retry();onChange();
  }catch(e){setError(e instanceof Error?e.message:'Не удалось создать перемещение.')}
  finally{setBusy(false)}
 }
 async function finish(event:FormEvent<HTMLFormElement>,id:string){
  event.preventDefault();if(!choice||choice.id!==id||busy||!closeReason.trim())return;
  setBusy(true);setError('');setNotice('');
  try{
   const next=await apiPatch<Transfer>(endpoint+'/'+encodeURIComponent(id),{action:choice.action,reason:closeReason.trim()});
   setChoice(null);setCloseReason('');setNotice(status[next.state]+'.');resource.retry();onChange();
  }catch(e){setError(e instanceof Error?e.message:'Не удалось закрыть перемещение.');resource.retry()}
  finally{setBusy(false)}
 }
 const legacy=<>
  {notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}
  {warehouses.length<2?<p>Для нового перемещения нужны две активные точки.</p>:<form className="usd-market-admin-form" aria-label="Новое перемещение" onSubmit={event=>void dispatch(event)}>
   <div className="form-grid-2">
    <label>Товар<select value={sku} disabled={busy} onChange={event=>{setSku(event.target.value);changed()}}><option value="">Выберите товар</option>
     {variants.map(row=><option key={row.sku.id} value={row.sku.id}>{row.title} · {row.sku.variant} · {row.sku.code}</option>)}</select></label>
    <label>Количество<input type="number" min={1} max={count||1} step={1} value={quantity} disabled={busy} onChange={event=>{setQuantity(Number(event.target.value));changed()}}/></label>
    <label>Откуда<select value={from} disabled={busy} onChange={event=>{setFrom(event.target.value);if(to===event.target.value)setTo('');changed()}}>
     <option value="">Выберите точку отправки</option>{warehouses.map(point=><option key={point.id} value={point.id}>{point.name}</option>)}</select></label>
    <label>Куда<select value={to} disabled={busy} onChange={event=>{setTo(event.target.value);changed()}}>
     <option value="">Выберите точку получения</option>{warehouses.filter(point=>point.id!==from).map(point=><option key={point.id} value={point.id}>{point.name}</option>)}</select></label>
   </div>
   {sku&&from&&<p role="status">Доступно к отправке: {count} шт.</p>}
   <label>Причина отправки<input maxLength={240} value={reason} onChange={event=>{setReason(event.target.value);changed()}} disabled={busy}/></label>
   <button className="primary-button" type="submit" disabled={!valid||busy}>Отправить тестовый товар</button>
  </form>}
  {resource.loading&&!resource.data&&<p role="status">Загружаем перемещения…</p>}
  {resource.failed&&<p role="alert">Перемещения недоступны. <button className="secondary-button" onClick={resource.retry}>Повторить</button></p>}
  {resource.data?.items.length===0&&<p>Перемещений пока нет.</p>}
  {resource.data?.items.map(row=><article className="panel usd-market-return-card" key={row.id}>
   <small>{status[row.state]} · {marketTime(row.createdAt)}</small>
   <h3>{row.sku.product.title} · {row.sku.variant} · {row.quantity} шт.</h3>
   <p>{row.from.name} → {row.to.name} · {row.reason}</p>
   {row.closedReason&&<p>{marketTime(row.closedAt??row.createdAt)} · {row.closedReason}</p>}
   {row.state==='IN_TRANSIT'&&<div className="garage-journal-actions">
    <button className="primary-button" type="button" disabled={busy} onClick={()=>{setChoice({id:row.id,action:'RECEIVE'});setCloseReason('')}}>Принять на точке</button>
    <button className="secondary-button" type="button" disabled={busy} onClick={()=>{setChoice({id:row.id,action:'RETURN'});setCloseReason('')}}>Вернуть отправителю</button>
   </div>}
   {choice?.id===row.id&&<form className="usd-market-admin-form" onSubmit={event=>void finish(event,row.id)}>
    <label>Причина завершения<input maxLength={240} value={closeReason} onChange={event=>setCloseReason(event.target.value)} required disabled={busy}/></label>
    <button className="primary-button" type="submit" disabled={busy||!closeReason.trim()}>Подтвердить {choice.action==='RECEIVE'?'приёмку':'возврат'}</button>
    <button className="secondary-button" type="button" onClick={()=>setChoice(null)} disabled={busy}>Отмена</button>
   </form>}
  </article>)}
  {(page>0||resource.data?.hasMore)&&<nav className="garage-journal-actions" aria-label="Страницы перемещений">
   <button className="secondary-button" onClick={()=>setPage(value=>value-1)} disabled={!page||busy}>Назад</button>
   <button className="secondary-button" onClick={()=>setPage(value=>value+1)} disabled={!resource.data?.hasMore||busy}>Дальше</button>
  </nav>}
 </>;
 return <section className="usd-market-returns" aria-label="Перемещения товара">
  <h2>Перемещения товара</h2><p>Песочница: складские движения тестовые. Пока товар в пути, купить его со второй точки нельзя. Резервы заказов сохраняются.</p>
  {!resource.data&&<p role={resource.failed?'alert':'status'}>{resource.failed?'Список перемещений недоступен.':'Загружаем перемещения…'} {resource.failed&&<button className="secondary-button" onClick={resource.retry}>Повторить</button>}</p>}
  {caps?.available===true&&<Documents operatorId={operatorId} dispatchEnabled={caps.dispatchEnabled===true} points={points} variants={variants} onChange={()=>{onChange();resource.retry()}}/>}
  {resource.data&&(caps?.available===true?<details className="usd-move-legacy" open={legacyOpen} onToggle={e=>setLegacyOpen(e.currentTarget.open)}><summary>Однопозиционные перемещения</summary>{legacyOpen&&legacy}</details>:legacy)}
 </section>;
}
