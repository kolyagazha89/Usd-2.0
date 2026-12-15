import './studios.css';
import {useState,type FormEvent} from 'react';
import {apiPatch,apiPost} from '../api';
import {Link} from '../public/PremiumUI';
import {safeHref} from '../public/premium-model';
import {usePublicResource} from '../public/use-public-resource';
import {StudioLinkField} from './StudioLinkField';
import {studioCardPath,studioPath,type StudioProfile} from './studio-model';

type Application={id:string;name:string;description:string;state:'PENDING'|'ACCEPTED'|'DECLINED';partnerId:string|null;decisionReason:string|null;
 profile:Omit<StudioProfile,'verifiedOn'>};
const status={PENDING:'На рассмотрении',ACCEPTED:'Одобрена. Карточка пока недоступна в каталоге.',DECLINED:'Не одобрена'} as const;
const path='/studio-applications';

export function StudioApplicationForm({accountId,returnPath=studioPath,publishedStudioIds}:{accountId?:string;returnPath?:string;publishedStudioIds?:ReadonlySet<string>}){
 const mine=usePublicResource<{items:Application[]}>(accountId?path+'/me':'');
 const [draft,setDraft]=useState({name:'',city:'',services:'',contactUrl:'',portfolioUrl:'',description:''});
 const [consent,setConsent]=useState(false),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState('');
 const patch=(key:keyof typeof draft,value:string)=>setDraft({...draft,[key]:value});
 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(!consent||busy||!draft.name.trim()||!draft.city.trim()||!draft.contactUrl.trim())return;
  setBusy(true);setNotice('');setError('');
  try{
   const result=await apiPost<Application>(path+'/me',{...draft,description:draft.description.replace(/[\r\n]+/g,' '),services:draft.services.split(';').map(value=>value.trim()).filter(Boolean),acknowledged:true});
   setNotice(result.state==='PENDING'?'Заявка передана редакции. Карточка пока не опубликована.':status[result.state]);
   setConsent(false);mine.retry();
  }catch(e){setError(e instanceof Error?e.message:'Не удалось отправить заявку.')}
  finally{setBusy(false)}
 }
 return <section className="u-panel public-equipment-card usd-studio-application" aria-label="Заявка студии USD Pro">
  <Link className="u-back" to={returnPath}>Все студии USD Pro</Link>
  <h2 data-studio-heading tabIndex={-1}>Добавить студию в USD Pro</h2>
  {!accountId?<><p>Войдите в USD, чтобы отправить заявку и увидеть решение редакции.</p>
   <Link className="u-btn u-primary" to={'/login?next='+encodeURIComponent(returnPath+'&apply=1')}>Войти в USD</Link></>:<>
    <p>Расскажите о студии и укажите, как с ней связаться. Редакция проверит заявку и отдельно опубликует карточку. Статус можно посмотреть ниже, в «Моих заявках».</p>
    {notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}
    <form className="usd-studio-fields" onSubmit={event=>void submit(event)}>
     <label>Название студии<input value={draft.name} onChange={event=>patch('name',event.target.value)} maxLength={120} required disabled={busy}/></label>
     <label>Город<input value={draft.city} onChange={event=>patch('city',event.target.value)} maxLength={80} placeholder="Например, Тюмень" required disabled={busy}/></label>
     <div className="usd-studio-field">
      <label>Услуги студии<input value={draft.services} onChange={event=>patch('services',event.target.value)}
       aria-describedby="studio-application-services-hint" maxLength={530} required disabled={busy}/></label>
      <small id="studio-application-services-hint">Укажите до 8 разных услуг через точку с запятой. Например: установка автозвука; настройка DSP.</small>
     </div>
     <StudioLinkField kind="contact" value={draft.contactUrl} onChange={value=>patch('contactUrl',value)} disabled={busy}/>
     <StudioLinkField kind="portfolio" value={draft.portfolioUrl} onChange={value=>patch('portfolioUrl',value)} disabled={busy}/>
     <label>О студии (необязательно)<textarea rows={3} value={draft.description} onChange={event=>patch('description',event.target.value)}
      placeholder="Например, на чём специализируется студия" maxLength={1000} disabled={busy}/></label>
     <label className="usd-studio-consent"><input type="checkbox" checked={consent} onChange={event=>setConsent(event.target.checked)} disabled={busy}/>
      Разрешаю редакции проверить контакт и данные студии для каталога.</label>
     <button className="u-btn u-primary" type="submit" disabled={busy||!consent}>Отправить заявку</button>
    </form>
    {mine.loading&&!mine.data&&<p role="status">Загружаем ваши заявки…</p>}
    {mine.failed&&<p role="alert">Заявки не загрузились. <button className="u-btn u-quiet" onClick={mine.retry}>Повторить</button></p>}
    {Boolean(mine.data?.items.length)&&<div><h3>Мои заявки</h3><ul>{mine.data!.items.map(row=>{
      const published=row.state==='ACCEPTED'&&row.partnerId&&publishedStudioIds?.has(row.partnerId);
      return <li key={row.id}><strong>{row.name}</strong> · {published?'Опубликована':status[row.state]}
       {row.decisionReason&&<p>{row.decisionReason}</p>}
       {published&&row.partnerId&&<Link className="u-btn u-quiet" to={studioCardPath(row.partnerId)}>Открыть карточку студии</Link>}</li>;
     })}</ul></div>}
  </>}
 </section>;
}

