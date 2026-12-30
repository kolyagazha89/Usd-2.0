import {useEffect,useRef,useState,type FormEvent} from 'react';
import {RefreshCw,Plus,Info} from 'lucide-react';
import {apiGet,apiPostOnce} from '../api';
import {draftBlockerLabels,isDraftReceipt,parseDraftReadiness,seasonDraftBody,stageDraftBody,type DraftScope} from './regional-draft-readiness';

export default function RegionalDraftCreationPanel({scope,onRefresh}:{scope:DraftScope;onRefresh:()=>void}){
 const [snapshot,setSnapshot]=useState<ReturnType<typeof parseDraftReadiness>>(null);
 const [checking,setChecking]=useState(false),[saving,setSaving]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [name,setName]=useState(''),[city,setCity]=useState(''),[date,setDate]=useState('');
 const live=useRef(false),lock=useRef(false);
 useEffect(()=>{live.current=true;return()=>{live.current=false}},[]);
 const isStage=scope.kind==='STAGE';
 const sampleUuid='00000000-0000-4000-8000-000000000000';
 const valid=isStage?!!stageDraftBody(scope,{name,city,date},sampleUuid):!!seasonDraftBody(scope,name);
 async function check(){
  if(lock.current)return;
  lock.current=true;setChecking(true);setSnapshot(null);setError('');setNotice('');
  try{
   const query=new URLSearchParams({kind:scope.kind,seriesCode:scope.seriesCode,year:String(scope.year)});
   if(isStage&&scope.seasonId)query.set('seasonId',scope.seasonId);
   const raw=await apiGet<unknown>('/competition-contexts/admin/draft-creation/readiness?'+query.toString());
   const parsed=parseDraftReadiness(raw,scope);
   if(live.current){setSnapshot(parsed);if(!parsed)setError('Сервер не подтвердил точный контекст. Создание недоступно.')}
  }catch{if(live.current)setError('Не удалось получить подтверждение готовности от сервера. Создание недоступно.')}
  finally{lock.current=false;if(live.current)setChecking(false);}
 }
 async function save(e:FormEvent){
  e.preventDefault();if(!snapshot?.ready||!valid||lock.current)return;
  lock.current=true;setSaving(true);setSnapshot(null);setError('');setNotice('');
  try{
   const body=isStage?stageDraftBody(scope,{name,city,date},crypto.randomUUID()):seasonDraftBody(scope,name);
   if(!body)throw Error('Invalid draft');
   const raw=await apiPostOnce<unknown>('/competition-contexts/admin/'+(isStage?'stages':'seasons')+'/drafts',body);
   const stage='calendarDate' in body?{city:body.city,date:body.calendarDate}:null;
   if(!isDraftReceipt(raw,scope,body.name,stage))throw Error('Invalid receipt');
   if(live.current){setName('');setCity('');setDate('');setNotice('Отключённый черновик сохранён. Публикация и регистрация не изменены.');}
   if(live.current)onRefresh();
  }catch{
   if(live.current)setError('Сохранение не подтверждено. Черновик мог быть создан. Проверьте обновлённый список и повторите предпроверку, прежде чем создавать снова.');
   if(live.current)onRefresh();
  }finally{lock.current=false;if(live.current)setSaving(false);}
 }
 const title=isStage?'Создание этапа':'Создание сезона';
 return <section className="usd-fee-stage-catalog" aria-label={title}>
  <div className="usd-fee-heading"><div><h3>{title}</h3><p className="usd-fee-muted">{scope.seriesCode} · {scope.countryCode??'Международная серия'} · {scope.year}. Только отключённый черновик; выпуск не изменяется.</p></div>
  <button type="button" className="secondary-button compact" onClick={()=>void check()} disabled={checking||saving}><RefreshCw size={14} aria-hidden="true"/>{checking?'Проверяем…':'Проверить готовность'}</button></div>
  {snapshot&&!snapshot.ready&&<div className="usd-fee-note" role="status"><Info size={18} aria-hidden="true"/><div><strong>Создание недоступно</strong><ul>{snapshot.blockers.map(code=><li key={code}>{draftBlockerLabels[code]}</li>)}</ul></div></div>}
  {snapshot?.ready&&<p role="status">Предпроверка пройдена. При сохранении сервер заново проверит контекст и ограничения.</p>}
  {error&&<p className="usd-fee-error" role="alert">{error}</p>}
  {notice&&<p role="status">{notice}</p>}
  {(snapshot?.ready||saving)&&<form onSubmit={save}><fieldset className="usd-fee-fields" disabled={saving}><legend className="sr-only">Данные отключённого черновика</legend>
   <label>Название<input required maxLength={160} value={name} onChange={e=>setName(e.target.value)}/></label>
   {isStage&&<><label>Город (необязательно)<input maxLength={120} value={city} onChange={e=>setCity(e.target.value)}/></label><label>Дата проведения<input type="date" required min={scope.year+'-01-01'} max={scope.year+'-12-31'} value={date} onChange={e=>setDate(e.target.value)}/></label></>}
   </fieldset><button type="submit" className="primary-button" disabled={!valid||saving||!snapshot?.ready}><Plus size={16} aria-hidden="true"/>{saving?'Сохранение…':'Создать отключённый черновик'}</button></form>}
 </section>;
}
