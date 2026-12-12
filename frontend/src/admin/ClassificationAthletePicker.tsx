import {useEffect,useId,useState} from 'react';
import {usePublicResource} from '../public/use-public-resource';

export type ClassificationAthlete={id:string;firstName:string;lastName:string;middleName?:string|null;city?:string|null;team?:string|null};
export const athletePickerLabel=(person:ClassificationAthlete)=>[person.lastName,person.firstName,person.middleName].filter(Boolean).join(' ');

export default function ClassificationAthletePicker({index,selected,unavailable,busy,onChange}:{
 index:number;selected:ClassificationAthlete|null;unavailable:string[];busy:boolean;onChange:(person:ClassificationAthlete|null)=>void;
}){
 const field=useId();
 const [value,setValue]=useState(''),[query,setQuery]=useState('');
 useEffect(()=>{
  if(selected)return;
  const timer=window.setTimeout(()=>setQuery(value.trim()),230);
  return()=>window.clearTimeout(timer);
 },[value,selected]);
 const result=usePublicResource<{participants:ClassificationAthlete[]}>(!selected&&query.length>=2?'/admin/search?q='+encodeURIComponent(query):'');
 const options=(result.data?.participants??[]).slice(0,8);
 return <section className="usd-sport-recap" aria-label={(index+1)+'-е место'}>
  {selected?<div className="external-achievements__actions"><strong>{index+1}-е место · {athletePickerLabel(selected)}</strong>
   <button type="button" className="secondary-button" disabled={busy} onClick={()=>{setValue('');setQuery('');onChange(null);}}>Заменить</button>
  </div>:<>
   <label htmlFor={field}>{index+1}-е место · {index===0?'спортсмен':'необязательно'}</label>
   <input id={field} type="search" placeholder="Фамилия, имя или USD ID" autoComplete="off" maxLength={120} value={value}
    disabled={busy} onChange={event=>setValue(event.target.value)} onKeyDown={event=>{if(event.key==='Enter')event.preventDefault();}}/>
   {query===value.trim()&&query.length>=2&&<>
    {result.loading&&<p role="status">Ищем спортсменов…</p>}
    {result.failed&&<p role="alert">Поиск не загрузился. <button className="secondary-button" type="button" onClick={result.retry}>Повторить</button></p>}
    {!result.loading&&!result.failed&&result.data&&!options.length&&<p role="status">Совпадений нет.</p>}
    {options.length>0&&<div className="usd-sport-picker-results">{options.map(person=><button type="button" key={person.id} disabled={busy||unavailable.includes(person.id)}
      className="secondary-button" onClick={()=>onChange(person)}><strong>{athletePickerLabel(person)}</strong>
      <span>{[person.city,person.team].filter(Boolean).join(' · ')||'Профиль USD'}</span>
    </button>)}</div>}
   </>}
  </>}
 </section>;
}
