import {useEffect,useLayoutEffect,useRef,useState,type FormEvent} from 'react';
import {ArrowLeft,Plus,X} from 'lucide-react';
import {ActionConfirmation} from '../ActionConfirmation';
import {SearchableSelect} from '../admin/FormComponents';
import {apiGet,apiPost} from '../api';
import {usePublicResource} from '../public/use-public-resource';
import {useRealStock} from './market-stock-context';
import {decodePendingWriteoff,lookupWriteoff,matchesWriteoff,writeoffDraft,writeoffMaxLines,writeoffRejection,
 type WriteoffDraftLine,type WriteoffIntent,type WriteoffReceipt,type WriteoffSku} from './market-writeoff-model';
import './market-writeoffs.css';

type Point={id:string;name:string;isActive:boolean};
type Props={operatorId:string;points:readonly Point[];onChange:()=>void;initialDocument?:string;onCloseDocument?:()=>void};
const endpoint='/market/admin/stock/writeoffs';
const date=new Intl.DateTimeFormat('ru-RU',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Moscow'});
const stamp=(v:string)=>Number.isFinite(Date.parse(v))?date.format(new Date(v)):'';
const normalized=(row:WriteoffSku)=>[row.title,row.variant,row.code].filter(Boolean).join(' · ');
const displayId=(v:string)=>v.slice(0,8).toUpperCase();
const uncertain='Склад не подтвердил списание. Сначала проверьте документ, не создавайте новый.';
const verifyReceipt=(intent:WriteoffIntent)=>apiGet<unknown>(endpoint+'/submitted/'+encodeURIComponent(intent.requestKey));
const total=(intent:WriteoffIntent)=>intent.lines.reduce((a,l)=>a+l.quantity,0);
const dummyValidationKey='00000000-0000-4000-8000-000000000000';

function WriteoffLookup({warehouse,rows,onPick}:{warehouse:string;rows:WriteoffDraftLine[];onPick:(sku:WriteoffSku)=>void}){
 const [query,setQuery]=useState(''),[search,setSearch]=useState('');
 useEffect(()=>{const timer=window.setTimeout(()=>setSearch(query.trim().slice(0,100)),160);return()=>window.clearTimeout(timer)},[query]);
 const look=usePublicResource<{items:WriteoffSku[]}>(endpoint+'/skus?'+new URLSearchParams({warehouse,q:search}));
 const {retry}=look;
 const chosen=new Set(rows.map(row=>row.sku.id));
 const options=new Map((look.failed?[]:look.data?.items??[]).filter(row=>!chosen.has(row.id)).map(row=>[row.id,row]));
 const append=(id:string)=>{const sku=options.get(id);if(sku)onPick(sku)};
 return <div className="usd-writeoff-lookup">
  <label>Добавить товар<SearchableSelect value="" ariaLabel="Товар для списания" placeholder="Название или артикул"
   options={[...options.values()].map(row=>({id:row.id,label:normalized(row)+' · '+row.available+' шт.'}))}
   onQueryChange={setQuery} onChange={append}/></label>
  {look.loading&&<small role="status">Ищем доступные остатки…</small>}
  {look.failed&&<p role="alert">Не удалось загрузить остатки. <button className="secondary-button" type="button" onClick={retry}>Повторить поиск</button></p>}
  {!look.loading&&!look.failed&&look.data?.items.length===0&&<small>{search?'На этом складе нет свободного остатка по запросу.':'На этом складе нет свободного остатка.'}</small>}
 </div>;
}

function ReceiptDetails({document,back}:{document:WriteoffReceipt;back:()=>void}){
 const heading=useRef<HTMLHeadingElement>(null);
 useEffect(()=>{heading.current?.focus({preventScroll:true})},[document.id]);
 return <section className="usd-writeoff-detail" aria-label="Документ списания">
  <button type="button" className="secondary-button usd-writeoff-back" onClick={back}><ArrowLeft size={16} aria-hidden/> К истории</button>
  <header><h2 ref={heading} tabIndex={-1}>Списание № {displayId(document.id)}</h2><p>{document.warehouseName} · {stamp(document.createdAt)} МСК</p></header>
  <dl><div><dt>Сотрудник</dt><dd>{document.actorLabel}</dd></div><div><dt>Причина</dt><dd>{document.reason}</dd></div></dl>
  <ul className="usd-writeoff-register">
   {document.lines.map(row=><li key={row.movementId}><div><strong>{row.title}</strong><small>{row.variant} · {row.skuCode}</small></div>
    <div><strong>−{row.quantity} шт.</strong><small>На полке: {row.onHandAfter} · Резерв: {row.reservedAfter}</small></div></li>)}
  </ul>
  <p><strong>Всего списано: {document.totalUnits} шт.</strong></p>
 </section>;
}

export default function MarketWriteoffs(props:Props){
 const real=useRealStock();
 return real?<StockWriteoffs {...props} key={props.operatorId}/>:null;
}

function StockWriteoffs({operatorId,points,onChange,initialDocument,onCloseDocument}:Props){
 const storageKey='usd:market:pending-writeoff:v1:'+operatorId;
 const active=points.filter(p=>p.isActive);
 const [draft,setDraft]=useState(false),[selectedWarehouse,setWarehouse]=useState('');
 const [rows,setRows]=useState<WriteoffDraftLine[]>([]),[reason,setReason]=useState('');
 const [review,setReview]=useState<WriteoffIntent|null>(null),[validation,setValidation]=useState(false);
 const [pending,setPending]=useState<WriteoffIntent|null|'invalid'>(()=>{
  try{return operatorId?decodePendingWriteoff(sessionStorage.getItem(storageKey)):'invalid'}catch{return 'invalid'}
 });
 const [busy,setBusy]=useState(false),[absent,setAbsent]=useState(false),[error,setError]=useState('');
 const [editingKey,setEditingKey]=useState(''),[searchRevision,setSearchRevision]=useState(0);
 const [page,setPage]=useState(0),[detailId,setDetailId]=useState(initialDocument??''),[freshReceipt,setFreshReceipt]=useState<WriteoffReceipt|null>(null);
 const heading=useRef<HTMLHeadingElement>(null),reviewButton=useRef<HTMLButtonElement>(null),restoreReviewFocus=useRef(false),lock=useRef(false),mounted=useRef(false);
 const warehouseId=selectedWarehouse||(active.length===1?active[0].id:'');
 const warehouse=active.find(p=>p.id===warehouseId);
 const list=usePublicResource<{items:WriteoffReceipt[];hasMore:boolean}>(endpoint+'?page='+page);
 const detail=usePublicResource<WriteoffReceipt>(detailId&&freshReceipt?.id!==detailId?endpoint+'/'+encodeURIComponent(detailId):'');
 const doc=freshReceipt?.id===detailId?freshReceipt:detail.data;
 const preview=warehouse?writeoffDraft(warehouseId,reason,rows,editingKey||dummyValidationKey):null;
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false}},[]);
 useEffect(()=>{if(initialDocument)setDetailId(initialDocument)},[initialDocument]);
 const view=pending?'pending':detailId?'detail':draft?'draft':'history';
 useEffect(()=>{if(view!=='history')heading.current?.focus({preventScroll:true})},[view]);
 // The review footer is replaced by the confirmation. Restore focus only after
 // React has mounted its new submit button, never to the detached trigger.
 useLayoutEffect(()=>{if(!review&&restoreReviewFocus.current){restoreReviewFocus.current=false;reviewButton.current?.focus({preventScroll:true})}},[review]);

 function forget(intent:WriteoffIntent){
  const stored=decodePendingWriteoff(sessionStorage.getItem(storageKey));
  if(!stored||stored==='invalid'||stored.requestKey!==intent.requestKey)throw Error('Сохранённый номер списания изменился. Обновите страницу для сверки.');
  sessionStorage.removeItem(storageKey);
 }
 function posted(intent:WriteoffIntent,result:WriteoffReceipt){
  forget(intent);setPending(null);setAbsent(false);setError('');setEditingKey('');setReview(null);setDraft(false);
  setRows([]);setReason('');setPage(0);setFreshReceipt(result);setDetailId(result.id);list.retry();onChange();
 }
 function editing(intent:WriteoffIntent,message:string){
  // Retain original pending key on disk; reload goes back to reconciliation, not a new debit.
  setPending(null);setAbsent(false);setDraft(true);setReview(null);setValidation(false);setEditingKey(intent.requestKey);
  setWarehouse(intent.warehouseId);setReason(intent.reason);
  // Available quantities are stale; reselect against live availability rather than guessing.
  setRows([]);setSearchRevision(n=>n+1);setError(message+' Выберите позиции заново по текущему остатку.');
 }
 async function submit(intent:WriteoffIntent,replay=false){
  if(lock.current||(replay?(pending===null||pending==='invalid'||pending.requestKey!==intent.requestKey||!absent):Boolean(pending)))return;
  lock.current=true;setBusy(true);setError('');setAbsent(false);
  try{
   if(!replay){
    try{if(!operatorId)throw Error();sessionStorage.setItem(storageKey,JSON.stringify(intent))}
    catch{setError('Браузер не смог сохранить номер списания. Запрос не отправлен.');return}
    setPending(intent);setReview(null);
   }
   let result:unknown;
   try{result=await apiPost<unknown>(endpoint,intent)}catch(e){
    if(!mounted.current)return;
    const reason=writeoffRejection(intent,e);
    if(!reason){setError(uncertain);return}
    const checked=lookupWriteoff(intent,await verifyReceipt(intent));
    if(!mounted.current)return;
    if(checked.state==='posted')posted(intent,checked.document);
    else if(checked.state==='absent')editing(intent,reason);
    else setError(uncertain);
    return;
   }
   if(!mounted.current)return;
   if(matchesWriteoff(intent,result))posted(intent,result);else setError(uncertain);
  }catch{if(mounted.current)setError(uncertain)}
  finally{lock.current=false;if(mounted.current)setBusy(false)}
 }
 async function check(){
  if(!pending||pending==='invalid'||lock.current)return;
  const intent=pending;
  lock.current=true;setBusy(true);setAbsent(false);setError('');
  try{
   const exact=lookupWriteoff(intent,await verifyReceipt(intent));
   if(!mounted.current)return;
   if(exact.state==='posted')posted(intent,exact.document);
   else if(exact.state==='absent')setAbsent(true);
   else setError('Полученный документ не совпал с отправленным. Проверьте историю. Повторной отправки не было.');
  }catch{if(mounted.current)setError('Не удалось проверить документ. Данные и номер сохранены, склад не изменён этой проверкой.')}
  finally{lock.current=false;if(mounted.current)setBusy(false)}
 }
 function start(){setDraft(true);setRows([]);setReason('');setValidation(false);setError('');setFreshReceipt(null);}
 function cancel(){
  setReview(null);setDraft(false);setRows([]);setReason('');setValidation(false);setError('');
  if(editingKey){
   // A previous POST never disappears just because the operator leaves the editor.
   try{setPending(decodePendingWriteoff(sessionStorage.getItem(storageKey)))}catch{setPending('invalid')}
   setEditingKey('');
  }
 }
 function openReview(event:FormEvent<HTMLFormElement>){
  event.preventDefault();if(busy||review)return;
  setValidation(true);setError('');
  if(!preview)return;
  setReview({...preview,requestKey:editingKey||crypto.randomUUID()});
 }
 function pick(sku:WriteoffSku){
  setRows(current=>current.length>=writeoffMaxLines||current.some(row=>row.sku.id===sku.id)?current:[...current,{sku,quantity:'1'}]);
 }
 function editQuantity(id:string,quantity:string){setRows(current=>current.map(row=>row.sku.id===id?{...row,quantity}:row))}
 const closeDetail=()=>{setDetailId('');setFreshReceipt(null);onCloseDocument?.()};
 if(detailId&&!pending){
  return doc?<ReceiptDetails document={doc} back={closeDetail}/>:
   <section aria-label="Документ списания"><button type="button" className="secondary-button" onClick={closeDetail}>К истории</button>
    {detail.loading&&<p role="status">Загружаем документ…</p>}
    {detail.failed&&<p role="alert">Не удалось открыть документ. <button type="button" className="secondary-button" onClick={detail.retry}>Повторить</button></p>}
   </section>;
 }
 return <section className="usd-writeoffs" aria-labelledby="usd-writeoffs-title">
  <header className="usd-writeoff-heading"><h2 tabIndex={-1} ref={heading} id="usd-writeoffs-title">{draft&&!pending?'Новое списание':'Списания со склада'}</h2>
   {!pending&&!draft&&active.length>0&&<button type="button" className="primary-button" onClick={start}><Plus size={16} aria-hidden/> Новое списание</button>}
  </header>
  {!draft&&!pending&&active.length===0&&<p>Создайте действующий склад, чтобы списывать товары.</p>}
  {pending&&<section aria-label="Проверка отправленного списания" className="usd-writeoff-recovery">
   {pending==='invalid'?<p role="alert">Не удалось прочитать сохранённый номер. Сверьте проведённые документы перед новым списанием.</p>:<>
    <h3>Списание ожидает проверки</h3>
    <p>{points.find(p=>p.id===pending.warehouseId)?.name??'Выбранный склад'} · {total(pending)} шт. · {pending.reason}</p>
    <p role="status">{busy?'Запрашиваем подтверждение склада…':absent?'Документ пока не найден. Можно повторить с тем же номером и составом.':'Проверка ничего не списывает.'}</p>
    <div className="usd-writeoff-actions">
     {absent?<><button className="primary-button" type="button" disabled={busy} onClick={()=>void submit(pending,true)}>Повторить то же списание</button>
      <button className="secondary-button" type="button" disabled={busy} onClick={()=>void check()}>Проверить ещё раз</button></>:
      <button className="primary-button" type="button" disabled={busy} onClick={()=>void check()}>Проверить документ</button>}
    </div>
   </>}
  </section>}
  {draft&&!pending&&<form className="usd-market-admin-form usd-writeoff-form" aria-label="Документ списания" onSubmit={openReview}>
   <fieldset disabled={busy||Boolean(review)}>
    <div className="usd-writeoff-form-header">
     <label>Склад<select aria-label="Склад" value={warehouseId} disabled={rows.length>0} onChange={e=>{setWarehouse(e.target.value);setError('')}} required>
      <option value="">Выберите склад</option>{active.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
     </select></label>
     <label>Причина<input value={reason} onChange={event=>setReason(event.target.value)} maxLength={240} placeholder="Например, повреждение при хранении" required/></label>
    </div>
    {rows.length>0&&<small>Чтобы сменить склад, сначала уберите позиции из документа.</small>}
    {warehouse&&rows.length<writeoffMaxLines&&<WriteoffLookup key={`${warehouse.id}:${searchRevision}`} warehouse={warehouse.id} rows={rows} onPick={pick}/>}
    {rows.length>0&&<ul className="usd-writeoff-lines" aria-label="Позиции списания">
     {rows.map(({sku,quantity})=><li key={sku.id}><div><strong>{sku.title}</strong><small>{sku.variant} · {sku.code} · Доступно: {sku.available} шт.</small></div>
      <label>Количество<input inputMode="numeric" value={quantity} maxLength={7} aria-label={'Количество '+sku.code}
       aria-invalid={Boolean(validation&&(!/^[1-9]\d{0,6}$/u.test(quantity)||Number(quantity)>sku.available))} onChange={event=>editQuantity(sku.id,event.target.value)} required/></label>
      <button type="button" className="secondary-button usd-writeoff-remove" aria-label={'Убрать '+sku.code}
       onClick={()=>setRows(current=>current.filter(row=>row.sku.id!==sku.id))}><X size={17} aria-hidden/></button></li>)}
    </ul>}
   </fieldset>
   {review?<ActionConfirmation title="Подтвердите списание" description={`${warehouse?.name??'Выбранный склад'} · ${total(review)} шт. Остатки изменятся сразу.`}
    busy={busy} confirmLabel="Провести списание" onConfirm={()=>void submit(review)} onCancel={()=>{restoreReviewFocus.current=true;setReview(null)}}/>:
    <footer><strong aria-live="polite">{preview?'К списанию: '+total(preview)+' шт.':'Укажите позиции и причину'}</strong>
     <div className="usd-writeoff-actions"><button type="button" className="secondary-button" onClick={cancel}>Отмена</button>
      <button ref={reviewButton} type="submit" className="primary-button">Проверить списание</button></div>
    </footer>}
   {validation&&!preview&&!review&&<p role="alert">Проверьте склад, причину и количество в пределах свободного остатка.</p>}
  </form>}
  {error&&<p role="alert">{error}</p>}
  {(!draft||pending)&&<section aria-label="История списаний">
   <h3>Проведённые списания</h3>
   {list.loading&&!list.data&&<p role="status">Загружаем историю…</p>}
   {list.failed&&<p role="alert">История не загрузилась. <button type="button" className="secondary-button" onClick={list.retry}>Повторить</button></p>}
   {!list.loading&&!list.failed&&list.data?.items.length===0&&<p>Проведённых списаний пока нет.</p>}
   <ul className="usd-writeoff-register">{list.data?.items.map(row=><li key={row.id}><div><strong>{row.warehouseName} · № {displayId(row.id)}</strong>
    <small>{stamp(row.createdAt)} МСК · {row.actorLabel} · {row.totalUnits} шт.</small><small>{row.reason}</small></div>
    <button type="button" className="secondary-button" aria-label={'Открыть списание '+displayId(row.id)} onClick={()=>setDetailId(row.id)}>Открыть</button></li>)}</ul>
   {(page>0||list.data?.hasMore)&&<nav className="usd-writeoff-actions" aria-label="Страницы списаний">
    <button type="button" className="secondary-button" disabled={!page||list.loading} onClick={()=>setPage(value=>value-1)}>Назад</button>
    <button type="button" className="secondary-button" disabled={!list.data?.hasMore||list.loading} onClick={()=>setPage(value=>value+1)}>Дальше</button>
   </nav>}
  </section>}
 </section>;
}
