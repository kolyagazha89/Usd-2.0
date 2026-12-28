import StudioPublicProfileNotice from './StudioPublicProfileNotice';
import {parseStudioCatalog,studioCatalogRequest} from './studio-catalog-model';
import './studios.css';
import {useState,type FormEvent} from 'react';
import {apiPatch,apiPost} from '../api';
import {Link} from '../public/PremiumUI';
import {safeHref} from '../public/premium-model';
import {usePublicResource} from '../public/use-public-resource';
import {StudioLinkField} from './StudioLinkField';
import {StudioApplicationSender,type StudioSubmitter} from './StudioPeople';
import {studioCabinetPath,studioCardPath,studioPath,type StudioProfile} from './studio-model';

type Application={id:string;name:string;description:string;state:'PENDING'|'ACCEPTED'|'DECLINED';partnerId:string|null;decisionReason:string|null;
 profile:Omit<StudioProfile,'verifiedOn'>;submitter?:StudioSubmitter|null};
const status={PENDING:'На рассмотрении',ACCEPTED:'Одобрена. Карточка пока недоступна в каталоге.',DECLINED:'Не одобрена'} as const;
const path='/studio-applications';
const controlCharacters=/[\x00-\x1f\x7f]/;
const fieldNames=['name','city','services','contactUrl','portfolioUrl','description'] as const;
type Field=typeof fieldNames[number];
function validLink(value:string){
 try{
  const url=new URL(value.trim());
  return url.protocol==='https:'&&Boolean(url.hostname)&&!url.username&&!url.password&&
   !controlCharacters.test(value)&&!/[\s\\]/.test(value.trim())&&/^https:\/\//i.test(value.trim());
 }catch{return false;}
}

