import {useId} from 'react';
import {usePublicResource} from '../public/use-public-resource';

type Pickup={stageId:string;warehouseId:string};
type StageOption={id:string;name:string;city:string;date:string;sandboxEligible?:boolean};
type Options={stages:StageOption[];warehouses:{id:string;name:string}[]};
type Props={
 value?:Pickup|null;
 savedPickup?:Pickup|null;
 marketEnabled?:boolean;
 paused?:boolean;
 onChange:(value:Pickup|null)=>void;
};
const endpoint='/market/admin/event-pickup-options';
const date=new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium',timeZone:'UTC'});

function availability(value:Pickup,stages:StageOption[],places:Options['warehouses'],{marketEnabled,paused}:Props){
 if(marketEnabled===false)return 'USD Market отключён. Покупатели не видят витрину.';
 if(paused)return 'Витрина на паузе. Новые заказы недоступны.';
 if(!value.stageId||!value.warehouseId){
  return stages.length&&places.length?'Выберите этап и точку выдачи.':'Нужны опубликованный этап и активная точка выдачи.';
 }
 const stage=stages.find(row=>row.id===value.stageId);
 // The option lists are bounded. Absence does not prove a removal or cancellation.
 if(!stage)return 'Выбранного этапа нет в списке. Доступность не проверена.';
 if(!places.some(row=>row.id===value.warehouseId))return 'Выбранной точки нет в списке. Доступность не проверена.';
 if(marketEnabled!==true||paused!==false||typeof stage.sandboxEligible!=='boolean')return 'Доступность этапа в корзине не проверена.';
 if(!stage.sandboxEligible){
  const alternative=stages.find(row=>row.sandboxEligible===true);
  return alternative
   ?'В корзине этот этап не появится. Для тестовой выдачи выберите «'+alternative.name+'».'
   :'На этом этапе тестовая выдача недоступна. В корзине он не появится.';
 }
 return 'Этап подходит для тестовой выдачи. В выбранной точке должны быть все товары из корзины.';
}

export default function MarketEventPickupSettings(props:Props){
 const {value,savedPickup,onChange}=props;
 const options=usePublicResource<Options>(value?endpoint:'');
 const hint=useId();
 const status=useId();
 const stages=Array.isArray(options.data?.stages)?options.data.stages:[];
 const places=Array.isArray(options.data?.warehouses)?options.data.warehouses:[];
 const hasPoint=places.some(row=>row.id===value?.warehouseId);
 return <fieldset className="settings-form-grid" aria-describedby={hint}>
  <legend>Получение мерча на этапе</legend>
  <label><span className="setting-toggle-line" style={{minHeight:44}}><input type="checkbox" checked={Boolean(value)}
   onChange={event=>onChange(event.target.checked?(savedPickup??{stageId:'',warehouseId:''}):null)}/>
   Предлагать выдачу на этапе</span></label>
  <small id={hint} className="field-help">Только для тестовых заказов. В оплаченных заказах этап не изменится.</small>
  {value&&<>
   <label>Этап выдачи<select required aria-describedby={status} value={value.stageId} onChange={event=>onChange({...value,stageId:event.target.value})}>
    <option value="">Выберите этап</option>
    {value.stageId&&!stages.some(row=>row.id===value.stageId)&&<option value={value.stageId}>Ранее выбранный этап</option>}
    {stages.map(row=><option key={row.id} value={row.id}>{[row.name,row.city,Number.isFinite(Date.parse(row.date))?date.format(new Date(row.date)):''].filter(Boolean).join(' · ')}</option>)}
   </select></label>
   <label>Точка выдачи<select required aria-describedby={status} value={value.warehouseId} onChange={event=>onChange({...value,warehouseId:event.target.value})}>
    <option value="">Выберите точку</option>
    {value.warehouseId&&!hasPoint&&<option value={value.warehouseId}>Ранее выбранная точка</option>}
    {places.map(row=><option key={row.id} value={row.id}>{row.name}</option>)}
   </select></label>
   <div id={status} className="field-help" role={options.failed?'alert':'status'} style={{gridColumn:'1/-1',overflowWrap:'anywhere'}}>
    {options.loading?'Загружаем этапы и точки…':options.failed?
     <>Не удалось загрузить варианты. <button type="button" className="text-button" onClick={options.retry}>Повторить</button></>:
     availability(value,stages,places,props)}
   </div>
  </>}
 </fieldset>;
}
