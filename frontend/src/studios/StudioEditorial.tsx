import {freshStudioProfile,type StudioProfile} from './studio-model';

export function StudioEditorial({value,onChange}:{value:StudioProfile|null;onChange:(value:StudioProfile|null)=>void}){
 return <section aria-label="Карточка студии USD Pro">
  <h3>USD Pro</h3>
  <label className="checkbox-row"><input type="checkbox" checked={Boolean(value)} onChange={event=>onChange(event.target.checked?freshStudioProfile():null)}/>
   Добавить карточку в каталог студий</label>
  {value&&<div className="form-grid-2">
   <label>Город студии<input value={value.city} maxLength={80} onChange={event=>onChange({...value,city:event.target.value})}/></label>
   <label>Дата проверки контакта<input type="date" value={value.verifiedOn} onChange={event=>onChange({...value,verifiedOn:event.target.value})}/></label>
   <label>Услуги через точку с запятой<input maxLength={530} value={value.services.join(';')} placeholder="Установка;Настройка"
    onChange={event=>onChange({...value,services:event.target.value.split(';')})}/></label>
   <label>Контакт студии (HTTPS)<input type="url" maxLength={500} value={value.contactUrl} onChange={event=>onChange({...value,contactUrl:event.target.value})}/></label>
   <label>Портфолио (HTTPS)<input type="url" maxLength={500} value={value.portfolioUrl??''} onChange={event=>onChange({...value,portfolioUrl:event.target.value})}/></label>
  </div>}
  {value&&<p className="form-hint">Укажи рабочий публичный контакт. Пока партнёр в черновике, карточка в каталоге не видна.</p>}
 </section>;
}
