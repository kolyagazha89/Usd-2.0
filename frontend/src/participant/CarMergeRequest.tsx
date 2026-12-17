import { useEffect, useState } from 'react';
import { apiGet, apiPost, listData } from '../api';
import './car-merge-request.css';

type Car = {id:string;brand:string;model:string;registrationNumber?:string|null;isActive?:boolean};
type MergeRequest = {id:string;sourceLabel:string;targetLabel:string;status:'PENDING'|'APPROVED'|'REJECTED';createdAt:string};
const names={PENDING:'На проверке',APPROVED:'Объединено',REJECTED:'Отклонено'};
const label=(car:Car)=>[car.brand,car.model,car.registrationNumber,car.isActive===false?'скрыт':null].filter(Boolean).join(' · ');
export default function CarMergeRequest({onClose}:{onClose:()=>void}){
  const [cars,setCars]=useState<Car[]>([]),[requests,setRequests]=useState<MergeRequest[]>([]);
  const [sourceId,setSourceId]=useState(''),[targetId,setTargetId]=useState('');
  const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const load=async()=>{
    setLoading(true);setError('');
    try{
      const [active,hidden,history]=await Promise.all([
        apiGet('/participants/me/cars'),apiGet('/participants/me/cars?visibility=hidden'),apiGet<MergeRequest[]>('/participants/me/car-merge-requests'),
      ]);
      setCars([...listData<Car>(active),...listData<Car>(hidden).map(c=>({...c,isActive:false}))]);setRequests(history);
    }catch(e){setError(e instanceof Error?e.message:'Не удалось загрузить автомобили и заявки')}
    finally{setLoading(false)}
  };
  useEffect(()=>{void load()},[]);
  const submit=async(e:React.FormEvent)=>{
    e.preventDefault();
    if(busy||!sourceId||!targetId||sourceId===targetId)return;
    setBusy(true);setError('');setNotice('');
    try{
      await apiPost('/participants/me/car-merge-requests',{sourceId,targetId});
      setNotice('Заявка отправлена. До решения администратора автомобили и результаты не изменятся.');
      setSourceId('');setTargetId('');await load();
    }catch(e){setError(e instanceof Error?e.message:'Не удалось отправить заявку')}
    finally{setBusy(false)}
  };
  return <section className="usd-car-merge-request" aria-label="Объединение автомобилей">
    <div className="usd-car-merge-heading"><h3>Объединение автомобилей</h3><button type="button" className="secondary-button compact" disabled={busy} onClick={onClose}>Закрыть</button></div>
    <p>Если в гараже две карточки одной машины, укажите, откуда перенести историю и какую карточку оставить. Администратор проверит заявку. Самостоятельно данные не удаляются.</p>
    {loading&&<p role="status">Загружаем автомобили и заявки…</p>}
    {error&&<p className="form-error" role="alert">{error} <button type="button" className="secondary-button compact" disabled={busy||loading} onClick={()=>void load()}>Повторить загрузку</button></p>}
    {notice&&<p role="status">{notice}</p>}
    {!loading&&cars.length<2&&<p>Для объединения нужны две карточки одной машины, в том числе скрытые.</p>}
    {!loading&&cars.length>=2&&<form className="usd-car-merge-form" onSubmit={submit}>
      <label>Откуда перенести данные<select value={sourceId} required disabled={busy} onChange={e=>{setSourceId(e.target.value);if(e.target.value===targetId)setTargetId('')}}>
        <option value="">Выберите старую карточку</option>{cars.map(car=><option key={car.id} value={car.id}>{label(car)}</option>)}
      </select></label>
      <label>Какой автомобиль оставить<select value={targetId} required disabled={busy||!sourceId} onChange={e=>setTargetId(e.target.value)}>
        <option value="">Выберите действующую карточку</option>{cars.filter(car=>car.id!==sourceId&&car.isActive!==false).map(car=><option key={car.id} value={car.id}>{label(car)}</option>)}
      </select></label>
      <p className="usd-car-merge-hint">При одобрении все связанные данные будут перенесены в выбранную действующую карточку, а старая карточка будет удалена. Фотография действующей машины сохранится.</p>
      <button type="submit" className="primary-button" disabled={busy||!sourceId||!targetId||sourceId===targetId}>{busy?'Отправляем…':'Отправить на проверку'}</button>
    </form>}
    {requests.length>0&&<div className="usd-car-merge-history"><h4>Мои заявки</h4>{requests.map(r=><article key={r.id}>
      <strong>{r.sourceLabel} → {r.targetLabel}</strong><span>{names[r.status]}</span><small>{new Date(r.createdAt).toLocaleDateString('ru-RU')}</small>
    </article>)}</div>}
  </section>;
}
