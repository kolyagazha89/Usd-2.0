import {useId} from 'react';
import './market-event-pickup-settings.css';
import {usePublicResource} from '../public/use-public-resource';

type Pickup={stageId:string;warehouseId:string};
type Options={stages:{id:string;name:string;city:string;date:string}[];warehouses:{id:string;name:string}[]};
const endpoint='/market/admin/event-pickup-options';
const date=new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium',timeZone:'UTC'});
const blank=():Pickup=>({stageId:'',warehouseId:''});
const maxStages=20;
const details=(stage:Options['stages'][number])=>[stage.city,
 Number.isFinite(Date.parse(stage.date))?date.format(new Date(stage.date)):'',
].filter(Boolean).join(' · ');


export default function MarketEventPickupSettings({value,onChange}:{value?:Pickup[];onChange:(value:Pickup[])=>void}){
 const rows=value??[];
 const enabled=rows.length>0;
 const options=usePublicResource<Options>(enabled?endpoint:'');
 const hint=useId();
 const stages=Array.isArray(options.data?.stages)?options.data.stages:[];
 const places=Array.isArray(options.data?.warehouses)?options.data.warehouses:[];
 const selected=new Set(rows.map(row=>row.stageId).filter(Boolean));
 const canAdd=rows.length<maxStages&&rows.every(row=>row.stageId&&row.warehouseId)&&stages.some(stage=>!selected.has(stage.id));
 const update=(index:number,patch:Partial<Pickup>)=>onChange(rows.map((row,i)=>i===index?{...row,...patch}:row));
 return <fieldset className="settings-form-grid market-event-pickup" aria-describedby={hint}>
  <legend>Получение мерча на этапе</legend>
  <label className="settings-check"><span className="field-label">Предлагать выдачу на этапе</span>
   <span className="setting-toggle-line"><input type="checkbox" checked={enabled}
    onChange={event=>onChange(event.target.checked?[blank()]:[])}/>
    <b>{enabled?'Включено':'Выключено'}</b></span></label>
  {enabled&&<>
   {options.loading&&!options.data&&<p role="status">Загружаем этапы и точки…</p>}
   {options.failed&&<p role="alert">Не удалось загрузить варианты. <button type="button" className="text-button" onClick={options.retry}>Повторить</button></p>}
   {options.data&&(!stages.length||!places.length)&&<p className="field-help">Нужны опубликованный этап и активная точка выдачи USD Market.</p>}
   {rows.map((row,index)=>{
    const prefix=index?' № '+(index+1):'';
    const stage=stages.find(stage=>stage.id===row.stageId);
    const missingStage=row.stageId&&!stage;
    const missingPoint=row.warehouseId&&!places.some(point=>point.id===row.warehouseId);
    const stale=options.data&&(missingStage||missingPoint);
    return <div key={index} className="settings-form-grid market-event-pickup-row">
     <div>
      <label>Этап выдачи{prefix}<select required value={row.stageId} onChange={event=>update(index,{stageId:event.target.value})}>
       <option value="">Выберите этап</option>
       {missingStage&&<option value={row.stageId}>{options.data?'Этап недоступен':'Ранее выбранный этап'}</option>}
       {stages.filter(item=>item.id===row.stageId||!selected.has(item.id)).map(item=>
        <option key={item.id} value={item.id}>{[item.name,details(item)].filter(Boolean).join(' · ')}</option>)}
      </select></label>
      {stage&&details(stage)&&<small className="field-help">{details(stage)}</small>}
     </div>
     <label>Точка выдачи{prefix}<select required value={row.warehouseId} onChange={event=>update(index,{warehouseId:event.target.value})}>
      <option value="">Выберите точку</option>
      {missingPoint&&<option value={row.warehouseId}>{options.data?'Точка недоступна':'Ранее выбранная точка'}</option>}
      {places.map(point=><option key={point.id} value={point.id}>{point.name}</option>)}
     </select></label>
     {stale&&<p className="field-help">Покупатели не увидят эту выдачу. Укажите доступные этап и точку или удалите строку.</p>}
     <div><button type="button" className="text-button" aria-label={'Убрать этап '+(index+1)} onClick={()=>onChange(rows.filter((_,i)=>i!==index))}>Убрать этап</button></div>
    </div>;
   })}
   <div><button type="button" className="text-button" disabled={!canAdd} onClick={()=>onChange([...rows,blank()])}>Добавить этап</button>
    {rows.length===maxStages&&<small className="field-help">В списке может быть до {maxStages} этапов.</small>}</div>
  </>}
  <small id={hint} className="field-help">Для каждого этапа укажите точку выдачи с остатком товара. Покупатель увидит только разрешённые этапы, где товар есть в наличии. Ранее оформленные заказы сохраняют свой этап.</small>
 </fieldset>;
}
