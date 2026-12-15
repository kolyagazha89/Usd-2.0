import {useId} from 'react';

type Parcel={skuCode:string;weightGrams:number|null;lengthCm:number|null;widthCm:number|null;heightCm:number|null};
type Setup={originCityCode:number|null;packages:Parcel[];cdekTariffCode?:number|null;cdekEduPoint?:{cityCode:number|null;pointCode:string}|null};
const emptyParcel=():Parcel=>({skuCode:'',weightGrams:null,lengthCm:null,widthCm:null,heightCm:null});
const dimensions=[
 ['weightGrams','Вес с упаковкой, г',30000],
 ['lengthCm','Длина, см',150],['widthCm','Ширина, см',150],['heightCm','Высота, см',150],
] as const;
const numberValue=(input:HTMLInputElement)=>input.value===''?null:input.valueAsNumber;

export default function MarketDeliverySettings({value,onChange}:{value?:Setup|null;onChange:(value:Setup|null)=>void}){
 const hint=useId();
 return <fieldset aria-describedby={hint}>
  <legend>Доставка в пункт выдачи</legend>
  <p className="settings-help" id={hint}>Приём заказов на доставку выключен. Здесь можно заранее сохранить город отправления и размеры уже упакованного товара. Один товар — одна посылка; без указанной упаковки тариф не рассчитывается.</p>
  {!value?<button type="button" className="secondary-button compact" onClick={()=>onChange({originCityCode:null,packages:[emptyParcel()]})}>
   Настроить отправление
  </button>:<>
   <div className="settings-form-grid">
    <label>Код города отправления<input type="number" inputMode="numeric" min={1} max={2147483647} step={1} required
     value={value.originCityCode??''} onChange={event=>onChange({...value,originCityCode:numberValue(event.currentTarget)})}/>
     <small className="field-help">Код города из справочника перевозчика, не почтовый индекс.</small>
    </label>
    <label>Код тарифа СДЭК для ПВЗ<input type="number" inputMode="numeric" min={1} max={2147483647} step={1} required={Boolean(value.cdekEduPoint)}
     value={value.cdekTariffCode??''} onChange={event=>onChange({...value,cdekTariffCode:numberValue(event.currentTarget)})}/>
     <small className="field-help">Необязательно. Укажите код согласованного тарифа. Сохранение не подключает СДЭК.</small>
    </label>
   </div>
   <fieldset className="settings-form-grid">
    <legend>Учебный расчёт СДЭК</legend>
    <label className="settings-check"><span className="field-label">Подготовить учебный пункт выдачи</span>
     <span className="setting-toggle-line"><input type="checkbox" checked={Boolean(value.cdekEduPoint)}
      onChange={event=>onChange({...value,cdekEduPoint:event.target.checked?{cityCode:null,pointCode:''}:null})}/>
     <b>{value.cdekEduPoint?'В черновике':'Не задан'}</b></span></label>
    {value.cdekEduPoint&&<>
     <label>Код города учебного ПВЗ<input type="number" inputMode="numeric" min={1} max={2147483647} step={1} required
      value={value.cdekEduPoint.cityCode??''}
      onChange={event=>onChange({...value,cdekEduPoint:{cityCode:numberValue(event.currentTarget),pointCode:value.cdekEduPoint!.pointCode}})}/></label>
     <label>Код учебного ПВЗ<input pattern="[A-Z0-9][A-Z0-9\-]{0,63}" maxLength={64} required value={value.cdekEduPoint.pointCode}
      onChange={event=>onChange({...value,cdekEduPoint:{cityCode:value.cdekEduPoint!.cityCode,pointCode:event.target.value.toUpperCase()}})}/></label>
     <small className="field-help">Для учебного расчёта нужен код тарифа выше. Сохранение не включает доставку для покупателей.</small>
    </>}
   </fieldset>
   {value.packages.map((parcel,index)=>{
    const edit=(patch:Partial<Parcel>)=>onChange({...value,packages:value.packages.map((item,i)=>i===index?{...item,...patch}:item)});
    return <fieldset key={index} className="settings-form-grid">
     <legend>Упаковка для артикула {index+1}</legend>
     <label>Артикул из каталога<input required maxLength={64} value={parcel.skuCode}
      onChange={event=>edit({skuCode:event.target.value})}/></label>
     {dimensions.map(([field,label,max])=><label key={field}>{label}<input type="number" inputMode="numeric" min={1} max={max} step={1}
      value={parcel[field]??''} required onChange={event=>edit({[field]:numberValue(event.currentTarget)})}/></label>)}
     {value.packages.length>1&&<div><button type="button" className="secondary-button compact" aria-label={'Убрать упаковку '+(index+1)}
      onClick={()=>onChange({...value,packages:value.packages.filter((_,i)=>i!==index)})}>Убрать упаковку</button></div>}
    </fieldset>;
   })}
   <div className="settings-save-actions">
    <button type="button" className="secondary-button compact" disabled={value.packages.length>=100}
     onClick={()=>onChange({...value,packages:[...value.packages,emptyParcel()]})}>Добавить артикул</button>
    <button type="button" className="secondary-button compact" onClick={()=>onChange(null)}>Очистить настройки доставки</button>
   </div>
  </>}
 </fieldset>;
}
