import {ShieldCheck} from 'lucide-react';
import {formatMinor} from '../admin/country-tariff-model';
import {feeSummaryView,type FeeQuoteState} from './entry-fee-view';
import './entry-fee-summary.css';
export function EntryFeeQuoteSummary({state,retry,compact=false}:{state:FeeQuoteState;retry:()=>void;compact?:boolean}){
 if(state.kind==='idle'||state.kind==='disabled')return <div className="entry-fee-legacy"><ShieldCheck size={18}/><div><strong>Онлайн-заявка бесплатная</strong><p>Оплата участия — на месте проведения соревнования.</p></div></div>;
 if(state.kind==='loading')return <div className="entry-fee-status" role="status">Рассчитываем стоимость участия…</div>;
 if(state.kind==='error')return <div className="entry-fee-status" role="alert"><strong>Стоимость участия недоступна</strong><p>Не удалось подтвердить тариф. Повторите расчёт, чтобы отправить заявку.</p><button type="button" className="secondary-button compact" onClick={retry}>Повторить расчёт</button></div>;
 if(state.kind!=='quoted')return null;
 const {quote:q}=state,fmt=(n:string)=>formatMinor(n,q.currency.exponent,q.currency.code);
 return <section className="entry-fee-quote" aria-label="Стоимость участия"><div className="entry-fee-heading"><span>Итого к оплате на инспекции</span><strong aria-live="polite">{fmt(q.totalMinor)}</strong></div>{!compact&&<dl>{q.lines.map(line=><div key={line.kind}><dt>{line.kind==='BASE'?'Первый класс':`Дополнительные классы × ${line.quantity}`}</dt><dd>{fmt(line.totalMinor)}</dd></div>)}</dl>}<p>{q.status==='NO_PAYMENT_REQUIRED'?'Оплата не требуется.':'Оплата на инспекции, онлайн оплачивать ничего не нужно.'}</p></section>;
}
export default function EntryFeeSummary({fee}:{fee:unknown}){
 const view=feeSummaryView(fee);
 return <section className="entry-fee-owner" aria-label="Оплата участия" data-tone={view.tone}><span>Оплата участия</span><strong>{view.label}</strong>{view.due&&<div><span>К оплате</span><b>{view.due}</b></div>}{view.credit&&<div><span>Переплата</span><b>{view.credit}</b></div>}{view.assessed&&<div><span>Начислено</span><b>{view.assessed}</b></div>}{view.collected&&<div><span>Оплачено</span><b>{view.collected}</b></div>}{view.hint&&<p>{view.hint}</p>}</section>;
}