export function StudioApplicationForm({accountId,returnPath=studioPath,publishedStudioIds,compactCatalog=false}:{accountId?:string;returnPath?:string;publishedStudioIds?:ReadonlySet<string>;compactCatalog?:boolean}){
 const [minePage,setMinePage]=useState(0);
 const mine=usePublicResource<{items:Application[];page?:number;hasMore?:boolean;ownerPublicProfile?:boolean}>(accountId?path+'/me'+(minePage?'?page='+minePage:''):'');
 const readable=Array.isArray(mine.data?.items);
 const unavailable=mine.failed||!!mine.data&&!readable;
 const blocked=mine.data?.ownerPublicProfile===false;
 const [draft,setDraft]=useState({name:'',city:'',services:'',contactUrl:'',portfolioUrl:'',description:''});
 const [consent,setConsent]=useState(false),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState('');
 const [fieldErrors,setFieldErrors]=useState<Partial<Record<Field,string>>>({});
 const patch=(key:Field,value:string)=>{
  setDraft(previous=>({...previous,[key]:value}));
  setFieldErrors(previous=>({...previous,[key]:undefined}));
 };
 const fieldDescription=(key:Field,hint?:string)=>[hint,fieldErrors[key]?'studio-application-error-'+key:undefined].filter(Boolean).join(' ')||undefined;
 const fieldError=(key:Field)=>fieldErrors[key]&&<small id={'studio-application-error-'+key} role="alert">{fieldErrors[key]}</small>;
 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(!consent||busy||blocked)return;
  const services=draft.services.split(';').map(value=>value.trim()).filter(Boolean);
  const description=draft.description.replace(/[\r\n]+/g,' ');
  const errors:Partial<Record<Field,string>>={};
  if(!draft.name.trim()||controlCharacters.test(draft.name))errors.name='Укажите название студии.';
  if(!draft.city.trim()||controlCharacters.test(draft.city))errors.city='Укажите город, где работает студия.';
  if(!services.length||services.length>8)errors.services='Укажите от 1 до 8 услуг через точку с запятой.';
  else if(services.some(value=>value.length>64||controlCharacters.test(value)))errors.services='Сократите каждое название услуги до 64 символов.';
  else if(new Set(services.map(value=>value.toLocaleLowerCase('ru'))).size!==services.length)errors.services='Удалите повторяющиеся услуги.';
  if(!validLink(draft.contactUrl))errors.contactUrl='Укажите полную ссылку для связи, начиная с https://.';
  if(draft.portfolioUrl.trim()&&!validLink(draft.portfolioUrl))errors.portfolioUrl='Укажите полную ссылку на примеры работ, начиная с https://, или оставьте поле пустым.';
  if(controlCharacters.test(description))errors.description='Уберите табуляцию из описания.';
  setNotice('');setError('');setFieldErrors(errors);
  const first=fieldNames.find(key=>errors[key]);
  if(first){(event.currentTarget.elements.namedItem(first) as HTMLElement|null)?.focus();return;}
  setBusy(true);setNotice('');setError('');
  try{
   const result=await apiPost<Application>(path+'/me',{...draft,name:draft.name.trim(),city:draft.city.trim(),contactUrl:draft.contactUrl.trim(),portfolioUrl:draft.portfolioUrl.trim(),description,services,acknowledged:true});
   setNotice(result.state==='PENDING'?'Заявка передана редакции. Карточка пока не опубликована.':status[result.state]);
   setConsent(false);if(minePage)setMinePage(0);else mine.retry();
  }catch(e){setError(e instanceof Error?e.message:'Не удалось отправить заявку.');if((e as {status?:number})?.status===403)mine.retry()}
  finally{setBusy(false)}
 }
 return <section className="u-panel public-equipment-card usd-studio-application" aria-label="Заявка на добавление студии">
  <Link className="u-back" to={returnPath}>Все студии автозвука</Link>
  <h2 data-studio-heading tabIndex={-1}>Добавить студию в каталог</h2>
  {!accountId?<><p>Войдите в USD, чтобы отправить заявку и увидеть решение редакции.</p>
   <Link className="u-btn u-primary" to={'/login?next='+encodeURIComponent(returnPath+'&apply=1')}>Войти в USD</Link></>:<>
    <p>Расскажите о студии и укажите, как с ней связаться. После подтверждения редакцией откроется кабинет, а карточка появится в каталоге студий автозвука, если каталог включён. Статус можно посмотреть ниже, в «Моих заявках».</p>
    {notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}
    {blocked?<StudioPublicProfileNotice application/>:<form noValidate className="usd-studio-fields" onSubmit={event=>void submit(event)}>
     <label>Название студии<input value={draft.name} name="name" aria-invalid={Boolean(fieldErrors.name)} aria-describedby={fieldDescription('name')} onChange={event=>patch('name',event.target.value)} maxLength={120} required disabled={busy}/></label>{fieldError('name')}
     <label>Город<input value={draft.city} name="city" aria-invalid={Boolean(fieldErrors.city)} aria-describedby={fieldDescription('city')} onChange={event=>patch('city',event.target.value)} maxLength={80} placeholder="Например, Тюмень" required disabled={busy}/></label>{fieldError('city')}
     <div className="usd-studio-field">
      <label>Услуги студии<input value={draft.services} name="services" aria-invalid={Boolean(fieldErrors.services)} aria-describedby={fieldDescription('services', 'studio-application-services-hint')} onChange={event=>patch('services',event.target.value)}
       maxLength={530} required disabled={busy}/></label>
      <small id="studio-application-services-hint">Укажите до 8 разных услуг через точку с запятой, до 64 символов на каждую. Например: установка автозвука; настройка DSP.</small>{fieldError('services')}
     </div>
     <StudioLinkField kind="contact" name="contactUrl" error={fieldErrors.contactUrl} value={draft.contactUrl} onChange={value=>patch('contactUrl',value)} disabled={busy}/>
     <StudioLinkField kind="portfolio" name="portfolioUrl" error={fieldErrors.portfolioUrl} value={draft.portfolioUrl} onChange={value=>patch('portfolioUrl',value)} disabled={busy}/>
     <label>О студии (необязательно)<textarea rows={3} value={draft.description} name="description" aria-invalid={Boolean(fieldErrors.description)} aria-describedby={fieldDescription('description')} onChange={event=>patch('description',event.target.value)}
      placeholder="Например, на чём специализируется студия" maxLength={1000} disabled={busy}/></label>{fieldError('description')}
     <label className="usd-studio-consent"><input type="checkbox" checked={consent} onChange={event=>setConsent(event.target.checked)} disabled={busy}/>
      Разрешаю редакции проверить контакт и данные студии для каталога.</label>
     <button className="u-btn u-primary" type="submit" disabled={busy||!consent}>Отправить заявку</button>
    </form>}
    {mine.loading&&!mine.data&&<p role="status">Загружаем ваши заявки…</p>}
    {unavailable&&<p role="alert">Заявки не загрузились. <button className="u-btn u-quiet" onClick={mine.retry}>Повторить</button></p>}
    {readable&&Boolean(mine.data?.items.length)&&<div><h3>Мои заявки</h3><ul>{mine.data!.items.map(row=><StudioApplicationEntry key={row.id} row={row} compactCatalog={compactCatalog} publishedStudioIds={publishedStudioIds}/>)}</ul></div>}
    {(minePage>0||mine.data?.hasMore===true)&&<nav className="u-actions" aria-label="Страницы моих заявок"><button type="button" className="u-btn u-quiet" disabled={!minePage||mine.loading||busy} onClick={()=>setMinePage(page=>page-1)}>Назад</button><button type="button" className="u-btn u-quiet" disabled={mine.data?.hasMore!==true||mine.loading||busy} onClick={()=>setMinePage(page=>page+1)}>Дальше</button></nav>}
  </>}
 </section>;
}

