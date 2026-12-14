import {useState,type FormEvent} from 'react';
import {apiPatch,apiPost} from '../api';
import {usePublicResource} from '../public/use-public-resource';
import {marketTime} from './market-model';

type Point={id:string;name:string;isActive:boolean};
type Grant={id:string;method:'PICKUP'|'EVENT';expiresAt:string;revokedAt:string|null;warehouse:{name:string};user:{name:string|null;email:string}};
const path='/market/admin/sandbox/issue-grants';

export default function MarketDeskAccess({points}:{points:Point[]}){
 const [email,setEmail]=useState(''),[point,setPoint]=useState(''),[method,setMethod]=useState<'PICKUP'|'EVENT'>('PICKUP');
 const [page,setPage]=useState(0),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const grants=usePublicResource<{items:Grant[];hasMore:boolean;eventAvailable:boolean}>(path+'?page='+page);
 async function grant(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(!email.trim()||!point||busy||method==='EVENT'&&!grants.data?.eventAvailable)return;
  setBusy(true);setError('');setNotice('');
  try{
   await apiPost(path,{email:email.trim(),warehouseId:point,method});
   setNotice('Доступ к тестовой выдаче открыт на 24 часа.');setEmail('');setPage(0);grants.retry();
  }catch(e){setError(e instanceof Error?e.message:'Доступ не выдан.')}
  finally{setBusy(false)}
 }
 async function revoke(item:Grant){
  if(busy)return;
  setBusy(true);setError('');setNotice('');
  try{
   await apiPatch(path+'/'+encodeURIComponent(item.id)+'/revoke',{});
   setNotice('Доступ к тестовой выдаче отозван.');grants.retry();
  }catch(e){setError(e instanceof Error?e.message:'Доступ не отозван.')}
  finally{setBusy(false)}
 }
 return <section className="usd-market-returns" aria-label="Сотрудники тестовой выдачи">
  <h2>Сотрудники выдачи</h2>
  <p>Одна точка и один способ получения на 24 часа. Сотрудник работает на странице USD Market, без доступа к складу, деньгам и спортивной админке.</p>
  <form className="usd-market-admin-form" onSubmit={event=>void grant(event)} aria-label="Выдать доступ сотруднику">
   <div className="form-grid-2">
    <label>Почта аккаунта USD<input type="email" required autoComplete="off" disabled={busy} maxLength={254} value={email} onChange={event=>setEmail(event.target.value)}/></label>
    <label>Точка выдачи<select value={point} required disabled={busy} onChange={event=>setPoint(event.target.value)}>
     <option value="">Выберите точку</option>
     {points.filter(value=>value.isActive).map(value=><option key={value.id} value={value.id}>{value.name}</option>)}
    </select></label>
    <label>Способ получения<select value={method} disabled={busy} onChange={event=>setMethod(event.target.value==='EVENT'?'EVENT':'PICKUP')}>
     <option value="PICKUP">Самовывоз</option>{grants.data?.eventAvailable&&<option value="EVENT">Тестовый этап</option>}
    </select></label>
   </div>
   <button className="primary-button" disabled={!email.trim()||!point||busy}>Открыть доступ на 24 часа</button>
  </form>
  {notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}
  {grants.loading&&!grants.data&&<p role="status">Загружаем доступы…</p>}
  {grants.failed&&<p role="alert">Список доступов недоступен. <button className="secondary-button" onClick={grants.retry}>Повторить</button></p>}
  {grants.data?.items.length===0&&<p>Ни одному сотруднику доступ ещё не выдавался.</p>}
  <div className="usd-market-admin-list">{grants.data?.items.map(item=>{
   const active=!item.revokedAt&&Date.parse(item.expiresAt)>Date.now();
   return <article key={item.id}>
    <h3>{item.user.name||item.user.email}</h3>{item.user.name&&<small>{item.user.email}</small>}
    <p>{item.warehouse.name} · {item.method==='PICKUP'?'Самовывоз':'Тестовый этап'}</p>
    <p>{item.revokedAt?'Отозван':active?'Активен до '+marketTime(item.expiresAt):'Срок истёк'}</p>
    {active&&<button type="button" className="secondary-button" disabled={busy} onClick={()=>void revoke(item)}>Отозвать доступ</button>}
   </article>;
  })}</div>
  {(page>0||grants.data?.hasMore)&&<nav aria-label="Страницы сотрудников выдачи" className="garage-journal-actions">
   <button className="secondary-button" disabled={!page||busy} onClick={()=>setPage(value=>value-1)}>Назад</button>
   <button className="secondary-button" disabled={!grants.data?.hasMore||busy} onClick={()=>setPage(value=>value+1)}>Дальше</button>
  </nav>}
 </section>;
}
