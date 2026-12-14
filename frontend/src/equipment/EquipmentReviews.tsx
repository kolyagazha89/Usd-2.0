import {useState,type FormEvent} from 'react';
import {MessageSquareText} from 'lucide-react';
import {apiDelete,apiPatch,apiPut} from '../api';
import {Link} from '../public/PremiumUI';
import {stageDate} from '../public/premium-model';
import {usePublicResource} from '../public/use-public-resource';
import './equipment-reviews.css';

type State='PENDING'|'PUBLISHED'|'HIDDEN';
type Review={id:string;rating:number;body:string;publishedAt:string|null};
type PrivateReview=Review&{state:State;revision:number;decisionReason:string|null};
type QueueReview=PrivateReview&{catalogId:string;modelName:string|null};
type Listing={items:Review[];count:number;average:number|null;hasMore:boolean};
const names={PENDING:'На рассмотрении',PUBLISHED:'Опубликован',HIDDEN:'Скрыт редакцией'} as const;
const decimal=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:1});

function ReviewEditor({path,initial,refresh}:{path:string;initial:PrivateReview|null;refresh:(message:string)=>void}){
 const [rating,setRating]=useState(initial?.rating??0),[body,setBody]=useState(initial?.body??''),[consent,setConsent]=useState(false);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[remove,setRemove]=useState(false);
 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault();if(busy||!consent||!rating||body.trim().length<20)return;
  setBusy(true);setError('');
  try{await apiPut(path,{rating,body,consent:true});refresh('Отзыв отправлен редакции.')}
  catch(e){setError(e instanceof Error?e.message:'Не удалось сохранить отзыв.')}
  finally{setBusy(false)}
 }
 async function deleteOwn(){
  if(!remove||busy)return;
  setBusy(true);setError('');
  try{await apiDelete(path);refresh('Ваш отзыв удалён.')}
  catch(e){setError(e instanceof Error?e.message:'Не удалось удалить отзыв.')}
  finally{setBusy(false);setRemove(false)}
 }
 return <form className="usd-equipment-review-form" aria-label="Ваш отзыв об оборудовании" onSubmit={event=>void submit(event)}>
  <h3>{initial?'Ваш отзыв':'Поделитесь опытом использования'}</h3>
  {initial&&<p role="status">{names[initial.state]}{initial.decisionReason?' · '+initial.decisionReason:''}</p>}
  <label>Оценка<select value={rating} onChange={event=>setRating(Number(event.target.value))} disabled={busy}>
   <option value={0}>Выберите оценку</option>{[5,4,3,2,1].map(n=><option key={n} value={n}>{n} из 5</option>)}
  </select></label>
  <label>Опыт использования<textarea rows={4} maxLength={2000} value={body} onChange={event=>setBody(event.target.value)}
   placeholder="В какой системе использовали модель? Что понравилось и что не подошло?" disabled={busy}/></label>
  <label className="usd-equipment-review-consent"><input type="checkbox" checked={consent} disabled={busy} onChange={event=>setConsent(event.target.checked)}/>
   После проверки отзыв будет виден всем без данных аккаунта. Не указывайте контакты.</label>
  {error&&<p role="alert">{error}</p>}
  <div className="u-actions"><button type="submit" className="u-btn u-primary" disabled={busy||!rating||!consent||body.trim().length<20}>Отправить редакции</button>
   {initial&&(remove?<><button type="button" className="u-btn u-quiet" onClick={()=>void deleteOwn()} disabled={busy}>Подтвердить удаление</button>
    <button type="button" className="u-btn u-quiet" onClick={()=>setRemove(false)} disabled={busy}>Оставить отзыв</button></>:
    <button type="button" className="u-btn u-quiet" onClick={()=>setRemove(true)} disabled={busy}>Удалить свой отзыв</button>)}</div>
 </form>;
}

