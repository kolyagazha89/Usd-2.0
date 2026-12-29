import {StudioCommentModeration} from '../studios/StudioCommentModeration';
import {fromStudioApplication,studioPlacement,type StudioPlacement} from '../public/partner-model';
import {freshStudioProfile,studioCardPath} from '../studios/studio-model';
import {StudioApplicationReview} from '../studios/StudioApplications';
import {StudioRegistryAdmin} from '../studios/StudioRegistryAdmin';
import {parseStudioRegistryItem,studioRegistryPath,type StudioRegistryItem} from '../studios/studio-social-model';
import {StudioEditorial} from '../studios/StudioEditorial';
import {StudioAdminOwner} from '../studios/StudioPeople';
import './content-draft.css';
import {AdminLoadMore,useIncrementalRows} from './AdminLoadMore';
import CollapsibleFilters from '../CollapsibleFilters';
import {useEditorScroll} from './view-state';
import {useEffect,useRef,useState} from 'react';
import {AlertTriangle,ChevronLeft,Loader2,Pencil,Plus} from 'lucide-react';
import {filterPartners,type PartnerVisibilityFilter} from './admin-communications-utils';
import './partner-workbench.css';
import {apiReadStudioCatalog,getSiteSettings,updateSiteSettings,uploadSiteAsset} from '../api';
import {validateImageUpload} from './upload-validation';
import PartnerImageEditor from './PartnerImageEditor';
import {DEFAULT_PARTNER_IMAGE_LAYOUT} from '../public/partner-image-layout';

