import {useRef,useState} from 'react';
import {History,Info,RefreshCw,Save} from 'lucide-react';
import {apiGet,apiPut,apiPutOnce} from '../api';
import {formatMinor,minorToInput,parseMinor,quoteTotal,tariffWriteBody,validExponent,type TariffTarget,type TariffInput} from './country-tariff-model';
import type {FeeHistory,Receipt,Tariff} from './tariff-editor-types';
const errorText=(error:unknown)=>error instanceof Error?error.message:'Не удалось выполнить запрос';
const statusOf=(error:unknown)=>(error as {status?:number}|null)?.status;
function TariffBadge({tariff}:{tariff:Tariff|null|undefined}){return <span className={'badge '+(tariff?.enabled?'good':'')}>{!tariff?'Не задан':tariff.enabled?'Ред. '+tariff.revision:'Выключен · ред. '+tariff.revision}</span>}
export function TariffSummary({tariff}:{tariff:Tariff|null|undefined}){return <div className="usd-fee-summary"><TariffBadge tariff={tariff}/>{tariff&&<span>{formatMinor(tariff.baseMinor,tariff.currencyExponent,tariff.currencyCode)} + {formatMinor(tariff.additionalClassMinor,tariff.currencyExponent,tariff.currencyCode)} за доп. класс</span>}</div>}
export function validHistory(value:FeeHistory|undefined):value is FeeHistory{return !!value&&Array.isArray(value.items)&&(value.nextBeforeRevision===null||Number.isSafeInteger(value.nextBeforeRevision)&&value.nextBeforeRevision>0)}
function historyUrl(endpoint:string,before:number){return endpoint+'?beforeRevision='+encodeURIComponent(String(before))}
export function HistoryPane({endpoint,history,validatePage,onDenied}:{endpoint:string;history:FeeHistory;validatePage?:(raw:unknown,before:number)=>FeeHistory|null;onDenied?:()=>void}){
 const [extra,setExtra]=useState<Tariff[]>([]),[next,setNext]=useState(history.nextBeforeRevision),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const lock=useRef(false);
 async function load(){if(next===null||lock.current)return;lock.current=true;setBusy(true);setError('');try{const result=await apiGet<{history:FeeHistory}>(historyUrl(endpoint,next));const page=validatePage?validatePage(result,next):result.history;if(!page||!validHistory(page))throw Error('Неверный формат истории');setExtra(old=>[...old,...page.items]);setNext(page.nextBeforeRevision);}catch(e){if(onDenied&&[401,403,404,503].includes(statusOf(e)??0))onDenied();else setError(errorText(e))}finally{lock.current=false;setBusy(false)}}
 const items=[...new Map([...history.items,...extra].map(x=>[x.id,x])).values()];
 return <section className="panel usd-fee-card"><h2><History size={18}/> История цен</h2>{!items.length?<p className="usd-fee-empty">Версии тарифов ещё не создавались.</p>:<div className="usd-fee-history">{items.map(t=><div key={t.id}><div><strong>Редакция {t.revision}</strong><small>{new Date(t.createdAt).toLocaleString('ru-RU')}</small></div><TariffSummary tariff={t}/></div>)}</div>}
 {error&&<p className="usd-fee-error" role="alert">{error}</p>}{next!==null&&<button className="secondary-button" onClick={()=>void load()} disabled={busy}>{busy?'Загрузка…':'Показать предыдущие редакции'}</button>}</section>;
}
type Pending={body:Record<string,unknown>;operationId:string};
type PartnerEditorOptions={confirm:(receipt:unknown,body:Record<string,unknown>)=>boolean;onDenied:()=>void;onLockChange:(locked:boolean)=>void};
export function TariffEditor({endpoint,target,initial,current,inherited,onRefresh,partner}:{endpoint:string;target:TariffTarget;initial:Tariff|null;current:Tariff|null;inherited?:Tariff|null;onRefresh:()=>void;partner?:PartnerEditorOptions}){
 const [base,setBase]=useState(()=>minorToInput(initial?.baseMinor,target.currencyExponent)?.replace('.',',')??'');
 const [additional,setAdditional]=useState(()=>minorToInput(initial?.additionalClassMinor,target.currencyExponent)?.replace('.',',')??'');
 const [enabled,setEnabled]=useState(initial?.enabled??true),[count,setCount]=useState(2);
 const [busy,setBusy]=useState(false),[pending,setPending]=useState<Pending|null>(null),[error,setError]=useState(''),[conflict,setConflict]=useState(false),[confirmInherit,setConfirmInherit]=useState(false),[saved,setSaved]=useState(false);
 const operation=useRef<Pending|null>(null),lock=useRef(false);
 const available=!!target.currencyCode&&validExponent(target.currencyExponent)&&(target.kind==='country'||!!target.hostCountryCode&&!!target.seasonId&&!!target.seriesCode);
 const baseMinor=parseMinor(base,target.currencyExponent),additionalClassMinor=parseMinor(additional,target.currencyExponent),total=quoteTotal(baseMinor,additionalClassMinor,count);
 async function send(request:Pending){if(lock.current)return;lock.current=true;operation.current=request;setPending(request);setBusy(true);partner?.onLockChange(true);setError('');setConfirmInherit(false);
  try{const receipt=partner?await apiPutOnce<Receipt>(endpoint,request.body):await apiPut<Receipt>(endpoint,request.body);if(partner?!partner.confirm(receipt,request.body):receipt?.operationId!==request.operationId)throw Error('Не удалось подтвердить результат операции.');setPending(null);operation.current=null;setSaved(true);partner?.onLockChange(false);onRefresh();}
  catch(e){if(partner&&[401,403,404,503].includes(statusOf(e)??0)){partner.onLockChange(false);partner.onDenied();return;}if(statusOf(e)===409){partner?.onLockChange(false);setConflict(true);setPending(null);operation.current=null;setError(partner&&errorText(e)==='ENTRY_FEE_SHARED_COUNTRY_DEFAULT_CONFLICT'?'Тариф страны связан с этапами другой серии. Изменение требует отдельной настройки у главного администратора.':'Тариф или контекст изменился. Обновите данные и проверьте новую цену перед сохранением.');}
   else if(statusOf(e)&&statusOf(e)!<500&&statusOf(e)!==408&&statusOf(e)!==429){setPending(null);operation.current=null;partner?.onLockChange(false);setError(errorText(e));}
   else setError('Не удалось подтвердить запись. Повторите тот же запрос или обновите данные для сверки. '+errorText(e));}
  finally{lock.current=false;setBusy(false)}
 }
 function save(input:TariffInput){if(!available||lock.current||operation.current||conflict||saved)return;const operationId=crypto.randomUUID();const body=tariffWriteBody(target,operationId,input);if(!body)return;void send({body,operationId});}
 const locked=busy||!!pending||conflict||saved||!available;
 return <section className="panel usd-fee-card"><h2>{target.kind==='country'?'Тариф страны':'Тариф этапа'}</h2>
  {!available?<p className="usd-fee-note" role="status"><Info size={18}/>Тариф пока изменить нельзя: на сервере не настроена валюта или у этапа не указана страна проведения и сезон. {partner?'Обратитесь к главному администратору для настройки исходных данных.':'Сначала укажите этот контекст в соответствующем разделе.'}</p>:<p className="usd-fee-muted">Валюта: <strong>{target.currencyCode}</strong> · {target.currencyExponent} знаков после запятой. {current?'Текущая редакция '+current.revision:'Собственная версия пока не задана.'}</p>}
  {target.kind==='stage'&&<div className="usd-fee-note"><div><strong>Тариф страны</strong><TariffSummary tariff={inherited}/></div><div><strong>Собственная версия этапа</strong><TariffSummary tariff={current}/></div></div>}
  <form onSubmit={e=>{e.preventDefault();save({mode:'SET',base,additional,enabled})}}>
   <fieldset disabled={locked} className="usd-fee-fields"><legend className="sr-only">Настройка цены</legend>
    <label>Первый класс<input inputMode="decimal" autoComplete="off" maxLength={60} value={base} onChange={e=>setBase(e.target.value)} aria-invalid={base!==''&&baseMinor===null} placeholder="0"/></label>
    <label>Каждый дополнительный класс<input inputMode="decimal" autoComplete="off" maxLength={60} value={additional} onChange={e=>setAdditional(e.target.value)} aria-invalid={additional!==''&&additionalClassMinor===null} placeholder="0"/></label>
    <label className="usd-fee-check"><input type="checkbox" checked={enabled} onChange={e=>setEnabled(e.target.checked)}/>Использовать эту редакцию тарифа</label>
    <div className="usd-fee-total"><label>Пример расчёта, классов<select value={count} onChange={e=>setCount(Number(e.target.value))}>{[1,2,3,4,5].map(n=><option key={n}>{n}</option>)}</select></label><div><span>Итого</span><strong>{enabled&&total!==null?formatMinor(total,target.currencyExponent,target.currencyCode):'—'}</strong></div></div>
   </fieldset>
   <p className="usd-fee-muted">Цена считается один раз за первый класс и за каждый дополнительный. Это настройка редакции, не приём оплаты. {target.kind==='stage'?'Выключенная собственная редакция не заменяется тарифом страны автоматически.':''}</p>
   <div className="usd-fee-actions"><button type="submit" className="primary-button" disabled={locked||baseMinor===null||additionalClassMinor===null||total===null}><Save size={16}/>{busy?'Сохранение…':'Сохранить новую редакцию'}</button>
   {target.kind==='stage'&&current&&available&&<button type="button" className="secondary-button" disabled={locked} onClick={()=>setConfirmInherit(true)}>Вернуть тариф страны</button>}</div>
  </form>
  {confirmInherit&&<div className="usd-fee-note" role="alert"><div><strong>Убрать собственный тариф этапа?</strong><p>История сохранится. Для новых расчётов будет выбран тариф страны, если он задан. Это отдельное действие.</p></div><div className="usd-fee-actions"><button className="secondary-button" onClick={()=>setConfirmInherit(false)}>Отмена</button><button className="primary-button" onClick={()=>save({mode:'INHERIT'})}>Подтвердить наследование</button></div></div>}
  {error&&<p className="usd-fee-error" role="alert">{error}</p>}
  {pending&&!busy&&<div className="usd-fee-actions"><button className="primary-button" onClick={()=>void send(pending)}>Повторить тот же запрос</button><button className="secondary-button" onClick={onRefresh}>Сверить с сервером</button></div>}
  {conflict&&<button className="secondary-button" onClick={onRefresh}>Обновить тариф с сервера</button>}
  {saved&&<div role="status" className="usd-fee-note"><span>Редакция сохранена. Обновите карточку для проверки актуального тарифа.</span><button className="secondary-button" onClick={onRefresh}><RefreshCw size={15}/>Обновить карточку</button></div>}
 </section>;
}