/** In the compact catalogue an accepted owner's ID is checked directly, never against a partial page. */
function StudioApplicationEntry({row,compactCatalog,publishedStudioIds}:{row:Application;compactCatalog:boolean;publishedStudioIds?:ReadonlySet<string>}){
 const target=row.state==='ACCEPTED'&&row.partnerId?{kind:'detail' as const,id:row.partnerId}:null;
 const resource=usePublicResource<unknown>(compactCatalog&&target?studioCatalogRequest(target):'');
 const publicResult=compactCatalog&&target&&!resource.loading&&!resource.failed?parseStudioCatalog(resource.data,target):null;
 const published=target&&(compactCatalog?publicResult?.enabled===true&&publicResult.partners.length===1:publishedStudioIds?.has(target.id));
 return <li><strong>{row.name}</strong> · {published?'Опубликована':status[row.state]}
  {row.decisionReason&&<p>{row.decisionReason}</p>}
  {row.state==='ACCEPTED'&&<Link className="u-btn u-primary" to={studioCabinetPath}>Кабинет студии</Link>}
  {published&&target&&<Link className="u-btn u-quiet" to={studioCardPath(target.id)}>Открыть карточку студии</Link>}
 </li>;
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
   setNotice(result.state==='ACCEPTED'?'Заявка подтверждена. Кабинет доступен владельцу, карточка опубликована в каталоге студий автозвука, если каталог включён.':'Заявка отклонена.');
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
 return <section className="panel usd-studio-application" aria-label="Заявки студий автозвука">
  <h2>Заявки студий</h2><p>Проверьте данные студии и ссылку для связи. Если каталог студий автозвука включён, посетители увидят карточку сразу после подтверждения.</p>
  {resource.loading&&!resource.data&&<p role="status">Загружаем заявки…</p>}
  {resource.failed&&<p role="alert">Заявки не загрузились. <button className="secondary-button" onClick={resource.retry}>Повторить</button></p>}
  {notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}
  {approvedId&&<div className="garage-journal-actions"><button type="button" className="primary-button" disabled={busy||opening}
   onClick={()=>void openApproved()}>{opening?'Открываем…':'Открыть карточку студии'}</button></div>}
  {resource.data?.items.length===0&&<p>Открытых заявок нет.</p>}
  {resource.data?.items.map(row=><article className="panel" key={row.id}>
   <h3>{row.name} · {row.profile.city}</h3><StudioApplicationSender submitter={row.submitter}/><p>{row.profile.services.join(' · ')}</p>{row.description&&<p>{row.description}</p>}
   <div className="garage-journal-actions">
    {safeHref(row.profile.contactUrl)&&<a href={safeHref(row.profile.contactUrl)} className="secondary-button" target="_blank" rel="noopener noreferrer">Открыть ссылку для связи</a>}
    {safeHref(row.profile.portfolioUrl)&&<a href={safeHref(row.profile.portfolioUrl)} className="secondary-button" target="_blank" rel="noopener noreferrer">Портфолио</a>}
   </div>
   <div className="garage-journal-actions">
    <button className="primary-button" type="button" disabled={busy} onClick={()=>{setChoice({id:row.id,action:'ACCEPT'});setReason('')}}>Подтвердить и опубликовать</button>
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