const placementNames:Record<StudioPlacement,string>={PARTNERS:'Только «Партнёры»',USD_PRO:'Только «Студии автозвука»',BOTH:'«Партнёры» и «Студии автозвука»'};
const tierRank=(tier:string)=>tier==='GENERAL'?0:tier==='PREMIUM'?1:tier==='REGULAR'?2:tier==='STUDIO'?3:4;
const sortPartnerRows=(rows:any[])=>[...rows].sort((a:any,b:any)=>tierRank(a.tier)-tierRank(b.tier)||(Number(a.sortOrder)||0)-(Number(b.sortOrder)||0)||String(a.name??'').localeCompare(String(b.name??''),'ru'));
function PartnersPage({PageFrame,ErrorPanel,LoadingPage,Empty,studioOnly=false}: {studioOnly?:boolean;PageFrame:React.ComponentType<any>;ErrorPanel:React.ComponentType<any>;LoadingPage:React.ComponentType<any>;Empty:React.ComponentType<any>}){
 const[query,setQuery]=useState(''),[tierFilter,setTierFilter]=useState('all'),[visibilityFilter,setVisibilityFilter]=useState<PartnerVisibilityFilter>('all');
 const[partners,setPartners]=useState<any[]>([]),[partnersRevision,setPartnersRevision]=useState(''),[loading,setLoading]=useState(true),[saving,setSaving]=useState(false),[error,setError]=useState(''),[modal,setModal]=useState<any|null>(null),[modalError,setModalError]=useState(''),[confirmHideId,setConfirmHideId]=useState('');
 useEditorScroll('partners',modal!==null,!loading);
 const [loaded,setLoaded]=useState(false);
 const [studioQueue,setStudioQueue]=useState(studioOnly);
 const [registryRefresh,setRegistryRefresh]=useState(0),[registrySelected,setRegistrySelected]=useState<StudioRegistryItem|null>(null);
 const [studioPublication,setStudioPublication]=useState<{id:string;name:string;published:boolean;catalogEnabled:boolean}|null>(null);
 const load=async()=>{
  setLoading(true);setError('');
  try{
   const response=await getSiteSettings();
   if(!response?.settings||typeof response.settings!=='object'||Array.isArray(response.settings))throw new Error('Настройки партнёров недоступны');
   setLoaded(true);
   setPartners(sortPartnerRows(Array.isArray(response?.settings?.partners)?response.settings.partners:[]));
   setPartnersRevision(String(response?.settings?._partnersRevision??''));
  }catch(e){setError(e instanceof Error?e.message:'Не удалось загрузить партнёров')}
  finally{setLoading(false)}
 };
 useEffect(()=>{void load()},[]);
 // The mutation response already contains the authoritative partners and new
 // concurrency revision. Never rely on a second GET after a committed write.
 const applyCommittedPartners=(response:any,fallback:any[])=>{
  setPartners(sortPartnerRows(Array.isArray(response?.settings?.partners)?response.settings.partners:fallback));
  setPartnersRevision(String(response?.settings?._partnersRevision??partnersRevision));
  setError('');
 };
 const openStudioCard=async(id:string)=>{
  const response=await getSiteSettings();
  const current=Array.isArray(response?.settings?.partners)?response.settings.partners:[];
  const card=current.find((row:any)=>row.id===id&&row.tier==='STUDIO');
  if(!card){
   const canonical=parseStudioRegistryItem(await apiReadStudioCatalog<unknown>(studioRegistryPath+'/'+encodeURIComponent(id)));
   if(!canonical||canonical.id!==id)throw new Error('Карточка не найдена в реестре. Обновите список.');
   setRegistrySelected(canonical);setStudioQueue(false);setStudioPublication(null);return;
  }
  applyCommittedPartners(response,current);
  setModal(card);setModalError('');setStudioPublication(null);
 };
 const save=async(v:any)=>{
  if(saving)return;
  setSaving(true);setModalError('');
  try{
   const response=await getSiteSettings();
   const current=Array.isArray(response?.settings?.partners)?response.settings.partners:[];
   let item={...(modal?.id?modal:{}),id:modal?.id??crypto.randomUUID(),name:String(v.name??'').trim(),
    description:String(v.description??'').trim(),tier:v.tier||'REGULAR',website:String(v.website??'').trim(),
    isActive:v.isActive!==false,isPublished:v.isPublished!==false,sortOrder:Number(v.sortOrder??0),
    photoUrl:modal?.photoUrl??null,imageLayout:v.imageLayout,studioPlacement:v.tier==='STUDIO'?studioPlacement(v):undefined,
    ...(v.tier==='STUDIO'&&v.studioProfile?{studioProfile:{...v.studioProfile,
     services:v.studioProfile.services.map((value:string)=>value.trim()).filter(Boolean)}}:
     modal?.studioProfile?{studioProfile:null}:{})};
   if(v.file instanceof File){
    const validationError=validateImageUpload(v.file);
    if(validationError)throw new Error(validationError);
    const uploaded=await uploadSiteAsset('partner-'+item.id,v.file);
    item.photoUrl=uploaded.publicPath;
   }
   const next=modal?.id?current.map((x:any)=>x.id===item.id?item:x):[...current,item];
   const committed=await updateSiteSettings({_partnersRevision:partnersRevision,partners:next});
   applyCommittedPartners(committed,next);
   if(v.studioPublishAction){
    setStudioPublication({id:item.id,name:item.name,published:v.studioPublishAction==='publish',catalogEnabled:committed?.settings?.featureControls?.usdPro===true});
    setStudioQueue(false);
   }else setStudioPublication(null);
   setModal(null);
  }catch(e){setModalError(e instanceof Error?e.message:'Не удалось сохранить партнёра')}
  finally{setSaving(false)}
 };
 const remove=async(id:string)=>{
  if(saving)return;
  setSaving(true);setError('');
  try{
   const response=await getSiteSettings();
   const current=Array.isArray(response?.settings?.partners)?response.settings.partners:[];
   const next=current.map((x:any)=>x.id===id?{...x,isActive:false}:x);
   const committed=await updateSiteSettings({_partnersRevision:partnersRevision,partners:next});
   applyCommittedPartners(committed,next);
   setConfirmHideId('');
  }catch(e){setError(e instanceof Error?e.message:'Не удалось изменить статус')}
  finally{setSaving(false)}
 };
 const rows=partners.filter(row=>studioOnly?row.tier==='STUDIO'&&studioPlacement(row)!=='PARTNERS':row.tier!=='STUDIO'||studioPlacement(row)!=='USD_PRO');
 const visiblePartners=filterPartners(rows,query,tierFilter,visibilityFilter);
 const pagination=useIncrementalRows('partners',visiblePartners,JSON.stringify([query,tierFilter,visibilityFilter]));
 const tierName=(x:string)=>x==='GENERAL'?'Генеральный':x==='PREMIUM'?'Премиальный':x==='STUDIO'?'Студия':'Обычный';
 return <PageFrame title={studioOnly?'Студии автозвука':'Партнёры'} subtitle={studioOnly?'Заявки и публичные страницы студий':'Официальные партнёры чемпионата USD'} action={modal===null&&!studioOnly?<button className="primary-button compact" disabled={!loaded||loading||saving} onClick={()=>{setModal({tier:'REGULAR',isActive:true,isPublished:false,sortOrder:0,imageLayout:{...DEFAULT_PARTNER_IMAGE_LAYOUT,aspectWidth:16,aspectHeight:9}});setModalError("")}}><Plus size={15}/>Добавить партнёра</button>:undefined}>{modal!==null ? <section className="panel resource-editor-page"><div className="resource-editor-heading"><div><span className="eyebrow">КОНТЕНТ САЙТА · {studioOnly?'СТУДИИ АВТОЗВУКА':'ПАРТНЁРЫ'}</span><h2>{studioOnly?'Редактирование студии':modal.id?'Редактирование партнёра':'Новый партнёр'}</h2><p>Генеральный партнёр получает отдельный крупный блок, премиальный — увеличенную карточку, обычный — место в сетке, а студии-партнёры выводятся отдельным разделом. Порядок внутри категории задаётся ниже.</p></div><button type="button" className="secondary-button" disabled={saving} onClick={()=>{setModal(null);setModalError("")}}><ChevronLeft size={16}/>К списку</button></div>{modalError&&<div className="form-error" role="alert"><AlertTriangle size={16}/><span>{modalError}</span></div>}{modal.tier==='STUDIO'&&modal.id&&<StudioAdminOwner key={modal.id} studioId={modal.id}/>}<PartnerForm value={modal} saving={saving} onSubmit={save} studioOnly={studioOnly}/></section> : <>
  <nav className="garage-journal-actions" aria-label="Партнёры и студии автозвука">
   <a className="secondary-button" href="/admin/partners" aria-current={!studioOnly?'page':undefined}>Партнёры</a>
   <a className="secondary-button" href="/admin/partners?section=usd-pro" aria-current={studioOnly?'page':undefined}>Студии автозвука</a>
  </nav>
  {error&&<ErrorPanel message={error} retry={load}/>}
  {studioPublication&&<section className="panel" aria-label="Публикация студии">
   <p role="status">{studioPublication.published
    ?(studioPublication.catalogEnabled?'Карточка опубликована':'Карточка готова, но каталог студий автозвука выключен')
    :'Карточка снята с публикации'}: {studioPublication.name}.</p>
   {studioPublication.published&&studioPublication.catalogEnabled&&<a href={studioCardPath(studioPublication.id)} target="_blank" rel="noopener noreferrer">Открыть карточку в каталоге</a>}
  </section>}
  <div className="panel partner-workbench" aria-label="Поиск и фильтры партнёров">
   <div className="partner-workbench-toolbar">
    <label>Поиск<input type="search" aria-label="Поиск партнёров" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Название, описание или сайт" autoComplete="off"/></label>
    <CollapsibleFilters activeCount={Number(tierFilter!=='all')+Number(visibilityFilter!=='all')}><label>Категория<select aria-label="Категория партнёров" value={tierFilter} onChange={e=>setTierFilter(e.target.value)}><option value="all">Все категории</option><option value="GENERAL">Генеральные</option><option value="PREMIUM">Премиальные</option><option value="REGULAR">Обычные</option><option value="STUDIO">Студия-партнёр</option></select></label>
    <label>Статус<select aria-label="Видимость партнёров" value={visibilityFilter} onChange={e=>setVisibilityFilter(e.target.value as PartnerVisibilityFilter)}><option value="all">Все статусы</option><option value="visible">Опубликованы</option><option value="draft">Черновики</option><option value="hidden">Скрытые</option></select></label></CollapsibleFilters>
   </div>
   <div className="partner-workbench-footer"><span role="status">Показано {visiblePartners.length} из {rows.length}</span>{(query||tierFilter!=='all'||visibilityFilter!=='all')&&<button type="button" className="secondary-button compact" onClick={()=>{setQuery('');setTierFilter('all');setVisibilityFilter('all')}}>Сбросить фильтры партнёров</button>}</div>
  </div>
  
  {studioOnly&&<div className="garage-journal-actions"><button type="button" className="secondary-button" aria-expanded={studioQueue}
   onClick={()=>setStudioQueue(value=>!value)}>{studioQueue?'Скрыть заявки студий':'Заявки студий автозвука'}</button></div>}
  {studioOnly&&<StudioCommentModeration/>}
  {studioOnly&&studioQueue&&<StudioApplicationReview onChange={()=>{void load();setRegistryRefresh(value=>value+1)}} onOpenCard={openStudioCard}/>}
  {studioOnly&&<StudioRegistryAdmin refresh={registryRefresh} selected={registrySelected} onClose={()=>{setRegistrySelected(null);setRegistryRefresh(value=>value+1)}}/>}
  <div className="panel table-wrap">{loading?<LoadingPage small/>:error&&!partners.length?null:visiblePartners.length?<table className="data-table"><thead><tr><th>Партнёр</th><th>Уровень</th><th>Описание</th><th>Сайт</th><th>Статус</th><th/></tr></thead><tbody>{pagination.rows.map((p:any)=><tr key={p.id}><td data-label="Партнёр"><div className="admin-partner-identity">{p.photoUrl&&<img src={p.photoUrl} alt="" loading="lazy"/>}<strong>{p.name}</strong></div></td><td data-label="Уровень"><span className={'badge admin-partner-tier admin-partner-tier--'+String(p.tier??'REGULAR').toLowerCase()}>{tierName(p.tier)}</span>{p.tier==='STUDIO'&&<div className="form-hint">{placementNames[studioPlacement(p)]}</div>}</td><td data-label="Описание">{p.description||'—'}</td><td data-label="Сайт">{p.website||'—'}</td><td data-label="Статус"><span className={'badge '+(p.isActive&&p.isPublished!==false?'good':'')}>{!p.isActive?'Скрыт':p.isPublished===false?'Черновик':'Опубликован'}</span></td><td data-label="Действия" className="row-actions"><button type="button" className="icon-button partner-edit-action" aria-label={'Редактировать партнёра '+p.name} onClick={()=>{setModal(p);setModalError("")}} title="Изменить"><Pencil size={15}/></button>{p.isActive&&(confirmHideId===p.id?<span className="inline-confirm-actions"><span>Скрыть партнёра?</span><button className="danger-button compact" onClick={()=>void remove(p.id)}>Подтвердить</button><button className="secondary-button compact" onClick={()=>setConfirmHideId("")}>Отмена</button></span>:<button className="secondary-button compact" onClick={()=>setConfirmHideId(p.id)}>Скрыть</button>)}</td></tr>)}</tbody></table>:rows.length?<div className="partner-workbench-empty"><Empty text="Партнёры по выбранным фильтрам не найдены"/><button type="button" className="secondary-button compact" onClick={()=>{setQuery('');setTierFilter('all');setVisibilityFilter('all')}}>Показать всех партнёров</button></div>:<Empty text={studioOnly?'Редакционных карточек студий пока нет':'Партнёров пока нет'}/>}</div>
  {!loading&&<AdminLoadMore label="партнёров" total={visiblePartners.length} shown={pagination.rows.length} onMore={pagination.showMore}/>}
</>}</PageFrame>
}

