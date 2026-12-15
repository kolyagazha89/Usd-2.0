import './studios.css';
import {StudioLinkField} from './StudioLinkField';
import {freshStudioProfile,type StudioProfile} from './studio-model';

export function StudioEditorial({value,onChange}:{value:StudioProfile|null;onChange:(value:StudioProfile|null)=>void}){
 return <section aria-label="Карточка студии USD Pro">
  <h3>USD Pro</h3>
  <label className="checkbox-row"><input type="checkbox" checked={Boolean(value)} onChange={event=>onChange(event.target.checked?freshStudioProfile():null)}/>
   Заполнить карточку для каталога USD Pro</label>
  {value&&<div className="form-grid-2">
   <label>Город студии<input value={value.city} maxLength={80} required onChange={event=>onChange({...value,city:event.target.value})}/></label>
   <div className="usd-studio-field">
    <label>Когда проверили ссылку для связи<input type="date" value={value.verifiedOn} required aria-describedby="studio-editor-date-hint"
     onChange={event=>onChange({...value,verifiedOn:event.target.value})}/></label>
    <small id="studio-editor-date-hint">Укажите дату, когда убедились, что по ссылке можно связаться со студией.</small>
   </div>
   <div className="usd-studio-field">
    <label>Услуги студии<input maxLength={530} value={value.services.join(';')} aria-describedby="studio-editor-services-hint" required
     onChange={event=>onChange({...value,services:event.target.value.split(';')})}/></label>
    <small id="studio-editor-services-hint">До 8 разных услуг через точку с запятой. Например: установка автозвука; настройка DSP.</small>
   </div>
   <StudioLinkField kind="contact" value={value.contactUrl} onChange={contactUrl=>onChange({...value,contactUrl})}/>
   <StudioLinkField kind="portfolio" value={value.portfolioUrl??''} onChange={portfolioUrl=>onChange({...value,portfolioUrl})}/>
  </div>}
  {value&&<p className="form-hint">Карточка появится на сайте только после публикации. Заполнение полей её не публикует.</p>}
 </section>;
}
