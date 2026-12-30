import {ActionError} from '../ActionError';
import {filterAdminUsers,userHasProfile,readRegionalListDraft,regionalStaffFilterCountries} from './user-list-filters';
import {AdminLoadMore,useIncrementalRows} from './AdminLoadMore';
import {AdminEntityLink,useAdminDetail} from './AdminEntityLink';
import {useEditorScroll,useViewState} from './view-state';
import CollapsibleFilters from '../CollapsibleFilters';
import './user-operator-ux.css';
import {PermanentDeletionDialog} from './PermanentDeletionDialog';
import RegionalStaffDraftPanel from './RegionalStaffDraftPanel';
import {useEffect,useRef,useState} from 'react';
import {AlertTriangle,ChevronLeft,Globe2,Plus,RefreshCw,Search} from 'lucide-react';
import {apiGet,apiPatch,apiPost,listData} from '../api';
const profileName=(p:any)=>[p?.lastName,p?.firstName,p?.middleName].filter(Boolean).join(' ')||'Профиль USD';

function UsersPage({PageFrame,ErrorPanel,LoadingPage,EntityForm,EntityDetailModal,formatDate,go,canPlanRegionalStaff=false,regionalStaffActorId}: {PageFrame:React.ComponentType<any>;ErrorPanel:React.ComponentType<any>;LoadingPage:React.ComponentType<any>;EntityForm:React.ComponentType<any>;EntityDetailModal:React.ComponentType<any>;formatDate:(value:string)=>string;go:(path:string)=>void;canPlanRegionalStaff?:boolean;regionalStaffActorId?:string}){
 const [roleError,setRoleError]=useState('');
 const [regionalBusy,setRegionalBusy]=useState(false);
 const [deleteId,setDeleteId]=useState(''),[deletionNotice,setDeletionNotice]=useState('');
 const[data,setData]=useState<any[]>([]),[search,setSearch]=useViewState('users:search',''),[role,setRoleFilter]=useViewState('users:role',''),[loading,setLoading]=useState(true),[error,setError]=useState(''),[modal,setModal]=useState<any|null>(null),[detail,setDetail]=useAdminDetail(data),[modalError,setModalError]=useState(''),[saving,setSaving]=useState(false),[availableRoles,setAvailableRoles]=useState<any[]>([]);
 const [roleSaving,setRoleSaving]=useState(false),[pendingRoleChange,setPendingRoleChange]=useState<{userId:string;kind:'system'|'custom';value:string}|null>(null),[notice,setNotice]=useState('');

 const [emailStatus,setEmailStatus]=useViewState('users:emailStatus','ALL'),[profileStatus,setProfileStatus]=useViewState('users:profileStatus','ALL');
 const [loaded,setLoaded]=useState(false);
 const [regionalRole,setRegionalRole]=useViewState('users:regionalRole',''),[regionalCountry,setRegionalCountry]=useViewState('users:regionalCountry','');
 const countryChoices=canPlanRegionalStaff?regionalStaffFilterCountries(data):[];
 const selectedRegionalRole=canPlanRegionalStaff?regionalRole:'',selectedRegionalCountry=canPlanRegionalStaff?regionalCountry:'';
 const visibleUsers=filterAdminUsers(data,search,role,emailStatus,profileStatus,selectedRegionalRole,selectedRegionalCountry);
 const pagination=useIncrementalRows('users',visibleUsers,JSON.stringify([search,role,emailStatus,profileStatus,selectedRegionalRole,selectedRegionalCountry]));
 const resetFilters=()=>{setSearch('');setRoleFilter('');setEmailStatus('ALL');setProfileStatus('ALL');setRegionalRole('');setRegionalCountry('');setPendingRoleChange(null)};
 const requestId=useRef(0);
 useEditorScroll('users',modal!==null||detail!==null,!loading);
 const load=()=>{
  const request=++requestId.current;
  setLoading(true);setError('');
  // Read the authoritative complete directory once per refresh. All list filters
  // then share the same snapshot, and totals never shrink to a search result.
  return apiGet<any>('/auth/admin/users')
   .then(r=>{if(request===requestId.current){setData(listData(r));setLoaded(true)}})
   .catch(e=>{if(request===requestId.current)setError(e instanceof Error?e.message:'Ошибка загрузки')})
   .finally(()=>{if(request===requestId.current)setLoading(false)});
 };
 useEffect(()=>{void load();return()=>{requestId.current++}},[]);
 const previousFilters=useRef([search,role,emailStatus,profileStatus,selectedRegionalRole,selectedRegionalCountry].join('\0'));
 useEffect(()=>{const key=[search,role,emailStatus,profileStatus,selectedRegionalRole,selectedRegionalCountry].join('\0');if(previousFilters.current!==key){setPendingRoleChange(null);previousFilters.current=key}},[search,role,emailStatus,profileStatus,selectedRegionalRole,selectedRegionalCountry]);
 useEffect(()=>{apiGet<any>('/auth/admin/roles').then(r=>setAvailableRoles(listData<any>(r))).catch(()=>setAvailableRoles([]))},[]);
 const save=async(v:any)=>{
  if(saving)return;
  setSaving(true);setModalError('');
  try{await apiPost('/auth/admin/users',v);setModal(null);setNotice('Пользователь создан');await load()}
  catch(e){setModalError(e instanceof Error?e.message:'Ошибка создания')}
  finally{setSaving(false)}
 };
 const setActive=async(u:any)=>{
  if(roleSaving)return;
  setRoleSaving(true);setError('');setNotice('');
  try{await apiPatch('/auth/admin/users/'+encodeURIComponent(u.id)+'/active',{active:!u.isActive});setNotice('Статус пользователя изменён');await load()}
  catch(e){setError(e instanceof Error?e.message:'Ошибка изменения статуса')}
  finally{setRoleSaving(false)}
 };
 const proposedValue=(u:any,kind:'system'|'custom')=>{
  if(pendingRoleChange&&pendingRoleChange.userId===u.id&&pendingRoleChange.kind===kind)return pendingRoleChange.value;
  return kind==='system'?u.role:u.customRoleId??'';
 };
 const proposeRole=(u:any,kind:'system'|'custom',value:string)=>{
  if(roleSaving)return;
  const saved=kind==='system'?u.role:u.customRoleId??'';
  setPendingRoleChange(value===saved?null:{userId:u.id,kind,value});
  setRoleError('');
  setError('');setNotice('');
 };
 const applyRoleChange=async()=>{
  const pending=pendingRoleChange;
  if(!pending||roleSaving)return;
  const user=data.find(u=>u.id===pending.userId);
  if(!user){setError('Пользователь отсутствует в списке. Обновите страницу.');setPendingRoleChange(null);return}
  setRoleSaving(true);setRoleError('');setError('');setNotice('');
  try{
   const endpoint=pending.kind==='system'?'/role':'/custom-role';
   const payload=pending.kind==='system'?{role:pending.value}:{customRoleId:pending.value||null};
   await apiPatch('/auth/admin/users/'+encodeURIComponent(user.id)+endpoint,payload);
   setPendingRoleChange(null);
   setNotice('Права пользователя '+user.email+' сохранены');
   await load();
  }catch(e){setRoleError(e instanceof Error?e.message:'Ошибка назначения роли')}
  finally{setRoleSaving(false)}
 };
 return <PageFrame title="Пользователи" subtitle="Учётные записи, роли и доступ к системе" action={modal===null&&!detail?<button className="primary-button compact" onClick={()=>setModal({role:'PARTICIPANT'})}><Plus size={15}/>Создать</button>:undefined}>{deletionNotice&&<p role="status">{deletionNotice}</p>}{notice&&<p className="notice" role="status">{notice}</p>}{deleteId&&<PermanentDeletionDialog kind="user" id={deleteId} onClose={()=>setDeleteId('')} onDeleted={result=>{setDeleteId('');setDetail(null);setDeletionNotice(result.storageCleanupPending?'Профиль удалён. Очистка файлов ещё не завершена; сведения сохранены в журнале.':'Учётная запись удалена. Связанный профиль, если был, удалён; командные публикации сохранены.');void load()}}/>}{modal!==null ? <section className="panel resource-editor-page"><div className="resource-editor-heading"><div><span className="eyebrow">СИСТЕМА · УЧЁТНЫЕ ЗАПИСИ</span><h2>Создать пользователя</h2><p>Создайте аккаунт и назначьте минимально необходимые права. Администратор имеет полный доступ к системе.</p></div><button type="button" className="secondary-button" onClick={()=>{setModal(null);setModalError('')}}><ChevronLeft size={16}/>К списку</button></div>{modalError&&<div className="form-error" role="alert"><AlertTriangle size={16}/><span>{modalError}</span></div>}<EntityForm fields={[{name:'email',label:'Email',type:'email',required:true},{name:'password',label:'Пароль',type:'password',required:true},{name:'role',label:'Роль',options:['ADMIN','PARTICIPANT'],required:true}]} initial={modal} saving={saving} onSubmit={save}/></section> : detail ? <EntityDetailModal inline title="Пользователь" item={detail} columns={[{key:'email',label:'Email'},{key:'role',label:'Роль'},{key:'isActive',label:'Активен'},{key:'emailVerifiedAt',label:'Email подтверждён'},{key:'createdAt',label:'Создан'}]} onClose={()=>{if(!regionalBusy){setDetail(null);if(canPlanRegionalStaff)void load()}}} extra={<><div className="user-linked-participant"><strong>Профиль USD:</strong> {detail.participant?<AdminEntityLink kind="participant" id={detail.participant.id}>{profileName(detail.participant)}</AdminEntityLink>:<span>Не привязан</span>}</div>{canPlanRegionalStaff&&<RegionalStaffDraftPanel key={(regionalStaffActorId??'unknown')+':'+detail.id} userId={detail.id} actorId={regionalStaffActorId} targetMode={detail.sportAuthorityMode} onBusyChange={setRegionalBusy}/>}<button className="secondary-button" disabled={regionalBusy} onClick={()=>{setDetail(null);void setActive(detail)}}>{detail.isActive?'Отключить':'Включить'}</button><button className="danger-button" disabled={regionalBusy} onClick={()=>setDeleteId(detail.id)}>Удалить профиль навсегда</button></>}/> : <><div className="users-count-summary" role="status" aria-label="Количество пользователей"><div><span>Всего пользователей</span><strong>{loaded?data.length:'—'}</strong></div><div><span>Почта подтверждена</span><strong>{loaded?data.filter(u=>Boolean(u.emailVerifiedAt)).length:'—'}</strong></div><div><span>Профиль привязан</span><strong>{loaded?data.filter(userHasProfile).length:'—'}</strong></div></div><div className="toolbar users-filter-toolbar">
  <div className="search-box"><Search size={15}/><input type="search" aria-label="Поиск пользователей по email или ФИО" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Email или ФИО профиля"/>
   {search&&<button type="button" className="usd-admin-search-clear" aria-label="Очистить поиск пользователей" onClick={()=>{setSearch('');}}>Очистить</button>}
  </div>
  <CollapsibleFilters activeCount={Number(Boolean(role))+Number(emailStatus!=='ALL')+Number(profileStatus!=='ALL')+Number(Boolean(selectedRegionalRole))+Number(Boolean(selectedRegionalCountry))}>
   <label>Роль <select className="filter-select" aria-label="Фильтр пользователей по роли" value={role} onChange={e=>{setRoleFilter(e.target.value);}}><option value="">Все роли</option><option value="ADMIN">Администратор</option><option value="PARTICIPANT">Участник</option></select></label>
   <label>Подтверждение почты<select aria-label="Фильтр подтверждения почты" value={emailStatus} onChange={e=>{setEmailStatus(e.target.value);}}><option value="ALL">Любое подтверждение</option><option value="VERIFIED">Подтверждена</option><option value="UNVERIFIED">Не подтверждена</option></select></label>
   <label>Привязка профиля<select aria-label="Фильтр привязки профиля" value={profileStatus} onChange={e=>{setProfileStatus(e.target.value);}}><option value="ALL">Любая привязка</option><option value="LINKED">Профиль привязан</option><option value="UNLINKED">Профиль не привязан</option></select></label>
   {canPlanRegionalStaff&&<>
    <label>Региональная роль (план)<select aria-label="Фильтр региональной роли" value={selectedRegionalRole} onChange={e=>{setRegionalRole(e.target.value);if(e.target.value==='NONE')setRegionalCountry('')}}><option value="">Любая</option><option value="ASSIGNED">С черновиком</option><option value="PARTNER">Партнёр</option><option value="JUDGE">Судья</option><option value="NONE">Без черновика</option></select></label>
    <label>Страна назначения<select aria-label="Фильтр страны назначения" value={selectedRegionalCountry} disabled={selectedRegionalRole==='NONE'} onChange={e=>setRegionalCountry(e.target.value)}><option value="">Все страны</option>{countryChoices.map(row=><option key={row.code} value={row.code}>{row.name} · {row.code}</option>)}{selectedRegionalCountry&&!countryChoices.some(row=>row.code===selectedRegionalCountry)&&<option value={selectedRegionalCountry}>{selectedRegionalCountry} (нет записей)</option>}</select></label>
   </>}
  </CollapsibleFilters>
  <button type="button" className="secondary-button compact" aria-label="Обновить список пользователей" disabled={loading} onClick={()=>void load()}><RefreshCw size={14}/></button>
  {(search||role||emailStatus!=='ALL'||profileStatus!=='ALL'||selectedRegionalRole||selectedRegionalCountry)&&<button type="button" className="secondary-button compact" onClick={resetFilters}>Сбросить фильтры пользователей</button>}
  <span className="row-count" role="status">Найдено {loading?'…':visibleUsers.length} из {loaded?data.length:'—'}</span>
 </div>{error&&<ErrorPanel message={error} retry={load}/>}<div className="panel table-wrap">{loading?<LoadingPage small/>:visibleUsers.length===0?<div className="usd-admin-filter-empty"><p>Пользователи не найдены. Измените поиск или фильтр.</p><button type="button" className="secondary-button compact" onClick={resetFilters}>Сбросить поиск и фильтры</button></div>:<table className="data-table"><thead><tr><th>Email</th><th>Профиль USD</th><th>Роль</th><th>Статус</th><th>Подтверждение</th><th>Создан</th><th/></tr></thead><tbody>{pagination.rows.map(u=><tr key={u.id} className="clickable-row" tabIndex={0} aria-label={'Открыть пользователя '+u.email} onClick={()=>setDetail(u)} onKeyDown={e=>{if(e.target===e.currentTarget&&(e.key==='Enter'||e.key===' ')){e.preventDefault();setDetail(u)}}}><td data-label="Email">{u.email}</td><td data-label="Профиль USD">{u.participant?<AdminEntityLink kind="participant" id={u.participant.id}>{profileName(u.participant)}</AdminEntityLink>:<span className="muted">Не привязан</span>}</td><td data-label="Роль" className="user-access-cell"><div className="user-role-controls" onClick={e=>e.stopPropagation()}>
  <select className="inline-select" aria-label={'Системная роль '+u.email} value={proposedValue(u,'system')} disabled={roleSaving} onChange={e=>proposeRole(u,'system',e.target.value)}><option value="ADMIN">Администратор</option><option value="PARTICIPANT">Участник</option></select>
  <select className="inline-select" aria-label={'Пользовательская роль '+u.email} value={proposedValue(u,'custom')} disabled={roleSaving} onChange={e=>proposeRole(u,'custom',e.target.value)}><option value="">Без пользовательской роли</option>{availableRoles.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select>
  {u.customRole&&<small>Дополнительная роль: {u.customRole.name}</small>}
  {canPlanRegionalStaff&&(()=>{const draft=readRegionalListDraft(u.regionalStaffDraft);return draft?<span className="usd-user-regional-draft" title="Запланированное назначение, права не выданы"><small>Черновик · {draft.stageId?(draft.stageContextVerified?'Один этап':'Этап требует сверки'):'Вся серия'}</small><strong>{draft.role==='PARTNER'?'Партнёр':'Судья'} · {draft.countryName}</strong></span>:u.regionalStaffDraft? <small>Региональный контекст не подтверждён</small>:null})()}
  {canPlanRegionalStaff&&<button type="button" className="secondary-button compact" aria-label={'Региональная роль и страна '+u.email} disabled={roleSaving||!!pendingRoleChange} onClick={()=>setDetail(u)}><Globe2 size={14} aria-hidden="true"/>Роль и страна</button>}
  {pendingRoleChange&&pendingRoleChange.userId===u.id&&<div className="user-role-confirmation" role="group" aria-label={'Изменение роли пользователя '+u.email}>
   <p>{pendingRoleChange.kind==='system'
    ?pendingRoleChange.value==='ADMIN'?'Администратор получит полный доступ к системе USD.':'Административные права будут отозваны.'
    :'Пользовательские права доступа будут изменены.'}</p>
   <ActionError message={roleError} reveal/>
   <div className="user-role-confirmation-actions">
    <button type="button" className="primary-button compact" disabled={roleSaving} onClick={()=>void applyRoleChange()}>{roleSaving?'Сохраняем…':'Подтвердить изменение роли'}</button>
    <button type="button" className="secondary-button compact" disabled={roleSaving} onClick={()=>{setRoleError('');setPendingRoleChange(null)}}>Отмена</button>
   </div>
  </div>}
 </div></td><td data-label="Статус"><span className={`badge ${u.isActive?'good':''}`}>{u.isActive?'Активен':'Отключён'}</span></td><td data-label="Подтверждение">{u.emailVerifiedAt?'Да':'Нет'}</td><td data-label="Создан">{formatDate(u.createdAt)}</td><td data-label="Действия" className="row-actions" onClick={e=>e.stopPropagation()}><button className="secondary-button compact" type="button" disabled={roleSaving} aria-label={'Изменить статус пользователя '+u.email} onClick={()=>void setActive(u)}>{u.isActive?'Отключить':'Включить'}</button></td></tr>)}</tbody></table>}{!loading&&<AdminLoadMore label="пользователей" total={visibleUsers.length} shown={pagination.rows.length} onMore={pagination.showMore}/>}</div></>}</PageFrame>
}

export default UsersPage;