export function PublicEquipmentReviews({id,accountId}:{id:string;accountId?:string}){
 const [page,setPage]=useState(0),[editing,setEditing]=useState(false),[notice,setNotice]=useState('');
 const path='/equipment/'+encodeURIComponent(id)+'/reviews';
 const pub=usePublicResource<Listing>(path+'?page='+page);
 const mine=usePublicResource<{review:PrivateReview|null}>(accountId&&editing?path+'/me':'');
 function refresh(message:string){mine.retry();pub.retry();setEditing(false);setPage(0);setNotice(message)}
 return <section className="u-panel public-equipment-card usd-equipment-reviews" id="equipment-reviews" aria-label="Отзывы об оборудовании">
  <h2><MessageSquareText size={22} aria-hidden/> Отзывы</h2>
  <p>Личный опыт пользователей. Отзывы не подтверждают покупку и не влияют на спортивные результаты.</p>
  {pub.loading&&!pub.data&&<p role="status">Загружаем отзывы…</p>}
  {pub.failed&&<p role="alert">Не удалось загрузить отзывы. <button className="u-btn u-quiet" onClick={pub.retry}>Повторить</button></p>}
  {pub.data&&(pub.data.count>0?<p role="status"><strong>{decimal.format(pub.data.average??0)} из 5</strong> · оценок: {pub.data.count}</p>:
   <p>Опубликованных отзывов пока нет.</p>)}
  {pub.data?.items.length?<ul className="public-equipment-items usd-equipment-review-list">{pub.data.items.map(review=><li key={review.id}>
   <strong>{review.rating} из 5</strong> {review.publishedAt&&<time dateTime={review.publishedAt}>{stageDate(review.publishedAt)}</time>}
   <p>{review.body}</p>
  </li>)}</ul>:null}
  {(page>0||pub.data?.hasMore)&&<nav className="u-actions" aria-label="Страницы отзывов">
   <button className="u-btn u-quiet" onClick={()=>setPage(value=>value-1)} disabled={!page}>Назад</button>
   <button className="u-btn u-quiet" onClick={()=>setPage(value=>value+1)} disabled={!pub.data?.hasMore}>Дальше</button>
  </nav>}
  {!accountId?<Link className="u-btn u-quiet" to={'/login?next='+encodeURIComponent('/equipment/'+id)}>Войти, чтобы оставить отзыв</Link>:
   <button type="button" className="u-btn u-quiet" aria-expanded={editing} onClick={()=>setEditing(value=>!value)}>{editing?'Закрыть редактор':'Мой отзыв'}</button>}
  {notice&&<p role="status">{notice}</p>}
  {editing&&(mine.loading?<p role="status">Загружаем ваш отзыв…</p>:mine.failed?
   <p role="alert">Не удалось загрузить ваш отзыв. <button className="u-btn u-quiet" onClick={mine.retry}>Повторить</button></p>:
   mine.data!==undefined&&<ReviewEditor key={mine.data?.review?.revision??'new'} initial={mine.data?.review??null} path={path+'/me'} refresh={refresh}/>)}
 </section>;
}

export function AdminEquipmentReviews(){
 const [state,setState]=useState<State>('PENDING'),[page,setPage]=useState(0);
 const [selected,setSelected]=useState(''),[reason,setReason]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState('');
 const path='/equipment/admin/reviews';
 const list=usePublicResource<{items:QueueReview[];hasMore:boolean}>(path+'?state='+state+'&page='+page);
 async function decide(row:QueueReview,action:'PUBLISH'|'HIDE'){
  if(busy||action==='HIDE'&&!reason.trim())return;
  setBusy(true);setError('');setMessage('');
  try{
   await apiPatch(path+'/'+encodeURIComponent(row.id),{action,revision:row.revision,...(action==='HIDE'?{reason}:{} )});
   setSelected('');setReason('');setMessage(action==='HIDE'?'Отзыв снят с публикации или отклонён.':'Отзыв опубликован.');list.retry();
  }catch(e){setError(e instanceof Error?e.message:'Не удалось применить решение.');list.retry()}
  finally{setBusy(false)}
 }
 return <section className="panel usd-equipment-reviews" aria-label="Модерация отзывов">
  <h2>Отзывы об оборудовании</h2>
  <label>Статус отзывов<select value={state} onChange={event=>{setState(event.target.value as State);setPage(0);setSelected('');setReason('');setMessage('');setError('')}}>
   <option value="PENDING">На рассмотрении</option><option value="PUBLISHED">Опубликованные</option><option value="HIDDEN">Скрытые</option>
  </select></label>
  {list.loading&&!list.data&&<p role="status">Загружаем отзывы…</p>}
  {list.failed&&<p role="alert">Отзывы недоступны. <button className="secondary-button" onClick={list.retry}>Повторить</button></p>}
  {error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
  {list.data?.items.length===0&&<p>В этом статусе отзывов нет.</p>}
  {list.data?.items.map(row=><article className="panel usd-equipment-review-admin-card" key={row.id}>
   <h3>{row.modelName??'Модель скрыта или удалена'}</h3>
   <p><strong>{row.rating} из 5</strong> · {names[row.state]}</p><p>{row.body}</p>
   {row.decisionReason&&<p>Причина: {row.decisionReason}</p>}
   <div className="garage-journal-actions">
    {row.state==='PENDING'&&row.modelName&&<button type="button" className="primary-button" disabled={busy} onClick={()=>void decide(row,'PUBLISH')}>Опубликовать отзыв</button>}
    {row.state!=='HIDDEN'&&<button type="button" className="secondary-button" disabled={busy} onClick={()=>{setSelected(row.id);setReason('')}}>{row.state==='PUBLISHED'?'Снять с публикации':'Отклонить отзыв'}</button>}
   </div>
   {selected===row.id&&<form className="usd-equipment-review-form" onSubmit={event=>{event.preventDefault();void decide(row,'HIDE')}}>
    <label>Причина для автора<textarea rows={2} value={reason} onChange={event=>setReason(event.target.value)} maxLength={240} required disabled={busy}/></label>
    <button className="secondary-button" type="submit" disabled={busy||!reason.trim()}>Сохранить решение</button>
   </form>}
  </article>)}
  {(page>0||list.data?.hasMore)&&<nav className="garage-journal-actions" aria-label="Страницы модерации">
   <button className="secondary-button" onClick={()=>setPage(value=>value-1)} disabled={!page}>Назад</button>
   <button className="secondary-button" onClick={()=>setPage(value=>value+1)} disabled={!list.data?.hasMore}>Дальше</button>
  </nav>}
 </section>;
}
