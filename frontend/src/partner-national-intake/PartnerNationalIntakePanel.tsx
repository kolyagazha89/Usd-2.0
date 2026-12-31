import {flushSync} from 'react-dom';
import {useLayoutEffect,useEffect,useRef,useState,lazy,Suspense} from 'react';
import {ClipboardCheck,ScanLine,RefreshCw,Wallet} from 'lucide-react';
import {apiGet,apiPostOnce} from '../api';
import {formatMinor,parseUsdIdToken} from '../national-intake/intake-model';
import {capability,intakeBase,parseDetails,parseLookup,parseQuote,paymentBody,validId,type Scope,type FeeDetails,type Quote,type QuoteInput,type Tender} from './model';
import NationalRulesSnapshot from './RulesSnapshot';
import './style.css';
const Camera=lazy(()=>import('../national-intake/IntakeQrCamera'));
const fmt=(minor:string,money:{currencyExponent:number;currencyCode:string})=>formatMinor(minor,money.currencyExponent)+' '+money.currencyCode;
const status=(e:unknown)=>(e as {status?:number}|null)?.status;
type Command={path:'register'|'payment';body:Record<string,unknown>;expected:Quote|FeeDetails};

export default function PartnerNationalIntakePanel({scope,stageName,disabled=false,onBusyChange,active=true}:{scope:Scope;stageName:string;disabled?:boolean;onBusyChange?:(value:boolean)=>void;active?:boolean}){
 const [access,setAccess]=useState<ReturnType<typeof capability>>(null),[checking,setChecking]=useState(true),[error,setError]=useState(''),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 const [token,setToken]=useState(''),[lookup,setLookup]=useState<ReturnType<typeof parseLookup>>(null),[scanner,setScanner]=useState(false),[carId,setCar]=useState(''),[config,setConfig]=useState(''),[classIds,setClasses]=useState<string[]>([]),[quote,setQuote]=useState<Quote|null>(null),[rules,setRules]=useState(false);
 const [reg,setReg]=useState(''),[details,setDetails]=useState<FeeDetails|null>(null),[tender,setTender]=useState<Tender|''>(''),[confirmed,setConfirmed]=useState(false),[uncertain,setUncertain]=useState(false);
 const serial=useRef(0),live=useRef(false),locked=useRef(false),invalid=useRef(false),pending=useRef<Command|null>(null);
 useLayoutEffect(()=>{onBusyChange?.(busy||uncertain)},[busy,uncertain,onBusyChange]);
 useLayoutEffect(()=>()=>onBusyChange?.(false),[onBusyChange]);
 useEffect(()=>{if(!active)setScanner(false)},[active]);
 const chosenCar=lookup?.cars.find(car=>car.id===carId);
 const request:QuoteInput|null=lookup&&chosenCar&&chosenCar.configurations.some(c=>c.id===config)&&classIds.length>0&&classIds.every(id=>lookup.classes.some(c=>c.id===id))?{stageId:scope.stageId,participantId:lookup.participant.id,carId,classIds:[...classIds].sort(),configurationVersionId:config}:null;
 const clearQuote=()=>{setQuote(null);setRules(false)};
 const clearLookup=()=>{setLookup(null);setCar('');setConfig('');setClasses([]);clearQuote();setScanner(false);setToken('')};
 const clearPayment=()=>{setTender('');setConfirmed(false)};
 const clearPrivate=()=>{serial.current++;setAccess(null);clearLookup();setReg('');setDetails(null);clearPayment();setNotice('');setError('');setBusy(false);if(pending.current)setUncertain(true)};
 const current=(n:number)=>live.current&&!invalid.current&&serial.current===n;
 async function probe(){
  if(locked.current||!live.current||invalid.current||document.visibilityState==='hidden')return;
  const n=++serial.current;setChecking(true);setAccess(null);setError('');
  try{const a=capability(await apiGet<unknown>(intakeBase+'/capability?'+new URLSearchParams({stageId:scope.stageId})),scope);if(!a)throw Error('Invalid scope');if(current(n))setAccess(a)}
  catch(e){if(current(n))setError(status(e)===403||status(e)===503?'Регистрация или учёт оплаты недоступны на этом этапе.':'Не удалось проверить полномочия.')}
  finally{if(current(n))setChecking(false)}
 }
 useEffect(()=>{
  live.current=true;invalid.current=false;void probe();
  const hide=()=>flushSync(()=>{clearPrivate();setChecking(false)});
  const visibility=()=>document.visibilityState==='hidden'?hide():void probe();
  const pageHide=(e:PageTransitionEvent)=>{if(e.persisted)hide()};
  const pageShow=(e:PageTransitionEvent)=>{if(e.persisted)void probe()};
  const expiry=()=>{invalid.current=true;pending.current=null;flushSync(()=>{setUncertain(false);clearPrivate();setChecking(false)})};
  document.addEventListener('visibilitychange',visibility);window.addEventListener('pagehide',pageHide);window.addEventListener('pageshow',pageShow);window.addEventListener('usd:session-expired',expiry);window.addEventListener('usd:auth-context-changed',expiry);
  return()=>{live.current=false;serial.current++;pending.current=null;document.removeEventListener('visibilitychange',visibility);window.removeEventListener('pagehide',pageHide);window.removeEventListener('pageshow',pageShow);window.removeEventListener('usd:session-expired',expiry);window.removeEventListener('usd:auth-context-changed',expiry)};
 },[scope.countryCode,scope.seriesCode,scope.stageId]);
 function fail(e:unknown){if([401,403,503].includes(status(e)??0)){clearPrivate();setError('Полномочие больше не подтверждено.')}else setError(status(e)===409?'Данные изменились. Сверьте актуальный контекст перед новым действием.':status(e)===404?'Запись не найдена в этом этапе.':'Сервер не подтвердил действие. Проверьте данные и повторите проверку.')}
 async function read<T>(path:string,body:unknown,parser:(v:unknown)=>T|null,accept:(v:T)=>void){
  if(disabled||locked.current||pending.current)return;
  locked.current=true;setBusy(true);setError('');setNotice('');const n=++serial.current;
  try{const v=parser(await apiPostOnce<unknown>(intakeBase+'/'+path,body));if(!v)throw Error('Invalid response');if(current(n))accept(v)}
  catch(e){if(current(n))fail(e)}
  finally{locked.current=false;if(live.current)setBusy(false)}
 }
 function find(raw:string){
  const query=parseUsdIdToken(raw,window.location.origin);if(!query||!(access?.registration||access?.payment))return;
  clearLookup();void read('lookup',{stageId:scope.stageId,query},v=>parseLookup(v,scope),setLookup);
 }
 function checkPrice(){
  if(!request||!access?.registration)return;clearQuote();void read('quote',request,v=>parseQuote(v,request,scope),setQuote);
 }
 function loadDetails(id:string){
  if(!validId(id)||!access?.payment)return;setDetails(null);clearPayment();void read('details',{stageId:scope.stageId,registrationId:id},v=>parseDetails(v,scope,id),setDetails);
 }
 async function write(command:Command){
  if(disabled||locked.current||invalid.current||!access?.[command.path==='register'?'registration':'payment'])return;
  pending.current=command;locked.current=true;setBusy(true);setUncertain(true);setError('');setNotice('');const n=++serial.current;
  try{
   const raw=await apiPostOnce<unknown>(intakeBase+'/'+command.path,command.body);
   const id=command.path==='payment'?(command.expected as FeeDetails).registrationId:String(command.body.operationId);
   const ack=parseDetails(raw,scope,id);
   if(!ack||ack.quoteDigest!==command.expected.quoteDigest||ack.totalMinor!==command.expected.totalMinor||ack.currencyCode!==command.expected.currencyCode||ack.currencyExponent!==command.expected.currencyExponent)throw Error('Invalid acknowledgement');
   const fresh=parseDetails(await apiPostOnce<unknown>(intakeBase+'/details',{stageId:scope.stageId,registrationId:ack.registrationId}),scope,ack.registrationId);
   if(!fresh||fresh.quoteDigest!==ack.quoteDigest||fresh.totalMinor!==ack.totalMinor||fresh.currencyCode!==ack.currencyCode||fresh.currencyExponent!==ack.currencyExponent||command.path==='payment'&&fresh.dueMinor!=='0')throw Error('Unconfirmed readback');
   if(current(n)){pending.current=null;setUncertain(false);clearLookup();clearPayment();setReg(fresh.registrationId);setDetails(fresh);setNotice(command.path==='register'?'Регистрация подтверждена сервером.':'Факт оплаты на месте зафиксирован сервером.');}
  }catch(e){if(current(n)){if([401,403,503].includes(status(e)??0)){pending.current=null;setUncertain(false);fail(e)}else setError('Итог операции не подтверждён. Не создавайте новую запись. Повторно сверяйте ту же операцию.')}}
  finally{locked.current=false;if(live.current)setBusy(false)}
 }
 const payment=details?paymentBody(details,tender,'pending'):null;
 return <section className="participant-section national-operations" aria-label="Регистрация и взносы на месте" aria-busy={checking||busy}>
  <header className="participant-section-head"><div><span className="eyebrow"><ClipboardCheck size={16}/> НАЦИОНАЛЬНЫЙ ЭТАП</span><h2>Регистрация и взносы</h2><p>{stageName} · {scope.countryCode}</p></div><button type="button" className="secondary-button compact" disabled={disabled||busy||checking||uncertain} onClick={()=>{clearPrivate();void probe()}}><RefreshCw size={16}/>Проверить допуск</button></header>
  <p>Платежи через сайт не проводятся. Взнос рассчитывается по тарифу этапа; сотрудник отдельно фиксирует наличные или перевод, полученные на месте.</p>
  {checking&&<p role="status">Подтверждаем полномочия…</p>}{access&&!access.registration&&!access.payment&&<p role="status">Оформление заявок и учёт оплаты сейчас недоступны на этом этапе.</p>}{error&&<p className="national-msg error" role="alert">{error}</p>}{notice&&<p className="national-msg" role="status">{notice}</p>}
  {uncertain&&<p className="national-msg" role="status">Запись ожидает подтверждения. Не выполняйте новую операцию. {pending.current&&<button type="button" className="secondary-button" disabled={disabled||busy||!access} onClick={()=>void write(pending.current!)}>Сверить ту же операцию</button>}</p>}
  {(access?.registration||access?.payment)&&!details&&<fieldset disabled={disabled||busy||uncertain}>
   <legend>1 · Найти участника</legend><label>USD ID или ссылка QR<input type="password" autoComplete="off" maxLength={256} value={token} onChange={event=>{clearLookup();setToken(event.target.value)}} /></label>
   <div className="national-actions"><button type="button" className="secondary-button" onClick={()=>{clearLookup();setScanner(true)}}><ScanLine size={16}/>Камера</button><button type="button" className="primary-button" disabled={!parseUsdIdToken(token,window.location.origin)} onClick={()=>find(token)}>Найти участника</button></div>
   {scanner&&<Suspense fallback={<p role="status">Подготовка камеры…</p>}><Camera onClose={()=>setScanner(false)} onRead={find}/></Suspense>}
   {lookup&&<><h3>{lookup.participant.displayName}</h3>{access?.payment&&lookup.registrations.length>0&&<div className="national-actions">{lookup.registrations.map(item=><button type="button" className="secondary-button" key={item.registrationId} onClick={()=>{setReg(item.registrationId);loadDetails(item.registrationId)}}>№ {item.participantNumber} · {fmt(item.dueMinor,item)} к оплате</button>)}</div>}{access?.registration&&<><label>Автомобиль<select aria-label="Автомобиль" value={carId} onChange={event=>{setCar(event.target.value);setConfig('');clearQuote()}}><option value="">Выберите автомобиль</option>{lookup.cars.map(c=><option key={c.id} value={c.id} disabled={lookup.cars.filter(v=>v.brand===c.brand&&v.model===c.model).length>1}>{c.brand} {c.model}</option>)}</select></label>
   <label>Конфигурация<select aria-label="Конфигурация" value={config} disabled={!chosenCar} onChange={event=>{setConfig(event.target.value);clearQuote()}}><option value="">Выберите версию</option>{chosenCar?.configurations.map(c=><option key={c.id} value={c.id}>{c.name} · v{c.version}</option>)}</select></label>
   <fieldset><legend>Классы</legend><div className="national-classes">{lookup.classes.map(c=><label key={c.id}><input type="checkbox" checked={classIds.includes(c.id)} onChange={event=>{setClasses(list=>event.target.checked?[...list,c.id]:list.filter(id=>id!==c.id));clearQuote()}}/>{c.name}</label>)}</div></fieldset>
   <button type="button" className="primary-button" disabled={!request} onClick={checkPrice}>Рассчитать взнос</button>
   {quote&&request&&<div className="national-amount"><h3>Итого за {request.classIds.length} класс(а)</h3><strong>{fmt(quote.totalMinor,quote)}</strong><dl>{quote.lines.map(line=><div key={line.kind}><dt>{line.kind==='BASE'?'Основной взнос':'Дополнительные классы'} × {line.quantity}</dt><dd>{fmt(line.totalMinor,quote)}</dd></div>)}</dl><p>Оплата на месте. Стоимость закрепится только после регистрации.</p><NationalRulesSnapshot document={lookup.rulesSnapshot}/><label><input type="checkbox" checked={rules} onChange={event=>setRules(event.target.checked)}/> Участник подтвердил ознакомление с правилами этапа</label><button type="button" className="primary-button" disabled={!rules} onClick={()=>void write({path:'register',body:{...request,operationId:crypto.randomUUID(),quoteDigest:quote.quoteDigest,rulesAccepted:true},expected:quote})}>Подтвердить регистрацию</button></div>}
   </>}</>}
  </fieldset>}
  {access?.payment&&<fieldset disabled={disabled||busy||uncertain}><legend><Wallet size={16}/> 2 · Учёт оплаты на месте</legend>{!details&&<details className="national-rulebook"><summary>Резервный поиск по известному ID регистрации</summary><label>Внутренний ID<input value={reg} maxLength={128} autoComplete="off" onChange={event=>{setReg(event.target.value);setDetails(null);clearPayment()}}/></label><button type="button" className="secondary-button" disabled={!validId(reg)} onClick={()=>loadDetails(reg)}>Сверить сумму взноса</button></details>}
   {details&&<div className="national-amount"><h3>Стартовый номер № {details.participantNumber}</h3><dl><div><dt>Взнос</dt><dd>{fmt(details.totalMinor,details)}</dd></div><div><dt>Зафиксировано</dt><dd>{fmt(details.paidMinor,details)}</dd></div><div><dt>К оплате на месте</dt><dd>{fmt(details.dueMinor,details)}</dd></div></dl>
    {details.dueMinor==='0'?<p role="status">Неоплаченного остатка нет.</p>:!details.paymentAuthorized?<p role="status">Учёт оплаты для этой регистрации недоступен. Проверьте согласия и актуальный этап.</p>:<><label>Форма полученной оплаты<select aria-label="Форма полученной оплаты" value={tender} onChange={e=>{setTender(e.target.value as Tender|'');setConfirmed(false)}}><option value="">Выберите способ</option><option value="CASH">Наличными</option><option value="BANK_TRANSFER">Переводом</option></select></label><label><input type="checkbox" checked={confirmed} onChange={event=>setConfirmed(event.target.checked)}/> Оплата в указанной сумме действительно получена на месте</label><button type="button" className="primary-button" disabled={!payment||!confirmed} onClick={()=>{const body=paymentBody(details,tender,crypto.randomUUID());if(body)void write({path:'payment',body,expected:details})}}>Зафиксировать факт оплаты</button><small>Это запись сотрудника, а не банковское подтверждение.</small></>}
   </div>}
  </fieldset>}
  {details&&access&&<button type="button" className="secondary-button" disabled={disabled||busy||uncertain} onClick={()=>{setReg('');setDetails(null);clearPayment();setNotice('')}}>Следующий участник</button>}
 </section>
}
