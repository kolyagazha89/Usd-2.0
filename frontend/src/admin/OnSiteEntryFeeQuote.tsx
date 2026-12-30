import {useEffect,useState} from 'react';
import {apiPost} from '../api';
import {isVenueLan} from '../venue-runtime';
import {formatMinor} from './country-tariff-model';
import {feeSubmission,parseOnSiteQuote,quoteSelection,onsiteQuoteConflictMessage,type OnSiteQuote,type OnSiteSelection} from './inspection-entry-fee-model';
import './inspection-entry-fee.css';

type QuoteRead={key:string;refresh:number;value:OnSiteQuote|null;error:string};
export function useOnSiteEntryFee(input:OnSiteSelection){
 const key=quoteSelection(input),venue=isVenueLan();
 const [refresh,setRefresh]=useState(0),[read,setRead]=useState<QuoteRead|null>(null),[consent,setConsent]=useState(''),[activeKey,setActiveKey]=useState(key);
 if(activeKey!==key){setActiveKey(key);setRead(null);setConsent('');}
 const current=activeKey===key&&key&&read?.key===key&&read.refresh===refresh?read:null;
 useEffect(()=>{if(!key||venue)return;let active=true;
  const timer=window.setTimeout(()=>void apiPost<unknown>('/registrations/on-site/fee-quote',{stageId:input.stageId,carId:input.carId,participantId:input.participantId,classIds:[...input.classIds]}).then(response=>{
   if(!active)return;const value=parseOnSiteQuote(response,input);setRead({key,refresh,value,error:value?'':'Сервер не подтвердил точную стоимость. Повторите расчёт.'});
  }).catch(error=>{if(active)setRead({key,refresh,value:null,error:onsiteQuoteConflictMessage(error)||(error instanceof Error?error.message:'Стоимость не рассчитана. Повторите расчёт.')})}),180);
  return()=>{active=false;window.clearTimeout(timer)};
 },[key,refresh,venue]);
 const value:OnSiteQuote|null=venue?{status:'DISABLED'}:current?.value??null;
 const confirmationKey=value?.status==='QUOTED'?JSON.stringify([key,refresh,value.quote.digest]):'';
 const confirmed=!!confirmationKey&&consent===confirmationKey;
 const fields=key?feeSubmission(value,confirmed):null;
 return {value,fields,venue,key,confirmed,loading:Boolean(key&&!venue&&!current),error:current?.error??'',confirm:(yes:boolean)=>setConsent(yes?confirmationKey:''),retry:()=>{setConsent('');setRefresh(n=>n+1)}};
}
type OnSiteRead=ReturnType<typeof useOnSiteEntryFee>;
export default function OnSiteEntryFeeQuote({fee,disabled=false}:{fee:OnSiteRead;disabled?:boolean}){
 if(!fee.key)return null;
 if(fee.venue)return <div className="usd-inspection-fee-note" role="status">Локальный сервер: расчёт и фиксация оплаты здесь недоступны. Регистрация продолжится без записи оплаты.</div>;
 if(fee.loading)return <div className="usd-inspection-fee-note" role="status">Рассчитываем стоимость участия…</div>;
 if(fee.error||!fee.value)return <section className="usd-inspection-fee-note" role="alert"><div><strong>Стоимость участия не подтверждена</strong><p>{fee.error||'Повторите расчёт.'}</p></div><button className="secondary-button compact" type="button" disabled={disabled} onClick={fee.retry}>Повторить расчёт</button></section>;
 if(fee.value.status==='DISABLED')return null;
 const q=fee.value.quote,amount=(v:string)=>formatMinor(v,q.currency.exponent,q.currency.code);
 return <section className="usd-inspection-fee-card" aria-label="Стоимость регистрации"><h3>Стоимость участия</h3><div className="usd-inspection-fee-lines">
 {q.lines.map(line=><div key={line.kind}><span>{line.kind==='BASE'?'Первый класс':'Дополнительные классы'}{line.quantity>1?' × '+line.quantity:''}{line.quantity>1&&<small>Цена за класс: {amount(line.unitMinor)}</small>}</span><strong>{amount(line.totalMinor)}</strong></div>)}
 <div className="usd-inspection-fee-total"><span>Итого</span><strong>{amount(q.totalMinor)}</strong></div></div>
 <p className="field-help">{q.status==='NO_PAYMENT_REQUIRED'?'По этой редакции тарифа оплата не требуется.':'Оплата фиксируется отдельно на инспекции после фактического получения средств. Регистрация не означает оплату.'}</p>
 <label className="checkbox-row"><input type="checkbox" checked={fee.confirmed} disabled={disabled} onChange={event=>fee.confirm(event.target.checked)}/><span>Стоимость показана участнику и подтверждена для этой регистрации.</span></label>
 </section>;
}
