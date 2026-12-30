import {useEffect,useRef,useState,type FormEvent} from 'react';
import {RefreshCw,Save,Info} from 'lucide-react';
import {apiGet,apiPatchOnce} from '../api';
import {confirmsStageEdit,editBlockerLabels,parseStageDraftEdit,stageEditBody,type StageEditScope,type StageEditProof} from './regional-stage-draft-edit';

type Props={scope:StageEditScope;onRefresh:()=>void;onDenied:()=>void;onBusyChange:(busy:boolean)=>void;onClose:()=>void};
const statusOf=(e:unknown)=>(e as {status?:number}|null)?.status;
const empty={name:'',city:'',calendarDate:''};
const hostLabel=(code:string):string=>{try{return new Intl.DisplayNames(['ru'],{type:'region'}).of(code)||code;}catch{return code;}};
export default function RegionalStageDraftEditPanel({scope,onRefresh,onDenied,onBusyChange,onClose}:Props){
 const endpoint='/competition-contexts/admin/stages/'+encodeURIComponent(scope.stageId)+'/draft-edit';
 const query=new URLSearchParams({seriesCode:scope.seriesCode,seasonId:scope.seasonId,year:String(scope.year),hostCountryCode:scope.hostCountryCode}).toString();
 const [proof,setProof]=useState<StageEditProof|null>(null),[form,setForm]=useState(empty),[reading,setReading]=useState(true),[saving,setSaving]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const live=useRef(false),serial=useRef(0),lock=useRef(false),denied=useRef(false),busyRef=useRef(onBusyChange);busyRef.current=onBusyChange;
 useEffect(()=>{live.current=true;denied.current=false;void read();return()=>{live.current=false;serial.current++;if(lock.current)busyRef.current(false)}},[endpoint,query]);
 const valid=(n:number)=>live.current&&!denied.current&&serial.current===n;
 function deny(){if(!live.current||denied.current)return;denied.current=true;serial.current++;setProof(null);setForm(empty);setReading(false);setNotice('');setError('Недостаточно прав для редактирования этапа.');onDenied();}
 async function read(preserveNotice=false){
  if(!live.current||denied.current)return null;const n=++serial.current;
  setReading(true);setProof(null);setForm(empty);setError('');if(!preserveNotice)setNotice('');
  try{
   const next=parseStageDraftEdit(await apiGet<unknown>(endpoint+'?'+query),scope);
   if(!next)throw Error('Invalid snapshot');
   if(!valid(n))return null;
   setProof(next);if(next.snapshot)setForm({name:next.snapshot.name,city:next.snapshot.city??'',calendarDate:next.snapshot.calendarDate});return next;
  }catch(e){if(valid(n)){if(statusOf(e)===401||statusOf(e)===403)deny();else setError('Не удалось подтвердить точный черновик. Редактирование недоступно.')}return null;}
  finally{if(valid(n))setReading(false);}
 }
 const body=stageEditBody(scope,proof,form);
 async function save(e:FormEvent){
  e.preventDefault();if(!body||reading||lock.current||denied.current)return;
  lock.current=true;setSaving(true);busyRef.current(true);setProof(null);setError('');setNotice('');
  const n=++serial.current;
  try{
   let confirmed=false;
   try{confirmed=confirmsStageEdit(parseStageDraftEdit(await apiPatchOnce<unknown>(endpoint,body),scope),body)}
   catch(error){if(statusOf(error)===401||statusOf(error)===403){if(valid(n))deny();return;}}
   if(!valid(n))return;
   setNotice(confirmed?'Сервер подтвердил сохранение. Сверяем текущую версию.':'Ответ о сохранении не подтверждён. Сверяем данные с сервером без повторной записи.');
   const readSerial=serial.current+1;const latest=await read(true);
   if(valid(readSerial)){
    if(confirmsStageEdit(latest,body))setNotice(confirmed?'Черновик сохранён. Публикация, регистрация и номер не изменены.':'Сервер показывает введённые данные. Повторной записи не было.');
    else if(latest)setNotice(confirmed?'Запись была подтверждена, но текущая версия уже изменилась. Показаны данные сервера.':'Состояние сверено с сервером. Проверьте текущий черновик перед новым изменением.');
    else setNotice('Результат не подтверждён. Обновите черновик перед повторной записью.');
   }
   if(live.current&&!denied.current)onRefresh();
  }finally{lock.current=false;if(live.current){setSaving(false);busyRef.current(false)}}
 }
 return <section className="usd-fee-int-host" aria-label="Редактирование отключённого этапа" aria-busy={reading||saving}>
  <div className="usd-fee-heading"><div><h3>Редактирование черновика этапа</h3><p className="usd-fee-muted">№ {scope.stageNumber} · Серия {scope.seriesCode} · {hostLabel(scope.hostCountryCode)} · {scope.year}. Номер и страна неизменяемы.</p></div><div className="usd-fee-actions"><button type="button" className="secondary-button compact" disabled={saving||reading} onClick={()=>void read()}><RefreshCw size={14} aria-hidden="true"/>Сверить с сервером</button><button type="button" className="secondary-button compact" disabled={saving} onClick={onClose}>Закрыть</button></div></div>
  {reading&&<p role="status" className="usd-fee-muted">Проверяем точную версию и историю черновика…</p>}{saving&&!reading&&<p role="status" className="usd-fee-muted">Сохраняем изменения…</p>}
  {proof?.reasonCode&&<div className="usd-fee-note" role="status"><Info size={17} aria-hidden="true"/><div><strong>Редактирование недоступно</strong><p>{editBlockerLabels[proof.reasonCode]}</p></div></div>}
  {notice&&<p role="status" className="usd-fee-muted">{notice}</p>}{error&&<p role="alert" className="usd-fee-error">{error}</p>}
  {proof?.editable&&<form onSubmit={save}><fieldset className="usd-fee-fields" disabled={saving||reading}><legend className="sr-only">Название, город и гражданская дата этапа</legend>
   <label>Название<input value={form.name} required maxLength={160} onChange={e=>setForm(f=>({...f,name:e.target.value}))}/></label>
   <label>Город (необязательно)<input value={form.city} maxLength={120} onChange={e=>setForm(f=>({...f,city:e.target.value}))}/></label>
   <label>Дата проведения<input type="date" value={form.calendarDate} required min={scope.year+'-01-01'} max={scope.year+'-12-31'} onChange={e=>setForm(f=>({...f,calendarDate:e.target.value}))}/></label>
   </fieldset><button type="submit" className="primary-button" disabled={!body||saving||reading}><Save size={16} aria-hidden="true"/>Сохранить отключённый черновик</button></form>}
 </section>;
}
