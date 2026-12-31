import {useEffect,useRef,useState} from 'react';
import {apiGet,apiPatchOnce} from '../api';
import {athleteCountryFlag,athleteCountryLabel,countryChangePayload,type AthleteCountry} from '../public/athlete-country-model';
import AthleteCountryBadge from '../public/AthleteCountryBadge';
import './athlete-country-editor.css';

type State={enabled:true;participantId:string;countries:AthleteCountry[];representation:AthleteCountry|null;revision:string|null;publicationVersion:string|null;canPublish:boolean;publish:boolean;publicVisible:boolean};
const route='/participants/me/represented-country';
function readState(value:unknown,participantId:string):State|false{
 if(!value||typeof value!=='object')throw new Error('invalid');
 const r=value as Record<string,unknown>;
 if(r.enabled===false)return false;
 if(r.enabled!==true||r.participantId!==participantId||!Array.isArray(r.countries)||
   (r.revision!==null&&typeof r.revision!=='string')||
   (r.publicationVersion!==null&&typeof r.publicationVersion!=='string')||
   typeof r.publish!=='boolean'||typeof r.publicVisible!=='boolean'||typeof r.canPublish!=='boolean')throw new Error('scope');
 const countries=r.countries.map(athleteCountryLabel);
 if(countries.some(country=>country===null)||new Set(countries.map(country=>country!.code)).size!==countries.length)throw new Error('invalid');
 const representation=athleteCountryLabel(r.representation);
 if(r.representation!==null&&!representation||representation&&!countries.some(c=>c?.code===representation.code))throw new Error('invalid');
 return {...r,countries:countries as AthleteCountry[],representation} as State;
}

export default function AthleteCountryEditor({participantId,onSaved}:{participantId:string;onSaved:(country:AthleteCountry|null)=>void}){
 const [state,setState]=useState<State|false|null>(null),[code,setCode]=useState(''),[publish,setPublish]=useState(false);
 const [loadError,setLoadError]=useState(false),[message,setMessage]=useState(''),[saving,setSaving]=useState(false),[recoveryNeeded,setRecoveryNeeded]=useState(false),[retry,setRetry]=useState(0);
 const live=useRef(false),pending=useRef(false);
 useEffect(()=>{
  live.current=true;
  return ()=>{live.current=false};
 },[]);
 const apply=(value:unknown)=>{
  const next=readState(value,participantId);setState(next);
  setCode(next?next.representation?.code??'':'');setPublish(next?next.publish:false);return next;
 };
 useEffect(()=>{
  let active=true;setLoadError(false);setState(null);setCode('');setPublish(false);setMessage('');setRecoveryNeeded(false);
  void apiGet<unknown>(route).then(value=>{if(active)apply(value)}).catch(()=>{if(active)setLoadError(true)});
  return ()=>{active=false};
 },[participantId,retry]);
 const save=async()=>{
  if(!state||pending.current||recoveryNeeded||(publish&&!state.canPublish))return;
  pending.current=true;setSaving(true);setMessage('');
  try{
   const next=await apiPatchOnce<unknown>(route,countryChangePayload(code,publish,state.revision,state.publicationVersion));
   if(!live.current)return;
   const saved=apply(next);if(!saved)throw new Error('disabled');
   setMessage('Страна представительства сохранена.');window.dispatchEvent(new Event('usd:athlete-country-changed'));onSaved(saved.representation);
  }catch{
   if(live.current){setRecoveryNeeded(true);setMessage('Не удалось подтвердить сохранение. Обновите данные перед повтором.');}
  }finally{pending.current=false;if(live.current)setSaving(false)}
 };
 if(state===false)return null;
 if(!state)return <section className="participant-section athlete-country-editor" aria-label="Страна представительства">
  <h2>Страна представительства</h2>{loadError?<><p role="alert">Не удалось загрузить настройку.</p><button className="secondary-button" type="button" onClick={()=>setRetry(x=>x+1)}>Повторить</button></>:<p aria-live="polite">Загрузка настройки…</p>}
 </section>;
 const selected=state.countries.find(country=>country.code===code),changed=code!==(state.representation?.code??'')||publish!==state.publish;
 return <section className="participant-section athlete-country-editor" aria-label="Страна представительства">
  <div className="participant-section-head"><div><span className="eyebrow">СПОРТИВНЫЙ ПАСПОРТ USD</span><h2>Страна представительства</h2><p>Укажите страну, которую представляете на соревнованиях. Это не гражданство и не страна проведения этапа.</p></div></div>
  <AthleteCountryBadge value={state.representation} personal/>
  <div className="ath-country-editor-fields">
   <label>Страна<select value={code} disabled={saving} onChange={event=>{setCode(event.target.value);setPublish(false);setMessage('')}}>
    <option value="">Не указана</option>
    {state.countries.map(country=><option key={country.code} value={country.code}>{athleteCountryFlag(country.code)} {country.name}</option>)}
   </select></label>
   {selected&&<label className="ath-country-optin"><input type="checkbox" checked={publish} disabled={saving||(!state.canPublish&&!publish)}
     onChange={event=>{setPublish(event.target.checked);setMessage('')}}/><span>Разрешаю публиковать страну в общедоступном спортивном паспорте и карточке USD ID.</span></label>}
   {!state.canPublish&&<p className="ath-country-help">Для публикации нужен открытый профиль и действующее согласие совершеннолетнего владельца. Сохранить страну для себя можно отдельно.</p>}
   {state.representation&&<p className="ath-country-help">{state.publicVisible?'Страна сейчас видна в публичном паспорте.':'Страна сейчас не видна в публичном паспорте.'}</p>}
  </div>
  <div className="participant-form-actions"><button type="button" className="primary-button" disabled={!changed||saving||recoveryNeeded||(publish&&!state.canPublish)} onClick={()=>void save()}>{saving?'Сохраняем…':'Сохранить страну'}</button>
   <button type="button" className="secondary-button" disabled={saving} onClick={()=>setRetry(x=>x+1)}>Обновить</button></div>
  {message&&<p role="status">{message}</p>}
 </section>;
}
