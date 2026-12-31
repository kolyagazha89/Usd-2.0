import {flushSync} from 'react-dom';
import {useEffect,useRef,useState} from 'react';
import {ArrowLeft,ClipboardCheck,RefreshCw} from 'lucide-react';
import {apiGet,apiPostOnce,type User} from '../api';
import {formatMinor} from '../national-intake/intake-model';
import {countryIntakeUiAvailable} from './gate';
import {capability,parseDetails,parseLookup,parseQuote,type Scope,type Lookup,type Quote,type QuoteInput,type FeeDetails} from './model';
import {readSelfRoute} from './self-route';
import NationalRulesSnapshot from './RulesSnapshot';
import './style.css';
const base='/competition-contexts/national-intake/me';
const fmt=(minor:string,money:{currencyExponent:number;currencyCode:string})=>formatMinor(minor,money.currencyExponent)+' '+money.currencyCode;
function Session({scope,user,go}:{scope:Scope;user:User;go:(path:string)=>void}){
 const [options,setOptions]=useState<Lookup|null>(null),[open,setOpen]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[carId,setCar]=useState(''),[config,setConfig]=useState(''),[classes,setClasses]=useState<string[]>([]),[quote,setQuote]=useState<Quote|null>(null),[rules,setRules]=useState(false),[receipt,setReceipt]=useState<FeeDetails|null>(null),[uncertain,setUncertain]=useState(false);
 const serial=useRef(0),live=useRef(false),lock=useRef(false),expired=useRef(false),pending=useRef<{body:QuoteInput&{operationId:string;quoteDigest:string;rulesAccepted:true};quote:Quote}|null>(null);
 const car=options?.cars.find(item=>item.id===carId);
 const selected:QuoteInput|null=options&&car&&car.configurations.some(item=>item.id===config)&&classes.length>0&&classes.every(id=>options.classes.some(c=>c.id===id))&&!options.registrations.some(r=>r.carId===car.id)?{stageId:scope.stageId,participantId:options.participant.id,carId,configurationVersionId:config,classIds:[...classes].sort()}:null;
 const current=(n:number)=>live.current&&!expired.current&&serial.current===n;
 const clearQuote=()=>{setQuote(null);setRules(false)};
 const clear=()=>{serial.current++;setOptions(null);setOpen(false);setCar('');setConfig('');setClasses([]);clearQuote();setReceipt(null);setError('')};
 async function load(){
  if(!live.current||expired.current||lock.current||document.visibilityState==='hidden')return;
  clear();const n=++serial.current;lock.current=true;setBusy(true);
  try{
   const raw=await apiGet<unknown>(base+'/options?'+new URLSearchParams({stageId:scope.stageId}));
   const a=capability(raw,scope),p=parseLookup(raw,scope);
   if(!a||a.payment||!p||p.participant.id!==user.participantId||p.registrations.some(r=>r.paymentAuthorized))throw Error('Unconfirmed self options');
   if(current(n)){setOptions(p);setOpen(a.registration);if(pending.current&&p.registrations.some(r=>r.registrationId===pending.current!.body.operationId)){setReceipt(p.registrations.find(r=>r.registrationId===pending.current!.body.operationId)!);pending.current=null;setUncertain(false)}}
  }catch{if(current(n))setError('Регистрация недоступна. Проверьте согласия, документы страны и статус выбранного этапа.')}
  finally{lock.current=false;if(live.current)setBusy(false)}
 }
 useEffect(()=>{
  live.current=true;expired.current=false;void load();
  const visibility=()=>document.visibilityState==='hidden'?flushSync(clear):void load();
  const hide=(e:PageTransitionEvent)=>{if(e.persisted)flushSync(clear)},show=(e:PageTransitionEvent)=>{if(e.persisted)void load()};
  const expire=()=>{expired.current=true;pending.current=null;setUncertain(false);clear()};
  document.addEventListener('visibilitychange',visibility);window.addEventListener('pagehide',hide);window.addEventListener('pageshow',show);window.addEventListener('usd:session-expired',expire);window.addEventListener('usd:auth-context-changed',expire);
  return()=>{live.current=false;serial.current++;pending.current=null;document.removeEventListener('visibilitychange',visibility);window.removeEventListener('pagehide',hide);window.removeEventListener('pageshow',show);window.removeEventListener('usd:session-expired',expire);window.removeEventListener('usd:auth-context-changed',expire)};
 },[scope.countryCode,scope.seriesCode,scope.stageId,user.id,user.participantId]);
 async function calculate(){
  if(!selected||!open||lock.current||pending.current)return;
  clearQuote();setError('');const n=++serial.current;lock.current=true;setBusy(true);
  try{const p=parseQuote(await apiPostOnce<unknown>(base+'/quote',selected),selected,scope);if(!p)throw Error('Bad quote');if(current(n))setQuote(p)}
  catch(e){if(current(n)){const status=(e as {status?:number}|null)?.status;setError(status===409?'Состав заявки или доступ изменился. Проверьте актуальные данные.':'Не удалось подтвердить стоимость.');if(status===401||status===403||status===503){clear();setError('Право участия не подтверждено.')}}}
  finally{lock.current=false;if(live.current)setBusy(false)}
 }
 async function submit(){
  if(lock.current||expired.current||!open)return;
  const command=pending.current??(selected&&quote&&rules?{body:{...selected,operationId:crypto.randomUUID(),quoteDigest:quote.quoteDigest,rulesAccepted:true as const},quote}:null);
  if(!command)return;pending.current=command;setUncertain(true);setError('');lock.current=true;setBusy(true);const n=++serial.current;
  try{
   const ack=parseDetails(await apiPostOnce<unknown>(base+'/register',command.body),scope,command.body.operationId);
   if(!ack||ack.paymentAuthorized||ack.totalMinor!==command.quote.totalMinor||ack.currencyCode!==command.quote.currencyCode||ack.currencyExponent!==command.quote.currencyExponent||ack.quoteDigest!==command.quote.quoteDigest)throw Error('Unconfirmed receipt');
   const raw=await apiGet<unknown>(base+'/options?'+new URLSearchParams({stageId:scope.stageId})),list=parseLookup(raw,scope),f=list?.registrations.find(row=>row.registrationId===ack.registrationId&&row.carId===command.body.carId);
   if(!f||list?.participant.id!==user.participantId||f.paymentAuthorized||f.quoteDigest!==ack.quoteDigest||f.totalMinor!==ack.totalMinor)throw Error('Unconfirmed readback');
   if(current(n)){pending.current=null;setUncertain(false);setReceipt(f);clearQuote()}
  }catch{if(current(n))setError('Итог регистрации не подтверждён. Не создавайте новую заявку: сначала обновите данные или сверяйте ту же операцию.')}
  finally{lock.current=false;if(live.current)setBusy(false)}
 }
 return <section className="participant-section national-operations national-self" aria-busy={busy}><h1>Регистрация на этап · {scope.countryCode}</h1>
 <p>Выберите автомобиль, оборудование и классы. Сумма рассчитывается в валюте этапа. Оплата наличными или переводом на месте, не через сайт.</p>
 {error&&<p role="alert" className="national-msg error">{error}</p>}
 <button type="button" className="secondary-button" disabled={busy} onClick={()=>void load()}><RefreshCw size={16}/>Обновить данные</button>
 {uncertain&&<p role="status">Не создавайте новую заявку, пока не подтверждена предыдущая. {open&&pending.current&&<button type="button" className="secondary-button" disabled={busy} onClick={()=>void submit()}>Сверить ту же операцию</button>}</p>}
 {receipt?<div className="national-amount"><h2>Заявка подтверждена</h2><strong>№ {receipt.participantNumber}</strong><p>К оплате на месте: {fmt(receipt.dueMinor,receipt)}</p><button type="button" className="primary-button" onClick={()=>go('/participant')}>В личный кабинет</button></div>:options&&<>{options.registrations.length>0&&<div className="national-amount"><h3>Мои заявки на этот этап</h3>{options.registrations.map(r=><p key={r.registrationId}>№ {r.participantNumber} · к оплате на месте {fmt(r.dueMinor,r)}</p>)}</div>}
 {!open?<p role="status">Приём новых заявок сейчас не подтверждён.</p>:<fieldset disabled={busy||uncertain}><legend>Новая заявка</legend><label>Автомобиль<select aria-label="Автомобиль" value={carId} onChange={event=>{setCar(event.target.value);setConfig('');clearQuote()}}><option value="">Выберите автомобиль</option>{options.cars.map(c=><option key={c.id} value={c.id} disabled={options.registrations.some(r=>r.carId===c.id)||options.cars.filter(v=>v.brand===c.brand&&v.model===c.model).length>1}>{c.brand} {c.model}{options.registrations.some(r=>r.carId===c.id)?' · уже зарегистрирован':''}</option>)}</select></label>
 <label>Сохранённое оборудование<select aria-label="Сохранённое оборудование" value={config} disabled={!car} onChange={e=>{setConfig(e.target.value);clearQuote()}}><option value="">Выберите версию</option>{car?.configurations.map(c=><option key={c.id} value={c.id}>{c.name} · v{c.version}</option>)}</select></label>
 <fieldset><legend>Классы</legend><div className="national-classes">{options.classes.map(c=><label key={c.id}><input type="checkbox" checked={classes.includes(c.id)} onChange={e=>{setClasses(old=>e.target.checked?[...old,c.id]:old.filter(id=>id!==c.id));clearQuote()}}/>{c.name}</label>)}</div></fieldset>
 <button type="button" className="primary-button" disabled={!selected} onClick={()=>void calculate()}>Рассчитать взнос</button>
 {quote&&<div className="national-amount"><h3>Итого</h3><strong>{fmt(quote.totalMinor,quote)}</strong><dl>{quote.lines.map(line=><div key={line.kind}><dt>{line.kind==='BASE'?'Основной взнос':'Дополнительные классы'} × {line.quantity}</dt><dd>{fmt(line.totalMinor,quote)}</dd></div>)}</dl><NationalRulesSnapshot document={options.rulesSnapshot}/><label><input type="checkbox" checked={rules} onChange={e=>setRules(e.target.checked)}/> Ознакомился с утверждёнными правилами выбранного этапа</label><button type="button" className="primary-button" disabled={!rules} onClick={()=>void submit()}>Подтвердить заявку</button></div>}
 </fieldset>}</>}
 </section>
}
export default function SelfNationalRegistration({user,path,go}:{user:User;path:string;go:(path:string)=>void}){
 const scope=readSelfRoute(path),enabled=countryIntakeUiAvailable()&&!!scope&&user.role==='PARTICIPANT'&&!!user.participantId;
 return <div className="participant-portal usd-member national-self-portal"><header className="participant-portal-header"><button type="button" className="secondary-button compact" onClick={()=>go('/participant')}><ArrowLeft size={16}/>Личный кабинет</button><strong>USD · РЕГИСТРАЦИЯ</strong></header><main className="participant-portal-main"><span className="eyebrow"><ClipboardCheck size={16}/> СПОРТИВНАЯ ЗАЯВКА</span>{enabled&&scope?<Session key={user.id+':'+scope.stageId} user={user} scope={scope} go={go}/>:<section className="participant-section" role="status"><h1>Регистрация недоступна</h1><p>Не подтверждены профиль, ссылка или выпуск. Данные другой страны не подставляются.</p></section>}</main></div>
}