function PartnerForm({value,saving,onSubmit,studioOnly}:{value:any;saving:boolean;studioOnly:boolean;onSubmit:(v:any)=>Promise<void>}){
 const[v,setV]=useState<any>({...value});
 const fileInput=useRef<HTMLInputElement>(null);
 const[imageValid,setImageValid]=useState(true),[fileError,setFileError]=useState('');
 const placement=studioPlacement(v);
 const studioCard=v.tier==='STUDIO'&&placement!=='PARTNERS';
 const studioProfile=v.studioProfile??freshStudioProfile();
 const studioPublished=studioCard&&v.isPublished===true&&v.isActive!==false;
 return <form className="form modal-form" onSubmit={e=>{
  e.preventDefault();if(saving||!imageValid||fileError)return;
  const action=((e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement|null)?.value;
  if(studioCard&&action==='publish')void onSubmit({...v,studioProfile,isActive:true,isPublished:true,studioPublishAction:'publish'});
  else if(studioCard&&action==='unpublish')void onSubmit({...v,isPublished:false,studioPublishAction:'unpublish'});
  else void onSubmit(studioCard&&!studioPublished?{...v,isPublished:false}:v);
 }}><fieldset className="content-draft-fields" disabled={saving}>
  <div className="form-grid-2"><label>Название<input maxLength={160} value={v.name??''} onChange={e=>setV({...v,name:e.target.value})} required/></label><label>Уровень<select value={v.tier??'REGULAR'} disabled={studioOnly||fromStudioApplication(v.id)} onChange={e=>setV({...v,tier:e.target.value})}><option value="GENERAL">Генеральный</option><option value="PREMIUM">Премиальный</option><option value="REGULAR">Обычный</option>{value.tier==='STUDIO'&&<option value="STUDIO">Студия-партнёр</option>}</select></label></div>
  {value.tier!=='STUDIO'&&<p className="form-hint">Новые студии создаются только по заявкам владельцев с открытым публичным профилем. <a className="secondary-button compact" href="/admin/partners?section=usd-pro">Перейти к заявкам студий</a>.</p>}
  <label>Описание<textarea maxLength={3000} value={v.description??''} onChange={e=>setV({...v,description:e.target.value})}/></label>
  {v.tier==='STUDIO'&&<div className="usd-studio-field"><label>Где показывать студию
   <select aria-describedby="studio-placement-hint" value={placement} disabled={fromStudioApplication(v.id)||studioPlacement(value)==='PARTNERS'} onChange={event=>setV({...v,studioPlacement:event.target.value as StudioPlacement})}>
    {Object.entries(placementNames).map(([key,label])=><option key={key} value={key}>{label}</option>)}
   </select></label>
   <small id="studio-placement-hint" className="form-hint">«Партнёры» — официальные партнёры USD. «Студии автозвука» — каталог с поиском по городам и услугам. Выключение каталога не скрывает партнёров.</small>
  </div>}
  {studioCard&&<StudioEditorial value={studioProfile} onChange={studioProfile=>setV({...v,studioProfile})}/>}
  <label>Сайт<input type="url" maxLength={2048} value={v.website??''} onChange={e=>setV({...v,website:e.target.value})} placeholder="https://"/></label>
  <div className="form-grid-2"><label>Порядок<input type="number" min={0} max={100000} step={1} value={v.sortOrder??0} onChange={e=>setV({...v,sortOrder:Number(e.target.value)})}/></label><label className="checkbox-row"><input type="checkbox" checked={v.isActive!==false} onChange={e=>setV({...v,isActive:e.target.checked})}/>Активен</label></div>
  {!studioCard&&<label className="checkbox-row"><input type="checkbox" checked={v.isPublished!==false} onChange={e=>setV({...v,isPublished:e.target.checked})}/>Опубликован на сайте</label>}
  {!studioCard&&<p className="form-hint">Новый партнёр сохраняется как черновик. Для появления на сайте включите публикацию и активность. Ссылка должна начинаться с https:// или http://; изменения категории сразу меняют размещение на публичном сайте.</p>}
  <label>Фото / логотип<input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>{const file=e.target.files?.[0]??null;const error=file?validateImageUpload(file):null;setFileError(error??'');setV({...v,file:error?null:file});if(error)e.currentTarget.value=''}}/></label>
  {fileError&&<p className="form-error" role="alert">{fileError}</p>}
  {(v.file||fileError)&&<button type="button" className="secondary-button compact" onClick={()=>{setV({...v,file:null});setFileError('');if(fileInput.current)fileInput.current.value=''}}>Отменить замену</button>}
  <PartnerImageEditor value={v.imageLayout} photoUrl={v.photoUrl} name={String(v.name??'')} description={String(v.description??'')} tier={v.tier} allowStudioPreview={value.tier==='STUDIO'} file={v.file} disabled={saving} onChange={imageLayout=>setV({...v,imageLayout})} onValidityChange={setImageValid}/>
  <div className="garage-journal-actions">
   <button type="submit" className={studioCard&&!studioPublished?'secondary-button':'primary-button'} disabled={saving||!imageValid||!!fileError}>
    {saving?<><Loader2 className="spin" size={15}/>Сохраняем…</>:studioCard?(studioPublished?'Сохранить изменения':'Сохранить черновик'):'Сохранить партнёра'}
   </button>
   {studioCard&&<button type="submit" value={studioPublished?'unpublish':'publish'} className={studioPublished?'secondary-button':'primary-button'}
    disabled={saving||!imageValid||!!fileError}>{placement==='BOTH'?(studioPublished?'Снять с публикации в обоих разделах':'Опубликовать в обоих разделах'):(studioPublished?'Снять с публикации':'Опубликовать студию')}</button>}
  </div>
 </fieldset></form>
}


export default PartnersPage;
