import {useEffect,useRef,useState,type FormEvent} from 'react';
import {ChevronDown,CheckCircle2,FileText} from 'lucide-react';
import {apiGet,apiPost} from '../api';
import './market-commercial-classification.css';

type MarkingDecision='REQUIRED'|'NOT_REQUIRED';
type MarkingApproval={id:string;revision:number;decision:MarkingDecision;tnVed:string|null;okpd2:string|null;gtin:string|null;evidenceRef:string;createdAt:string};
type FiscalApproval={id:string;revision:number;vatCode:number;markingApprovalId:string;evidenceRef:string;createdAt:string};
type Classification={skuId:string;policyAvailable:boolean;marking:{state:'MISSING'|'STALE'|MarkingDecision;latest:MarkingApproval|null};fiscal:{state:'MISSING'|'STALE'|'POLICY_UNAVAILABLE'|'APPROVED';latest:FiscalApproval|null};commercialState:'DOCUMENTS_MISSING'|'MARKED_SALE_UNAVAILABLE'|'DOCUMENTS_READY'};
// Provider wire codes, not a tax recommendation: https://yookassa.ru/developers/payment-acceptance/receipts/54fz/other-services/parameters-values
const rates:Record<number,string>={1:'Без НДС',2:'0%',3:'10%',4:'20% (историческая)',5:'10/110',6:'20/120 (историческая)',7:'5%',8:'7%',9:'5/105',10:'7/107',11:'22%',12:'22/122'};
const markingLabels={MISSING:'Не указана',STALE:'Требуется повторная сверка',REQUIRED:'Обязательная маркировка',NOT_REQUIRED:'Не требуется'};
const fiscalLabels={MISSING:'Не указан',STALE:'Требуется повторная сверка',POLICY_UNAVAILABLE:'Не подключена кассовая политика',APPROVED:'Подтверждён'};
const errorText=(error:unknown)=>error instanceof Error&&error.message?error.message:'Не удалось сохранить данные. Повторите проверку.';
const path=(skuId:string)=>'/market/admin/stock/skus/'+encodeURIComponent(skuId)+'/classification';
type Draft={decision:''|MarkingDecision;tnVed:string;okpd2:string;gtin:string;evidenceRef:string};
function MarkingForm({view,onSaved,busy,onBusy}:{view:Classification;onSaved:()=>Promise<void>;busy:boolean;onBusy:(v:boolean)=>void}){
 const old=view.marking.latest;
 const [draft,setDraft]=useState<Draft>({decision:old?.decision??'',tnVed:old?.tnVed??'',okpd2:old?.okpd2??'',gtin:old?.gtin??'',evidenceRef:''});
 const [error,setError]=useState(''),[completed,setCompleted]=useState(false);
 const attempt=useRef<{fingerprint:string;requestKey:string}|null>(null);
 const change=(k:keyof Draft,v:string)=>{setDraft(previous=>({...previous,[k]:v}));setError('');};
 async function save(e:FormEvent){e.preventDefault();if(busy||completed||!draft.decision)return;
  const payload={expectedRevision:old?.revision??0,decision:draft.decision,...(draft.tnVed.trim()?{tnVed:draft.tnVed.trim()}:{}),...(draft.okpd2.trim()?{okpd2:draft.okpd2.trim()}:{}),...(draft.decision==='REQUIRED'&&draft.gtin.trim()?{gtin:draft.gtin.trim()}:{}),evidenceRef:draft.evidenceRef.trim()};
  const fingerprint=JSON.stringify(payload);if(attempt.current?.fingerprint!==fingerprint)attempt.current={fingerprint,requestKey:crypto.randomUUID()};
  onBusy(true);setError('');try{await apiPost(path(view.skuId)+'/marking',{...payload,requestKey:attempt.current.requestKey});setCompleted(true);await onSaved();}catch(e){setError(errorText(e));}finally{onBusy(false);}}
 return <form className="usd-market-classification-form" onSubmit={save}>
  <label>Маркировка<select aria-label="Маркировка" value={draft.decision} required disabled={busy||completed} onChange={e=>change('decision',e.target.value)}><option value="">Выберите по документам</option><option value="REQUIRED">Требуется</option><option value="NOT_REQUIRED">Не требуется</option></select></label>
  <div className="usd-market-classification-codes"><label>Код ТН ВЭД<input value={draft.tnVed} disabled={busy||completed} onChange={e=>change('tnVed',e.target.value)} inputMode="numeric" maxLength={10} pattern="[0-9]{10}" placeholder="10 цифр"/></label><label>ОКПД 2<input value={draft.okpd2} disabled={busy||completed} onChange={e=>change('okpd2',e.target.value)} placeholder="00.00.00.000" maxLength={12}/></label></div>
  <small>Достаточно одного подтверждённого кода. Не угадывайте по категории.</small>
  {draft.decision==='REQUIRED'&&<label>GTIN товара<input required value={draft.gtin} disabled={busy||completed} onChange={e=>change('gtin',e.target.value)} inputMode="numeric" maxLength={14} placeholder="Код с документа поставщика"/></label>}
  <label>Документ или заключение<input required value={draft.evidenceRef} disabled={busy||completed} onChange={e=>change('evidenceRef',e.target.value)} minLength={1} maxLength={200} placeholder="Номер документа, дата"/></label>
  {error&&<p role="alert" className="usd-market-classification-error">{error}</p>}
  <button className="primary-button" type="submit" disabled={busy||completed||!draft.decision||!draft.evidenceRef.trim()||(!draft.tnVed.trim()&&!draft.okpd2.trim())||(draft.decision==='REQUIRED'&&!draft.gtin.trim())}>{busy?'Сохраняем…':'Подтвердить маркировку'}</button>
 </form>;
}
function FiscalForm({view,onSaved,busy,onBusy}:{view:Classification;onSaved:()=>Promise<void>;busy:boolean;onBusy:(v:boolean)=>void}){
 const [rate,setRate]=useState(''),[evidence,setEvidence]=useState(''),[error,setError]=useState(''),[completed,setCompleted]=useState(false);
 const attempt=useRef<{fingerprint:string;requestKey:string}|null>(null);
 async function save(e:FormEvent){e.preventDefault();const mark=view.marking.latest;if(busy||completed||!mark||!rate)return;
  const payload={expectedRevision:view.fiscal.latest?.revision??0,expectedMarkingApprovalId:mark.id,vatCode:Number(rate),evidenceRef:evidence.trim()};
  const fingerprint=JSON.stringify(payload);if(attempt.current?.fingerprint!==fingerprint)attempt.current={fingerprint,requestKey:crypto.randomUUID()};
  onBusy(true);setError('');try{await apiPost(path(view.skuId)+'/fiscal',{...payload,requestKey:attempt.current.requestKey});setCompleted(true);await onSaved();}catch(e){setError(errorText(e));}finally{onBusy(false);}}
 return <form className="usd-market-classification-form" onSubmit={save}>
  <label>Ставка НДС<select aria-label="Ставка НДС" value={rate} onChange={e=>setRate(e.target.value)} required disabled={busy||completed}><option value="">Выберите по учетной политике</option>{[1,2,7,8,3,11,9,10,5,12,4,6].map(code=><option key={code} value={code}>{rates[code]}</option>)}</select></label>
  <label>Документ или заключение<input required value={evidence} onChange={e=>setEvidence(e.target.value)} maxLength={200} disabled={busy||completed} placeholder="Номер документа, дата"/></label>
  {error&&<p role="alert" className="usd-market-classification-error">{error}</p>}<button type="submit" className="primary-button" disabled={busy||completed||!rate||!evidence.trim()}>Сохранить ставку НДС</button>
 </form>;
}
function ClassificationPanel({skuId}:{skuId:string}){
 const [view,setView]=useState<Classification|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[editing,setEditing]=useState<'marking'|'fiscal'|null>(null);
 const generation=useRef(0);
 const load=async()=>{const current=++generation.current;setError('');setLoading(true);try{const next=await apiGet<Classification>(path(skuId));if(generation.current===current){if(next.skuId!==skuId)throw new Error('Вариант изменился. Обновите данные.');setView(next);}}catch(e){if(generation.current===current){setView(null);setError(errorText(e));}}finally{if(generation.current===current)setLoading(false);}};
 useEffect(()=>{void load();return()=>{generation.current++;};},[skuId]);
 const saved=async()=>{setEditing(null);await load();};
 if(loading&&!view)return <p role="status">Проверяем документы…</p>;
 if(!view)return <div><p role="alert">{error||'Документы недоступны.'}</p><button className="secondary-button compact" type="button" onClick={()=>void load()}>Повторить</button></div>;
 const markReady=view.marking.state==='REQUIRED'||view.marking.state==='NOT_REQUIRED';
 return <div className="usd-market-classification-content">
  <p className="usd-market-classification-note" role="status">{view.commercialState==='DOCUMENTS_READY'?<><CheckCircle2 size={17} aria-hidden/> Документы в порядке. Открытие продаж проверяется отдельно.</>:view.commercialState==='MARKED_SALE_UNAVAILABLE'?'Маркировка подтверждена. Продажа этой позиции закрыта до подключения проверенного кассового контура.':'Заполните два раздела по документам, чтобы подготовить товар к продаже.'}</p>
  <div className="usd-market-classification-step"><div><strong>1. Маркировка</strong><small>{markingLabels[view.marking.state]}{view.marking.latest?.tnVed?' · '+view.marking.latest.tnVed:''}</small>{view.marking.latest&&<small>Документ: {view.marking.latest.evidenceRef}</small>}</div><button type="button" className="secondary-button compact" disabled={busy||loading||editing==='fiscal'} onClick={()=>setEditing(editing==='marking'?null:'marking')}>{editing==='marking'?'Закрыть':markReady?'Изменить':'Заполнить'}</button></div>
  {editing==='marking'&&<MarkingForm key={view.marking.latest?.revision??0} view={view} onSaved={saved} busy={busy} onBusy={setBusy}/>}
  <div className="usd-market-classification-step"><div><strong>2. Налоговая ставка</strong><small>{fiscalLabels[view.fiscal.state]}{view.fiscal.state==='APPROVED'&&view.fiscal.latest?' · '+rates[view.fiscal.latest.vatCode]:''}</small>{view.fiscal.latest&&<small>Документ: {view.fiscal.latest.evidenceRef}</small>}</div><button type="button" className="secondary-button compact" disabled={busy||loading||!view.policyAvailable||!markReady||editing==='marking'} onClick={()=>setEditing(editing==='fiscal'?null:'fiscal')}>{editing==='fiscal'?'Закрыть':view.fiscal.state==='APPROVED'?'Изменить':'Заполнить'}</button></div>
  {editing==='fiscal'&&<FiscalForm key={view.fiscal.latest?.revision??0} view={view} onSaved={saved} busy={busy} onBusy={setBusy}/>}
  {!view.policyAvailable&&<small>НДС можно подтвердить после подключения учётной политики кассы. Маркировку можно указать сейчас.</small>}
  <button className="usd-market-text-action" type="button" disabled={loading||busy} onClick={()=>{setEditing(null);void load();}}>Обновить статус</button>
 </div>;
}
/** Collapsed by default, so browsing a product with many variants makes no approval requests. */
export function MarketCommercialClassification({skuId,code}:{skuId:string;code:string}){
 const [open,setOpen]=useState(false);
 return <details className="usd-market-classification" onToggle={e=>setOpen(e.currentTarget.open)}><summary aria-label={'Документы для продажи: '+code}><FileText size={16} aria-hidden/> Документы для продажи <ChevronDown size={16} className="usd-market-classification-chevron" aria-hidden/></summary>{open&&<ClassificationPanel key={skuId} skuId={skuId}/>}</details>;
}
