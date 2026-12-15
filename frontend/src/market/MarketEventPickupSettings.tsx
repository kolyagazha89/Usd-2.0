import {useId} from 'react';
import {usePublicResource} from '../public/use-public-resource';

type Pickup={stageId:string;warehouseId:string};
type Options={stages:{id:string;name:string;city:string;date:string}[];warehouses:{id:string;name:string}[]};
const endpoint='/market/admin/event-pickup-options';
const date=new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium',timeZone:'UTC'});

export default function MarketEventPickupSettings({value,onChange}:{value?:Pickup|null;onChange:(value:Pickup|null)=>void}){
 const options=usePublicResource<Options>(value?endpoint:'');
 const hint=useId();
 const stages=Array.isArray(options.data?.stages)?options.data.stages:[];
 const places=Array.isArray(options.data?.warehouses)?options.data.warehouses:[];
 return <fieldset className="settings-form-grid" aria-describedby={hint}>
  <legend>Получение мерча на этапе</legend>
  <label className="settings-check"><span className="field-label">Предлагать выдачу на этапе</span>
   <span className="setting-toggle-line"><input type="checkbox" checked={Boolean(value)}
    onChange={event=>onChange(event.target.checked?{stageId:'',warehouseId:''}:null)}/>
    <b>{value?'Включено':'Выключено'}</b></span></label>
  {value&&<>
   <label>Этап выдачи<select required value={value.stageId} onChange={event=>onChange({...value,stageId:event.target.value})}>
    <option value="">Выберите этап</option>
    {value.stageId&&!stages.some(row=>row.id===value.stageId)&&<option value={value.stageId}>Ранее выбранный этап</option>}
    {stages.map(row=><option key={row.id} value={row.id}>{[row.name,row.city,Number.isFinite(Date.parse(row.date))?date.format(new Date(row.date)):''].filter(Boolean).join(' · ')}</option>)}
   </select></label>
   <label>Точка выдачи<select required value={value.warehouseId} onChange={event=>onChange({...value,warehouseId:event.target.value})}>
    <option value="">Выберите точку</option>
    {value.warehouseId&&!places.some(row=>row.id===value.warehouseId)&&<option value={value.warehouseId}>Ранее выбранная точка</option>}
    {places.map(row=><option key={row.id} value={row.id}>{row.name}</option>)}
   </select></label>
   {options.loading&&!options.data&&<p role="status">Загружаем этапы и точки…</p>}
   {options.failed&&<p role="alert">Не удалось загрузить варианты. <button type="button" className="text-button" onClick={options.retry}>Повторить</button></p>}
   {options.data&&(!stages.length||!places.length)&&<p className="field-help">Нужны опубликованный этап и активная точка выдачи USD Market.</p>}
  </>}
  <small id={hint} className="field-help">Доступно только для тестового оформления и выбранной точки. Ранее оплаченные тестовые заказы сохраняют свой этап.</small>
 </fieldset>;
}