export function StudioApplicationReview({onChange,onOpenCard}:{onChange:()=>void;onOpenCard:(partnerId:string)=>Promise<void>}){
 const [page,setPage]=useState(0),[choice,setChoice]=useState<{id:string;action:'ACCEPT'|'DECLINE'}|null>(null);
 const [reason,setReason]=useState(''),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState('');
 const [approvedId,setApprovedId]=useState(''),[opening,setOpening]=useState(false);
 const resource=usePublicResource<{items:Application[];hasMore:boolean}>(path+'/admin?page='+page);
 async function decide(event:FormEvent<HTMLFormElement>,id:string){
  event.preventDefault();if(!choice||choice.id!==id||busy||!reason.trim())return;
  setBusy(true);setNotice('');setError('');setApprovedId('');
  try{
   const result=await apiPatch<Application>(path+'/admin/'+encodeURIComponent(id),{action:choice.action,reason});
   setNotice(result.state==='ACCEPTED'?'Черновик карточки создан. Чтобы он появился в каталоге, опубликуйте его в списке партнёров.':'Заявка отклонена.');
   setChoice(null);setReason('');resource.retry();if(result.state==='ACCEPTED'){setApprovedId(result.partnerId??'');onChange();}
  }catch(e){setError(e instanceof Error?e.message:'Решение не сохранено.');resource.retry()}
  finally{setBusy(false)}
 }
 async function openApproved(){
  if(!approvedId||busy||opening)return;
  setOpening(true);setError('');
  try{await onOpenCard(approvedId);}
  catch(e){setError(e instanceof Error?e.message:'Не удалось открыть карточку. Повторите попытку.');}
  finally{setOpening(false);}
 }
 return <section className="panel usd-studio-application" aria-label="Заявки студий USD Pro">
  <h2>Заявки студий</h2><p>Проверьте, открывается ли ссылка для связи и верны ли данные о студии. После одобрения карточка появится в списке партнёров как черновик.</p>
  {resource.loading&&!resource.data&&<p role="status">Загружаем заявки…</p>}
  {resource.failed&&<p role="alert">Заявки не загрузились. <button className="secondary-button" onClick={resource.retry}>Повторить</button></p>}
  {notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}
  {approvedId&&<div className="garage-journal-actions"><button type="button" className="primary-button" disabled={busy||opening}
   onClick={()=>void openApproved()}>{opening?'Открываем…':'Открыть черновик карточки'}</button></div>}
  {resource.data?.items.length===0&&<p>Открытых заявок нет.</p>}
  {resource.data?.items.map(row=><article className="panel" key={row.id}>
   <h3>{row.name} · {row.profile.city}</h3><p>{row.profile.services.join(' · ')}</p>{row.description&&<p>{row.description}</p>}
   <div className="garage-journal-actions">
    {safeHref(row.profile.contactUrl)&&<a href={safeHref(row.profile.contactUrl)} className="secondary-button" target="_blank" rel="noopener noreferrer">Открыть ссылку для связи</a>}
    {safeHref(row.profile.portfolioUrl)&&<a href={safeHref(row.profile.portfolioUrl)} className="secondary-button" target="_blank" rel="noopener noreferrer">Портфолио</a>}
   </div>
   <div className="garage-journal-actions">
    <button className="primary-button" type="button" disabled={busy} onClick={()=>{setChoice({id:row.id,action:'ACCEPT'});setReason('')}}>Одобрить и создать черновик</button>
    <button className="secondary-button" type="button" disabled={busy} onClick={()=>{setChoice({id:row.id,action:'DECLINE'});setReason('')}}>Отклонить заявку</button>
   </div>
   {choice?.id===row.id&&<form className="usd-studio-fields" onSubmit={event=>void decide(event,row.id)}>
    <label>Комментарий для студии<input placeholder="Студия увидит его в своих заявках" value={reason} onChange={event=>setReason(event.target.value)} maxLength={400} required disabled={busy}/></label>
    <button className="primary-button" type="submit" disabled={busy||!reason.trim()}>Сохранить решение</button>
   </form>}
  </article>)}
  {(page>0||resource.data?.hasMore)&&<nav className="garage-journal-actions" aria-label="Страницы заявок студий">
   <button className="secondary-button" disabled={!page||busy} onClick={()=>setPage(value=>value-1)}>Назад</button>
   <button className="secondary-button" disabled={!resource.data?.hasMore||busy} onClick={()=>setPage(value=>value+1)}>Дальше</button>
  </nav>}
 </section>;
}
