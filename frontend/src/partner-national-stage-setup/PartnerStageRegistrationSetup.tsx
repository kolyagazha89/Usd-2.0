import {flushSync} from 'react-dom';
import {useLayoutEffect,useEffect,useRef,useState} from 'react';
import {ClipboardCheck,RefreshCw} from 'lucide-react';
import {apiGet,apiPostOnce} from '../api';
import {setupPath,parseStageSetup,openCommand,closeCommand,checkSetupWrite,type StageSetup} from './model';
import '../partner-national-intake/style.css';
type Command=NonNullable<ReturnType<typeof openCommand>|ReturnType<typeof closeCommand>>;
export default function PartnerStageRegistrationSetup({stageId,stageName,onChange,disabled=false,onBusyChange,onSetupState}:{stageId:string;stageName:string;onChange:()=>void;disabled?:boolean;onBusyChange?:(value:boolean)=>void;onSetupState?:(value:StageSetup|null)=>void}){
 const [data,setData]=useState<StageSetup|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[selected,setSelected]=useState<Record<string,string>>({}),[start,setStart]=useState(''),[end,setEnd]=useState(''),[confirm,setConfirm]=useState(false),[pendingUi,setPendingUi]=useState(false);
 const mounted=useRef(false),serial=useRef(0),invalid=useRef(false),locked=useRef(false),pending=useRef<Command|null>(null);
 useLayoutEffect(()=>{onBusyChange?.(busy||pendingUi)},[busy,pendingUi,onBusyChange]);
 useLayoutEffect(()=>()=>onBusyChange?.(false),[onBusyChange]);
 useEffect(()=>{onSetupState?.(data)},[data,onSetupState]);
 const current=(n:number)=>mounted.current&&!invalid.current&&serial.current===n;
 const clear=()=>{serial.current++;setData(null);setSelected({});setStart('');setEnd('');setConfirm(false);setError('');setNotice('')};
 async function load(){
  if(locked.current||!mounted.current||invalid.current||document.visibilityState==='hidden')return;
  clear();const n=++serial.current;locked.current=true;setBusy(true);
  try{const value=parseStageSetup(await apiGet<unknown>(setupPath(stageId)),stageId);if(!value)throw Error('Invalid setup');if(current(n))setData(value)}
  catch(e){if(current(n))setError('Не удалось подтвердить возможность настройки регистрации. Проверьте допуск и документы страны.')}
  finally{locked.current=false;if(mounted.current)setBusy(false)}
 }
 useEffect(()=>{
  mounted.current=true;invalid.current=false;void load();
  const visibility=()=>document.visibilityState==='hidden'?flushSync(clear):void load();
  const hide=(e:PageTransitionEvent)=>{if(e.persisted)flushSync(clear)},show=(e:PageTransitionEvent)=>{if(e.persisted)void load()};
  const expiry=()=>{invalid.current=true;pending.current=null;setPendingUi(false);clear()};
  document.addEventListener('visibilitychange',visibility);window.addEventListener('pagehide',hide);window.addEventListener('pageshow',show);window.addEventListener('usd:session-expired',expiry);window.addEventListener('usd:auth-context-changed',expiry);
  return()=>{mounted.current=false;serial.current++;pending.current=null;document.removeEventListener('visibilitychange',visibility);window.removeEventListener('pagehide',hide);window.removeEventListener('pageshow',show);window.removeEventListener('usd:session-expired',expiry);window.removeEventListener('usd:auth-context-changed',expiry)};
 },[stageId]);
 async function save(command:Command){
  if(disabled||locked.current||invalid.current)return;locked.current=true;pending.current=command;setPendingUi(true);setBusy(true);setError('');setNotice('');const n=++serial.current;
  try{
   const ack=checkSetupWrite(await apiPostOnce<unknown>(setupPath(stageId),command),stageId,command.operationId,command.action);
   if(!ack)throw Error('Unconfirmed operation');
   const fresh=parseStageSetup(await apiGet<unknown>(setupPath(stageId)),stageId);
   if(!fresh||fresh.revision!==ack.revision||fresh.status!==command.action||command.action==='OPEN'&&(fresh.registrationStartsAt!==command.registrationStartsAt||fresh.registrationEndsAt!==command.registrationEndsAt||fresh.configuredClasses.length!==command.classes.length||command.classes.some(c=>!fresh.configuredClasses.some(f=>f.classId===c.classId&&f.participantLimit===c.participantLimit))))throw Error('Unconfirmed readback');
   if(current(n)){pending.current=null;setPendingUi(false);setData(fresh);setConfirm(false);setNotice(command.action==='OPEN'?'Регистрация открыта.':'Регистрация окончательно закрыта.');onChange()}
  }catch(e){if(current(n)){const status=(e as {status?:number}|null)?.status;if(status===401||status===403||status===503){pending.current=null;setPendingUi(false);clear();setError('Полномочие не подтверждено.')}else setError('Сервер не подтвердил операцию. Не выполняйте новый запрос; сверяйте ту же запись.')}
  }finally{locked.current=false;if(mounted.current)setBusy(false)}
 }
 const valid=data?data.canOpen?openCommand(data,selected,start,end,'preview'):closeCommand(data,'preview'):null;
 return <section className="participant-section national-operations" aria-label="Настройка регистрации этапа" aria-busy={busy}>
 <header className="participant-section-head"><div><span className="eyebrow"><ClipboardCheck size={16}/> НАСТРОЙКА ЭТАПА</span><h2>Открытие регистрации</h2><p>{stageName}</p></div><button type="button" className="secondary-button compact" disabled={disabled||busy||pendingUi} onClick={()=>void load()}><RefreshCw size={16}/>Обновить</button></header>
 {error&&<p role="alert" className="national-msg error">{error}</p>}{notice&&<p role="status" className="national-msg">{notice}</p>}
 {pendingUi&&pending.current&&<button type="button" className="secondary-button" disabled={disabled||busy||invalid.current} onClick={()=>void save(pending.current!)}>Сверить ту же операцию</button>}
 {data&&<><h3>{data.status==='OPEN'?'Регистрация открыта':data.status==='CLOSE'?'Регистрация закрыта':'Регистрация не настроена'}</h3>
 {data.officialProtocolPublished&&<p className="national-msg" role="status">Официальный протокол опубликован{data.officialProtocolPublishedAt?' · '+data.officialProtocolPublishedAt.replace('T',' ').slice(0,16)+' UTC':''}.</p>}
 {data.configuredClasses.length>0&&<div className="national-amount"><h3>Настроенные классы</h3><dl>{data.configuredClasses.map(c=><div key={c.classId}><dt>{data.classes.find(item=>item.classId===c.classId)?.name??'Класс недоступен в текущем справочнике'}</dt><dd>{c.participantLimit===null?'Без лимита':c.participantLimit}</dd></div>)}</dl></div>}
 {data.registrationStartsAt&&data.registrationEndsAt&&<p>Период (UTC): {data.registrationStartsAt.replace('T',' ').slice(0,16)} — {data.registrationEndsAt.replace('T',' ').slice(0,16)}</p>}
 {data.canOpen?<fieldset disabled={disabled||busy||pendingUi||confirm}><legend>Классы и период</legend><p>Выберите классы и укажите лимит при необходимости.</p>{data.classes.map(c=><div key={c.classId} className="national-classes"><label><input type="checkbox" checked={Object.hasOwn(selected,c.classId)} onChange={event=>setSelected(prev=>{const next={...prev};if(event.target.checked)next[c.classId]='';else delete next[c.classId];return next})}/>{c.direction} · {c.name}</label>{Object.hasOwn(selected,c.classId)&&<label>Лимит (необязательно)<input type="number" min="1" step="1" max="10000" value={selected[c.classId]} onChange={e=>setSelected(old=>({...old,[c.classId]:e.target.value}))}/></label>}</div>)}
 <label>Начало (UTC, не местное время)<input type="datetime-local" value={start} onChange={e=>setStart(e.target.value)}/></label><label>Окончание (UTC, не местное время)<input type="datetime-local" value={end} onChange={e=>setEnd(e.target.value)}/></label></fieldset>:null}
 {!data.canOpen&&!data.canClose&&<p>{data.officialProtocolPublished?'Этап завершён. Официальный протокол подтверждён сервером; настройки и взносы недоступны.':'Операция недоступна на текущем этапе. Проверяются полномочия, статус этапа и документы страны.'}</p>}
 {valid&&!confirm&&<button className="primary-button" type="button" disabled={disabled||busy||pendingUi} onClick={()=>setConfirm(true)}>{data.canOpen?'Проверить открытие':'Проверить закрытие'}</button>}
 {confirm&&valid&&<div className="national-amount"><h3>{data.canOpen?'Открыть регистрацию?':'Окончательно закрыть регистрацию?'}</h3><p>{data.canOpen?'Период предварительной регистрации будет задан в UTC. Регистрация на месте доступна только в день этапа и при подтверждённых полномочиях. Деньги через сайт не принимаются.':'Новые заявки после закрытия недоступны. Существующие регистрации сохраняются. Повторное открытие не предусмотрено.'}</p><div className="national-actions"><button type="button" className="primary-button" disabled={disabled||busy||pendingUi} onClick={()=>void save({...valid,operationId:crypto.randomUUID()})}>Подтвердить</button><button type="button" className="secondary-button" disabled={disabled||busy||pendingUi} onClick={()=>setConfirm(false)}>Отмена</button></div></div>}
 </>}
 </section>
}
