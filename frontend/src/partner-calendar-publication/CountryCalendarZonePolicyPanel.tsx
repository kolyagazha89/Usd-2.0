import {useEffect,useRef,useState,type FormEvent} from 'react';
import {Clock3,Globe2,RefreshCw,ShieldCheck} from 'lucide-react';
import {apiGet,apiPostOnce} from '../api';
import {parseZoneInput,parseZonePolicy,zonePolicyCommand,confirmsZonePolicy,zonePolicyPath,type CountryZonePolicy,type ZonePolicyCommand} from './partner-calendar-publication-model';
import './country-calendar-zone-policy.css';

type Props={countryCode:string;seriesCode:string;countryName:string;disabled:boolean;onLockChange:(busy:boolean)=>void};
type Pending={prior:CountryZonePolicy;command:ZonePolicyCommand;ack:CountryZonePolicy|null};
const sampleOperation='00000000-0000-4000-8000-000000000001';
const statusOf=(e:unknown)=>(e as {status?:number}|null)?.status;

export default function CountryCalendarZonePolicyPanel({countryCode,seriesCode,countryName,disabled,onLockChange}:Props){
 const endpoint=zonePolicyPath(countryCode),scope={countryCode,seriesCode};
 const [data,setData]=useState<CountryZonePolicy|null>(null),[reading,setReading]=useState(true),[busy,setBusy]=useState(false),[input,setInput]=useState(''),[confirm,setConfirm]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const mounted=useRef(false),serial=useRef(0),lock=useRef(false),pending=useRef<Pending|null>(null);
 const cb=useRef(onLockChange);cb.current=onLockChange;
 const current=(n:number)=>mounted.current&&serial.current===n;
 async function read(){
  if(!mounted.current||lock.current)return;const n=++serial.current;
  setData(null);setInput('');setReading(true);setError('');setNotice('');setConfirm(false);
  try{
   const next=parseZonePolicy(await apiGet<unknown>(endpoint),scope,'GET');
   if(!next)throw Error('Invalid country timezone policy');
   if(!current(n))return;
   const op=pending.current;
   if(op){
    const same=!!op.ack&&confirmsZonePolicy(next,op.prior,op.command)&&next.revision===op.ack.revision&&next.receiptDigest===op.ack.receiptDigest;
    setNotice(same?'Политика часовых поясов сохранена и подтверждена сервером.':'Ответ о сохранении не подтверждён. Показана фактическая текущая политика; автоматического повтора не было.');
    pending.current=null;
   }
   setData(next);setInput(next.zones.join('\n'));
  }catch(e){if(current(n))setError([401,403,503,404].includes(statusOf(e)??0)?'Настройка политики часовых поясов недоступна на сервере.':'Не удалось сверить политику часовых поясов. Повторите проверку.')}
  finally{if(current(n))setReading(false)}
 }
 useEffect(()=>{mounted.current=true;void read();return()=>{mounted.current=false;serial.current++}},[endpoint,seriesCode]);
 const parsed=parseZoneInput(input),candidate=data&&parsed?zonePolicyCommand(data,parsed,sampleOperation):null;
 const blocked=disabled||reading||busy||lock.current||!data?.releaseEnabled;
 function prepare(event:FormEvent){event.preventDefault();if(!candidate||blocked)return;setConfirm(true);setError('');setNotice('');}
 async function save(){
  if(!data||!parsed||!candidate||blocked||!confirm)return;
  const prior=data;let command;try{command=zonePolicyCommand(prior,parsed,crypto.randomUUID())}catch{setError('Не удалось подготовить безопасную операцию.');return}
  if(!command)return;
  lock.current=true;setBusy(true);setConfirm(false);setData(null);setNotice('');setError('');cb.current(true);
  const op:Pending={prior,command,ack:null};pending.current=op;
  try{
   const receipt=parseZonePolicy(await apiPostOnce<unknown>(endpoint,command),scope,'POST');
   if(receipt&&confirmsZonePolicy(receipt,prior,command))op.ack=receipt;
  }catch(e){if(mounted.current&&statusOf(e)===409)setNotice('Политика изменена другим администратором. Сверяем данные с сервером.')}
  finally{lock.current=false;cb.current(false);if(mounted.current){setBusy(false);void read()}}
 }
 return <section className="panel usd-fee-card country-calendar-zone-policy" aria-label="Часовые пояса национального календаря" aria-busy={reading||busy}>
  <header className="usd-fee-heading"><div><h2><Globe2 size={19} aria-hidden/> Часовые пояса календаря · {countryName}</h2><p className="usd-fee-muted">Единая настройка для страны, а не утверждение отдельных этапов.</p></div><button type="button" className="secondary-button compact" disabled={disabled||reading||busy||confirm} onClick={()=>void read()}><RefreshCw size={15} aria-hidden/>Обновить</button></header>
  <div className="usd-fee-note"><ShieldCheck size={18} aria-hidden/><p>Партнёры смогут выбрать только разрешённый часовой пояс. Сервер самостоятельно проверяет смещение и неоднозначное местное время. Регистрация и финансовые права этой настройкой не выдаются.</p></div>
  {reading&&<p role="status">Сверяем политику часовых поясов…</p>}{busy&&<p role="status">Сохраняем политику…</p>}
  {notice&&<p role="status" className="usd-fee-note">{notice}</p>}{error&&<p role="alert" className="usd-fee-error">{error}</p>}
  {data&&<><div className="country-zone-policy-status"><span>{data.zones.length?'Разрешено поясов: '+data.zones.length:'Разрешённые пояса не заданы'}</span><span className="badge">{data.calendarPublicationEnabled?'Публикация календаря включена':'Публикация календаря выключена'}</span></div>
   {!data.releaseEnabled?<p className="usd-fee-muted">Редактирование политики пока отключено сервером.</p>:<form onSubmit={prepare}>
    <fieldset className="usd-fee-fields" disabled={blocked||confirm}><legend className="sr-only">Политика часовых поясов</legend>
     <label className="country-zone-policy-input">Разрешённые часовые пояса<textarea rows={Math.min(8,Math.max(3,parsed?.length??3))} value={input} onChange={event=>{setInput(event.target.value);setError('');setNotice('')}} aria-describedby="zone-policy-hint" placeholder={'Asia/Almaty\nAsia/Aqtobe'}/><small id="zone-policy-hint">Укажите IANA-названия по одному на строку. Например, Asia/Almaty. Пустой список отключит новые публикации.</small></label>
    </fieldset>
    {parsed===null&&<p role="alert" className="usd-fee-error">Используйте уникальные названия часовых поясов IANA, максимум 64. Смещения (+05:00) не допускаются.</p>}
    {!confirm&&<button type="submit" className="primary-button" disabled={!candidate||blocked}><Clock3 size={16} aria-hidden/>Сохранить часовые пояса</button>}
   </form>}
   {confirm&&candidate&&<div className="usd-fee-note country-zone-policy-confirm" role="alert"><div><strong>{candidate.zones.length?'Обновить политику часовых поясов?':'Отключить новые публикации календаря?'}</strong><p>{candidate.zones.length?candidate.zones.join(', '):'Пустой список заблокирует новые публикации для страны.'}</p><p>Уже опубликованные этапы сохранятся. Партнёрам не потребуется утверждение отдельных этапов.</p></div><div className="usd-fee-actions"><button type="button" className="primary-button" disabled={blocked} onClick={()=>void save()}>Подтвердить изменение</button><button type="button" className="secondary-button" disabled={busy} onClick={()=>setConfirm(false)}>Отмена</button></div></div>}
  </>}
 </section>;
}
