import {useEffect,useState} from 'react';
import {CheckCircle2,ChevronDown,Clock3} from 'lucide-react';
import {apiGet} from '../api';

const refundLedgerReasons={
 HISTORY_UNAVAILABLE:'Не подключён режим учёта возвратов.',
 MERCHANT_UNCONFIGURED:'Не настроен магазин для кассовой сверки.',
 EVIDENCE_NOT_ACCEPTED:'Не принято независимое чтение возврата и чека.',
 LEDGER_NOT_ACCEPTED:'Не принят локальный учёт подтверждённого возврата.',
 REFERENCES_IDENTICAL:'Для чтения и учёта нужны два отдельных допуска.',
 POLICY_MISMATCH:'Допуск учёта не соответствует текущей кассовой политике.',
} as const;
type RefundLedgerState='CONFIGURED'|keyof typeof refundLedgerReasons;
function refundLedgerReason(state:unknown){
 return typeof state==='string'&&Object.hasOwn(refundLedgerReasons,state)?refundLedgerReasons[state as keyof typeof refundLedgerReasons]:'Не получена проверка учёта возврата.';
}
type Readiness={externalRefundLedgerState?:RefundLedgerState;merchantConfigured:boolean;deliveryConfigured:boolean;fulfillmentConfigured:boolean;acceptedContract:boolean;storefrontOpen:boolean;externalVerified:false};
export function MarketCommercialReadiness({go}:{go:(path:string)=>void}){
 const [open,setOpen]=useState(false),[data,setData]=useState<Readiness|null>(null),[failed,setFailed]=useState(false),[revision,setRevision]=useState(0);
 useEffect(()=>{if(!open)return;let active=true;setFailed(false);setData(null);apiGet<Readiness>('/market/admin/commercial/readiness').then(value=>{if(active)setData(value);},()=>{if(active)setFailed(true);});return()=>{active=false;};},[open,revision]);
 return <details className="usd-market-readiness" onToggle={event=>setOpen(event.currentTarget.open)}><summary>Готовность к продаже <ChevronDown size={16} aria-hidden/></summary>
  {open&&<div className="usd-market-readiness-body">{failed?<p role="alert">Не удалось проверить настройки. <button className="usd-market-text-action" type="button" onClick={()=>setRevision(n=>n+1)}>Повторить</button></p>:!data?<p role="status">Проверяем настройки…</p>:<>
   <p role="status"><strong>{data.storefrontOpen?'Витрина открыта':'Витрина закрыта'}</strong></p><dl>{([['merchantConfigured','ЮKassa'],['deliveryConfigured','СДЭК'],['fulfillmentConfigured','Выдача и сверка'],['acceptedContract','Допуск продаж']] as const).map(([field,label])=><div key={field}><dt>{label}</dt><dd>{data[field]?<><CheckCircle2 size={15} aria-hidden/> {field==='acceptedContract'?'Указан':'Параметры указаны'}</>:<><Clock3 size={15} aria-hidden/> Не готово</>}</dd></div>)}<div><dt>Полный возврат после выдачи</dt><dd>{data.externalRefundLedgerState==='CONFIGURED'?<><CheckCircle2 size={15} aria-hidden/> Параметры указаны</>:<><Clock3 size={15} aria-hidden/> Не готово</>}</dd></div></dl>{data.externalRefundLedgerState!=='CONFIGURED'&&<small>{refundLedgerReason(data.externalRefundLedgerState)}</small>}<small>Проверено наличие серверных настроек, не состояние внешних кабинетов. Касса, маркировка и доставка принимаются отдельной реальной проверкой.</small>
   <button type="button" className="secondary-button compact" onClick={()=>go('/admin/market?tab=settings')}>Настройки витрины</button></>}</div>}
 </details>;
}
