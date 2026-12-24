import {useState,type FormEvent} from 'react';
import {apiGet,apiPatch,apiPost} from '../api';
import {usePublicResource} from '../public/use-public-resource';
import {marketTime} from './market-model';

const root='/market/admin/sandbox/offline-custody';
type Options={stage:{id:string;name:string}|null;items:{id:string;lines:{title:string;variant:string;quantity:number}[]}[]};
type Batch={id:string;expiresAt:string;closedAt:string|null;warehouse:{name:string};orders:{orderId:string;state:'HELD'|'ISSUED'|'RELEASED'}[]};
type ImportFile={journal:unknown[];seal:object};
type Point={id:string;name:string;isActive:boolean};
function suggestedEnd(){
 const at=new Date(Date.now()+60*60_000);
 return new Date(at.getTime()-at.getTimezoneOffset()*60_000).toISOString().slice(0,16);
}
function download(data:unknown,id:string){
 const src=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
 const link=document.createElement('a');link.href=src;link.download='USD-Market-репетиция-'+id.slice(0,8)+'.json';
 document.body.append(link);link.click();link.remove();window.setTimeout(()=>URL.revokeObjectURL(src),1000);
}
export default function MarketCustody({points}:{points:Point[]}){
 const [point,setPoint]=useState(''),[terminal,setTerminal]=useState(''),[key,setKey]=useState(''),[end,setEnd]=useState(suggestedEnd);
 const [chosen,setChosen]=useState<string[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [page,setPage]=useState(0),[active,setActive]=useState(''),[file,setFile]=useState<ImportFile|null>(null);
 const options=usePublicResource<Options>(root+'/options?warehouse='+encodeURIComponent(point));
 const batches=usePublicResource<{items:Batch[];hasMore:boolean}>(root+'?page='+page);
 const stage=options.data?.stage,valid=Boolean(stage&&point&&terminal.trim()&&key.trim()&&end&&chosen.length);
 function reset(){setActive('');setFile(null);setError('');setNotice('')}
 async function allocate(event:FormEvent<HTMLFormElement>){
  event.preventDefault();if(!valid||!stage||busy)return;
  setBusy(true);setError('');setNotice('');
  try{
   const data=await apiPost<{id:string}>(root,{stageId:stage.id,warehouseId:point,terminalId:terminal.trim(),
    stationPem:key.trim(),expiresAt:new Date(end).toISOString(),orderIds:chosen});
   download(data,data.id);setChosen([]);setPage(0);options.retry();batches.retry();
   setNotice('Пакет скачан. Выбранные заказы остались в резерве у терминала.');
  }catch(e){setError(e instanceof Error?e.message:'Смена не создана.')}
  finally{setBusy(false)}
 }
 async function saved(id:string){
  if(busy)return;setBusy(true);setError('');setNotice('');
  try{const item=await apiGet(root+'/'+encodeURIComponent(id)+'/package');download(item,id);setNotice('Сохранённый пакет скачан.')}
  catch(e){setError(e instanceof Error?e.message:'Пакет не скачан.')}
  finally{setBusy(false)}
 }
 async function read(received:File|undefined){
  setFile(null);setError('');if(!received)return;
  try{
   if(received.size>1_000_000)throw new Error('Журнал должен быть меньше 1 МБ.');
   const data=JSON.parse(await received.text());
   if(!data||typeof data.seal!=='object'||!data.seal||!Array.isArray(data.journal))throw new Error('В файле нужны журнал и подпись закрытия.');
   setFile({journal:data.journal,seal:data.seal});
  }catch(e){setError(e instanceof Error?e.message:'Файл журнала не читается.')}
 }
 async function reconcile(event:FormEvent<HTMLFormElement>){
  event.preventDefault();if(!active||!file||busy)return;
  setBusy(true);setError('');setNotice('');
  try{
   const result=await apiPatch<{issued:number;released:number}>(root+'/'+encodeURIComponent(active)+'/close',file);
   setNotice('Журнал принят. Выдано: '+result.issued+'. Возвращено в онлайн-выдачу: '+result.released+'.');
   setFile(null);setActive('');batches.retry();options.retry();
  }catch(e){setError(e instanceof Error?e.message:'Сверка не завершена.')}
  finally{setBusy(false)}
 }
 return <section className="usd-market-returns" aria-label="Репетиция автономной выдачи">
  <h2>Репетиция автономной выдачи</h2>
  <p>Только тестовые заказы. После передачи их нельзя выдать онлайн до приёма полного подписанного журнала. Окончание смены не освобождает заказ автоматически.</p>
  {stage&&<p>Тестовый этап: <strong>{stage.name}</strong></p>}
  {notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}
  {(options.failed||batches.failed)&&<p role="alert">Смены или заказы не загрузились.{' '}
   <button className="secondary-button" onClick={()=>{options.retry();batches.retry()}}>Повторить</button></p>}
  <form className="usd-market-admin-form" aria-label="Пакет тестового терминала" onSubmit={event=>void allocate(event)}>
   <div className="form-grid-2">
    <label>Точка этапа<select value={point} required disabled={busy} onChange={event=>{setPoint(event.target.value);setChosen([]);reset()}}>
     <option value="">Выберите точку</option>
     {points.filter(value=>value.isActive).map(value=><option key={value.id} value={value.id}>{value.name}</option>)}
    </select></label>
    <label>Окончание смены по вашему времени<input type="datetime-local" value={end} required disabled={busy} onChange={event=>setEnd(event.target.value)}/></label>
    <label>Имя терминала<input value={terminal} maxLength={128} placeholder="Например, venue-1" required disabled={busy} onChange={event=>setTerminal(event.target.value)}/></label>
    <label>Открытый ключ тестового терминала<textarea maxLength={1024} rows={3} value={key} required disabled={busy} onChange={event=>setKey(event.target.value)}/></label>
   </div>
   {options.loading&&<p role="status">Загружаем заказы…</p>}
   {point&&options.data?.items.length===0&&<p>Оплаченных тестовых заказов на этой точке нет.</p>}
   {Boolean(options.data?.items.length)&&<fieldset><legend>Заказы для передачи терминалу</legend>
    {options.data?.items.map(order=><label key={order.id} className="usd-market-check">
     <input type="checkbox" checked={chosen.includes(order.id)} disabled={busy} onChange={event=>setChosen(current=>
      event.target.checked?[...current,order.id]:current.filter(id=>id!==order.id))}/>
     №{order.id.slice(0,8)} · {order.lines.map(row=>row.title+' '+row.variant+' × '+row.quantity).join(', ')}
    </label>)}
   </fieldset>}
   <button type="submit" className="primary-button" disabled={!valid||busy||options.loading}>Скачать пакет и закрепить заказы</button>
  </form>
  <div className="usd-market-admin-list">{batches.data?.items.map(batch=><article key={batch.id}>
   <small>{batch.warehouse.name} · №{batch.id.slice(0,8)}</small>
   <h3>{batch.closedAt?'Смена сверена':'У тестового терминала'}</h3>
   <p>{batch.orders.length} заказов · окончание {marketTime(batch.expiresAt)}</p>
   <div className="garage-journal-actions">
    <button className="secondary-button" type="button" disabled={busy} onClick={()=>void saved(batch.id)}>Скачать сохранённый пакет</button>
    {!batch.closedAt&&<button className="secondary-button" type="button" disabled={busy} onClick={()=>{reset();setActive(batch.id)}}>Принять журнал</button>}
   </div>
   {active===batch.id&&<form className="usd-market-admin-form" aria-label="Импорт подписанного журнала" onSubmit={event=>void reconcile(event)}>
    <label>Журнал с подписью закрытия<input type="file" accept=".json,application/json" disabled={busy}
     onChange={event=>void read(event.target.files?.[0])}/></label>
    <button className="primary-button" type="submit" disabled={!file||busy}>Подтвердить сверку журнала</button>
   </form>}
  </article>)}</div>
  {(page>0||batches.data?.hasMore)&&<nav className="garage-journal-actions" aria-label="Страницы локальных смен">
   <button className="secondary-button" disabled={!page||busy} onClick={()=>{reset();setPage(n=>n-1)}}>Назад</button>
   <button className="secondary-button" disabled={!batches.data?.hasMore||busy} onClick={()=>{reset();setPage(n=>n+1)}}>Дальше</button>
  </nav>}
 </section>;
}
