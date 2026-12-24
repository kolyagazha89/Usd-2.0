import {useStockBase} from './market-stock-context';
import {useState,type FormEvent} from 'react';
import {usePublicResource} from '../public/use-public-resource';
import {marketTime} from './market-model';
import {stateLabel,actionLabel,units,validReason,type Document,type Operation,type Intent} from './transfer-document';

type Detail=Document&{operations:Operation[];hasMore:boolean};
export default function TransferDetail({id,submit,back}:{id:string;submit:(v:Intent)=>void;back:()=>void}){
 const endpoint=useStockBase()+'/transfer-documents';
 const [page,setPage]=useState(0),[kind,setKind]=useState<'RECEIVE'|'RETURN'|null>(null),[reason,setReason]=useState(''),[counts,setCounts]=useState<Record<string,string>>({});
 const res=usePublicResource<Detail>(endpoint+'/'+encodeURIComponent(id)+'?page='+page);
 const d=res.data;
 function choose(k:'RECEIVE'|'RETURN'){setKind(k);setReason('');setCounts({})}
 const selected=(d?.lines??[]).filter(l=>!!counts[l.id]&&counts[l.id]!=='0').map(l=>({lineId:l.id,quantity:units(counts[l.id])}));
 const valid=selected.length>0&&selected.every(s=>s.quantity>0&&s.quantity<=(d?.lines.find(l=>l.id===s.lineId)?.remaining??0))&&validReason(reason);
 const post=(e:FormEvent)=>{e.preventDefault();if(!res.loading&&!res.failed&&valid&&kind)submit({documentId:id,kind,reason:reason.trim(),lines:selected})};
 return <div className="usd-move-detail"><div><button type="button" className="secondary-button" onClick={back}>К накладным</button></div>
 {res.loading&&!d&&<p role="status">Открываем накладную…</p>}{res.failed&&<p role="alert">Не удалось обновить накладную. <button className="secondary-button" onClick={res.retry}>Повторить</button></p>}
 {d&&<><header><small>{stateLabel(d)} · {marketTime(d.createdAt)}</small><h3>{d.from.name} → {d.to.name}</h3><span>Накладная № {d.id.slice(0,8)}</span></header>
 <ul className="usd-move-list" aria-label="Строки накладной">{d.lines.map(l=><li key={l.id}><div><strong>{l.sku.product.title}</strong><small>{l.sku.variant} · {l.sku.code}</small></div>
 <dl>{[['Отправлено',l.sentQuantity],['Принято',l.received],['Возвращено',l.returned],['В пути',l.remaining]].map(([label,n])=><div key={label}><dt>{label}</dt><dd>{n}</dd></div>)}</dl></li>)}</ul>
 {!kind&&d.totals.remaining>0&&!res.failed&&<div className="garage-journal-actions"><button type="button" className="primary-button" onClick={()=>choose('RECEIVE')}>Принять на складе</button><button type="button" className="secondary-button" onClick={()=>choose('RETURN')}>Оформить возврат</button></div>}
 {kind&&d.totals.remaining>0&&<form className="usd-market-admin-form" aria-label={actionLabel[kind]} onSubmit={post}><h4>{actionLabel[kind]}</h4>
 <p>{kind==='RECEIVE'?'Укажите, сколько фактически приняли на складе получения.':'Укажите только товар, который физически вернулся отправителю.'} Остальное останется в пути.</p>
 {d.lines.filter(l=>l.remaining>0).map(l=><label key={l.id}>{l.sku.product.title} · {l.sku.variant}<small>{l.sku.code} · В пути: {l.remaining} шт.</small>
 <input aria-label={actionLabel[kind]+', '+l.sku.code} inputMode="numeric" placeholder="0" maxLength={7} value={counts[l.id]??''}
 aria-invalid={Boolean(counts[l.id]&&counts[l.id]!=='0'&&(!units(counts[l.id])||units(counts[l.id])>l.remaining))} onChange={e=>setCounts({...counts,[l.id]:e.target.value})}/></label>)}
 <label>Основание<input required maxLength={240} value={reason} onChange={e=>setReason(e.target.value)}/></label>
 <div className="garage-journal-actions"><button className="primary-button" disabled={!valid||res.loading||res.failed}>{kind==='RECEIVE'?'Подтвердить приёмку':'Подтвердить возврат'}</button>
 <button type="button" className="secondary-button" onClick={()=>setKind(null)}>Отмена</button></div></form>}
 <h4>История движения</h4><ol className="usd-move-history">{d.operations.map(op=><li key={op.id}><strong>{actionLabel[op.kind]}</strong> · {marketTime(op.createdAt)}<p>{op.reason}</p>
 <ul>{op.lines.map(l=><li key={l.lineId}>{d.lines.find(s=>s.id===l.lineId)?.sku.code??'Артикул'}: {l.quantity} шт. · в пути после операции: {l.remainingAfter}</li>)}</ul></li>)}</ol>
 {(page>0||d.hasMore)&&<div className="garage-journal-actions"><button className="secondary-button" disabled={page===0} onClick={()=>setPage(page-1)}>Предыдущие операции</button><button className="secondary-button" disabled={!d.hasMore} onClick={()=>setPage(page+1)}>Следующие операции</button></div>}
 </>}</div>;
}
