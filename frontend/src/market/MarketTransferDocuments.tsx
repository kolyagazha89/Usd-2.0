import {useStockBase,useRealStock} from './market-stock-context';
import {useRef,useState} from 'react';
import {apiPost} from '../api';
import {usePublicResource} from '../public/use-public-resource';
import {marketTime} from './market-model';
import Dispatch from './TransferDispatch';
import Detail from './TransferDetail';
import {actionLabel,confirms,isPending,stateLabel,writeRequest,type Point,type Variant,type Document,type Intent,type Pending,type Operation} from './transfer-document';
import './transfer-documents.css';
function loadPending(key:string):Pending|null|'invalid'{
 try{const item=sessionStorage.getItem(key);if(!item)return null;const p=JSON.parse(item);return isPending(p)?p:'invalid'}catch{return 'invalid'}
}
export default function MarketTransferDocuments({operatorId,dispatchEnabled,points,variants,onChange}:{operatorId:string;dispatchEnabled:boolean;points:Point[];variants:Variant[];onChange:()=>void}){
 const endpoint=useStockBase()+'/transfer-documents';const realStock=useRealStock();
 const storage=(realStock?'usd:market:stock-transfer:v1:':'usd:market:test-transfer:v1:')+operatorId;
 const [pending,setPending]=useState<Pending|null|'invalid'>(()=>loadPending(storage)),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [page,setPage]=useState(0),[open,setOpen]=useState(true),[draft,setDraft]=useState(false),[id,setId]=useState<string|null>(null),[revision,setRevision]=useState(0);
 const lock=useRef(false);
 const list=usePublicResource<{items:Document[];hasMore:boolean;dispatchEnabled:boolean}>(endpoint+'?page='+page+(open?'&open=1':''));
 const canDispatch=dispatchEnabled&&list.data?.dispatchEnabled===true&&!list.failed;
 const [rejected,setRejected]=useState(false);
 const apply=async(intent?:Intent)=>{
  if(lock.current||pending==='invalid'||(intent&&pending)||(!intent&&!pending)||(!pending&&intent?.kind==='DISPATCH'&&!canDispatch))return;
  const retry=Boolean(pending);
  const p:Pending=pending||{...intent!,requestKey:crypto.randomUUID()};
  if(!isPending(p)){setError('Проверьте позиции и основание операции.');return}
  lock.current=true;setBusy(true);setError('');setNotice('');setRejected(false);
  try{
   try{sessionStorage.setItem(storage,JSON.stringify(p))}catch{setError('Браузер не может сохранить номер операции. Товар не отправлен. Разрешите хранилище вкладки и повторите.');return}
   setPending(p);
   const request=writeRequest(p,endpoint);
   const receipt=await apiPost<Operation>(request.path,request.body);
   if(!confirms(p,receipt))throw new Error('Без подтверждения');
   sessionStorage.removeItem(storage);setPending(null);setDraft(false);setId(receipt.documentId);setRevision(r=>r+1);
   setNotice({DISPATCH:'Накладная отправлена.',RECEIVE:'Приёмка подтверждена.',RETURN:'Возврат подтверждён.'}[p.kind]);setPage(0);list.retry();onChange();
  }catch(e){
   const code=(e as {status?:number}|null)?.status;
   const known=[400,403,404,409,422].includes(code??0);
   if(known&&!retry){sessionStorage.removeItem(storage);setPending(null);setError(e instanceof Error?e.message:'Склад отклонил операцию. Измените накладную.');list.retry();if(code===409){if(p.kind!=='DISPATCH')setRevision(r=>r+1);onChange()}}
   else{setRejected(Boolean(known));setError(known?'Склад не подтвердил повтор. Проверьте историю движения до новой операции.':'Ответ склада не получен. Не отправляйте новую операцию: повторите прежнюю с тем же номером.')}
  }finally{lock.current=false;setBusy(false)}
 };
 const refreshing=()=>{setNotice('');setError('')};
 return <section className="usd-move-docs" aria-label="Накладные на перемещение">
 <header><p className="usd-move-eyebrow">Склад / Перемещения</p><h3>Накладные на перемещение</h3></header>
 {notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}
 {pending==='invalid'&&<p role="alert">Не удалось прочитать сохранённую операцию. Сверьте историю накладных перед продолжением в новой вкладке.</p>}
 {pending&&pending!=='invalid'&&<aside className="usd-move-pending" aria-label="Неподтверждённая операция"><b>{busy?'Ожидаем склад':'Нужно подтверждение склада'}</b><p>{actionLabel[pending.kind]} · {pending.lines.length} поз. · {pending.lines.reduce((a,l)=>a+l.quantity,0)} шт.</p><p>{pending.reason}</p>
 <button type="button" className="primary-button" disabled={busy} onClick={()=>void apply()}>{busy?'Проверяем…':'Проверить ту же операцию'}</button>
 {rejected&&<small>Откройте список накладных в отдельной вкладке и сверьте фактическое движение.</small>}</aside>}
 <div hidden={Boolean(pending)}>
 {id?<Detail key={id+':'+revision} id={id} submit={v=>void apply(v)} back={()=>{setId(null);refreshing()}}/>:
 draft&&canDispatch?<Dispatch points={points} variants={variants} submit={v=>void apply(v)} cancel={()=>setDraft(false)}/>:
 <><div className="usd-move-toolbar"><div role="group" aria-label="Показать накладные">{[[true,'В работе'],[false,'Все накладные']].map(([value,label])=><button type="button" key={String(label)} aria-pressed={open===value} className="secondary-button" onClick={()=>{setOpen(value===true);setPage(0)}}>{String(label)}</button>)}</div>
 {canDispatch&&points.filter(p=>p.isActive).length>=2&&<button type="button" className="primary-button" onClick={()=>{setDraft(true);refreshing()}}>Новая накладная</button>}</div>
 {canDispatch&&points.filter(p=>p.isActive).length<2&&<p>Для отправки нужны две активные точки.</p>}
 {list.loading&&!list.data&&<p role="status">Загружаем накладные…</p>}{list.failed&&<p role="alert">Не удалось обновить список. <button className="secondary-button" onClick={list.retry}>Повторить</button></p>}
 {list.data?.items.length===0&&<p>{open?'Накладных в пути нет.':'Накладных пока нет.'}</p>}
 <ul className="usd-move-list">{list.data?.items.map(d=><li key={d.id}><div><small>{stateLabel(d)} · {marketTime(d.createdAt)}</small><strong>{d.from.name} → {d.to.name}</strong><small>№ {d.id.slice(0,8)} · {d.lines.length} поз.</small></div>
 <div><b>В пути: {d.totals.remaining} из {d.totals.sent} шт.</b><button type="button" className="secondary-button" aria-label={'Открыть накладную '+d.id.slice(0,8)} onClick={()=>{setId(d.id);refreshing()}}>Открыть</button></div></li>)}</ul>
 {(page>0||list.data?.hasMore)&&<nav aria-label="Страницы накладных" className="garage-journal-actions"><button className="secondary-button" disabled={!page} onClick={()=>setPage(page-1)}>Назад</button><button className="secondary-button" disabled={!list.data?.hasMore} onClick={()=>setPage(page+1)}>Дальше</button></nav>}</>}
 </div></section>;
}
