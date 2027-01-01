import {registrationDirectionLabel} from '../participant/registration-classes';
import './competition-operator-polish.css';
import StageControlProgress from './StageControlProgress';
import {AdminEntityLink} from './AdminEntityLink';
import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {AlertTriangle,ArrowUpRight,CarFront,Check,ChevronRight,ClipboardCheck,Flag,HardDrive,Info,LockKeyhole,Plus,RefreshCw,ScanQrCode,Search,ShieldAlert,Trophy,Users,X} from 'lucide-react';
import {apiGet,apiPatch,apiPost,listData,type User} from '../api';
import {judgingNumbers,judgingResultLink} from './results-operations-model';
import {isPendingEquipment,walkInRegistrationPath} from './event-ops-model';
import {canChangeDayInspection,dayPath,dayStatus,eventDayCounts,eventDaySnapshotView,filterEventDayRows,hasDayPermission,stageIsReadOnly,type DayRow,type DayStatus} from './event-day-model';
import {loadOperationalStages} from './operational-stages';
import {chooseInitialStage,USD_STAGE_TIME_ZONE,type CalendarStage} from './stage-calendar';
import {buildOfflineEventPackage} from './offline-event-model';
import {createOfflineVault} from './offline-event-vault';
import './event-day.css';

type Stage=CalendarStage&{name:string;city?:string|null;stageNumber?:number|null};
const statusLabels:Record<DayStatus,string>={ALL:'Активные',PASSED:'Допущены',PENDING:'Ожидают проверки',FAILED:'Не прошли',CANCELLED:'Отменены',EQUIPMENT:'Без конфигурации'};
const statusClass=(status:string)=>status==='PASSED'?'is-passed':status==='FAILED'?'is-failed':status==='CANCELLED'?'is-cancelled':'is-pending';
const participantLabel=(row:DayRow)=>[row.participant?.lastName,row.participant?.firstName,row.participant?.middleName].filter(Boolean).join(' ')||'Участник без имени';
const carLabel=(row:DayRow)=>[row.car?.brand,row.car?.model].filter(Boolean).join(' ')||'Автомобиль не указан';
const stageLabel=(stage:Stage)=>['№'+(stage.stageNumber??'—'),stage.name,stage.city].filter(Boolean).join(' · ');
const dateLabel=(date?:string|null)=>date?new Date(date).toLocaleDateString('ru-RU',{day:'2-digit',month:'long',year:'numeric',timeZone:USD_STAGE_TIME_ZONE}):'Дата этапа не задана';
function displayError(value:unknown,fallback:string){return value instanceof Error?value.message:fallback;}

export default function EventDayPage({path,go,user,PageFrame,Empty,LoadingPage}:{
 path:string;go:(path:string)=>void;user:User;
 PageFrame:React.ComponentType<any>;Empty:React.ComponentType<any>;LoadingPage:React.ComponentType<any>;
}){
 const requested=new URLSearchParams(path.split('?')[1]??'').get('stageId')??'';
 const [stageId,setStageId]=useState(requested);
 const [stages,setStages]=useState<Stage[]>([]);
 const [stagesBusy,setStagesBusy]=useState(true);
 const [storedRows,setRows]=useState<DayRow[]>([]),[loading,setLoading]=useState(false),[loadedStage,setLoadedStage]=useState('');
 const [snapshotFailed,setSnapshotFailed]=useState(false);
 const [error,setError]=useState(''),[notice,setNotice]=useState('');
 const [autoRefresh,setAutoRefresh]=useState(false),[lastUpdated,setLastUpdated]=useState<string|null>(null);
 const [search,setSearch]=useState(''),[filter,setFilter]=useState<DayStatus>('ALL');
 const [savingId,setSavingId]=useState(''),[confirmPass,setConfirmPass]=useState('');
 const [failId,setFailId]=useState(''),[failureReason,setFailureReason]=useState('');
 const [showExtraDayActions,setShowExtraDayActions]=useState(false);
 const [offlinePrepOpen,setOfflinePrepOpen]=useState(false),[offlinePass,setOfflinePass]=useState(''),[offlineConfirm,setOfflineConfirm]=useState(''),[offlineSaving,setOfflineSaving]=useState(false);
 const requestId=useRef(0),saveGuard=useRef(false),readInFlight=useRef(false);
 const searchInputRef=useRef<HTMLInputElement>(null);
 const canList=hasDayPermission(user,'registrations','view');
 const canSeeInspections=hasDayPermission(user,'inspections','view');
 const canRegister=hasDayPermission(user,'registrations','create')&&canSeeInspections;
 const canPrepareOffline=hasDayPermission(user,'inspections','create')&&canSeeInspections;
 const canExportVenue=user.role==='ADMIN'&&canList;
 const canSeeResults=hasDayPermission(user,'results','view');
 const canEnterResult=hasDayPermission(user,'results','create')&&canSeeResults;
 const selected=stages.find(s=>s.id===stageId);
 const readOnly=stageIsReadOnly(selected);
 const {hasSnapshot,fresh:snapshotFresh}=eventDaySnapshotView(stageId,loadedStage,loading,snapshotFailed);
 const rows=useMemo(()=>hasSnapshot?storedRows:[],[hasSnapshot,storedRows]);
 const counts=useMemo(()=>eventDayCounts(rows),[rows]);
 const visible=useMemo(()=>filterEventDayRows(rows,search,filter),[rows,search,filter]);
 const stageOptions=useMemo(()=>[...stages].sort((a,b)=>Date.parse(b.date??'')-Date.parse(a.date??'')),[stages]);
 // Keyboard operators can jump to exact-number/name lookup without scrolling.
 // Never steal shortcuts from editable controls, modifier chords or modal dialogs.
 useEffect(()=>{
  if(!canList||!selected||stagesBusy)return;
  const onSearchShortcut=(event:KeyboardEvent)=>{
   if(event.key!=='/'||event.altKey||event.ctrlKey||event.metaKey||event.repeat)return;
   if(event.target instanceof HTMLElement &&
      (event.target.isContentEditable||['INPUT','TEXTAREA','SELECT'].includes(event.target.tagName)))return;
   if(document.querySelector('[role="dialog"][aria-modal="true"]'))return;
   event.preventDefault();
   searchInputRef.current?.focus();
  };
  window.addEventListener('keydown',onSearchShortcut);
  return()=>window.removeEventListener('keydown',onSearchShortcut);
 },[canList,selected?.id,stagesBusy]);

 useEffect(()=>{
  if(requested&&requested!==stageId){setStageId(requested);setFilter('ALL');setSearch('');}
 },[requested]);
 useEffect(()=>{
  if(!canList){setStagesBusy(false);return;}
  let alive=true;
  setStagesBusy(true);setError('');
  const endpoint=hasDayPermission(user,'stages','view')?'/stages':'/stages/public';
  loadOperationalStages<Stage>(endpoint).then(items=>{
   if(!alive)return;
   setStages(items);
   if(!requested&&items.length){
    const initial=chooseInitialStage(items);
    setStageId(initial);
    // Preserve the URL used for linking the desk, without leaving the app.
    const url=new URL(window.location.href);
    url.searchParams.set('stageId',initial);
    window.history.replaceState(window.history.state,'',url.pathname+url.search);
   }
  }).catch(e=>{if(alive)setError(displayError(e,'Не удалось загрузить этапы'))})
   .finally(()=>{if(alive)setStagesBusy(false)});
  return()=>{alive=false};
 },[canList,user.customRoleId,user.role]);
 const load=useCallback(async(id:string)=>{
  if(!id||!canList)return false;
  const token=++requestId.current;
  readInFlight.current=true;setLoading(true);setError('');
  try{
   const result=await apiGet('/registrations?stageId='+encodeURIComponent(id));
   if(token!==requestId.current)return false;
   setRows(listData<DayRow>(result).filter(r=>r?.id));setLoadedStage(id);setLastUpdated(new Date().toISOString());setSnapshotFailed(false);
   return true;
  }catch(e){if(token===requestId.current){setSnapshotFailed(true);setError(displayError(e,'Не удалось загрузить регистрации этапа'))}return false}
  finally{if(token===requestId.current){readInFlight.current=false;setLoading(false)}}
 },[canList]);
 useEffect(()=>{
  setRows([]);setLoadedStage('');setLastUpdated(null);setSnapshotFailed(false);setConfirmPass('');setFailId('');setFailureReason('');
  if(!selected){requestId.current++;readInFlight.current=false;setLoading(false);return;}
  void load(stageId);
  return()=>{requestId.current++};
 },[selected?.id,load]);
 useEffect(()=>{if(!autoRefresh||!selected||readOnly||loading||savingId||confirmPass||failId||offlinePrepOpen||offlineSaving)return;const timer=window.setTimeout(()=>{if(document.visibilityState==='visible'){if(!saveGuard.current&&!readInFlight.current)void load(stageId)}else setAutoRefresh(false)},20000);return()=>window.clearTimeout(timer)},[autoRefresh,selected?.id,readOnly,loading,savingId,confirmPass,failId,offlinePrepOpen,offlineSaving,stageId,load]);
 const changeStage=(id:string)=>{
  if(savingId||saveGuard.current)return;
  setStageId(id);setFilter('ALL');setSearch('');setNotice('');
  go(id?dayPath('/admin/event-day',id):'/admin/event-day');
 };
 const refresh=async()=>{if(stageId&&!savingId&&!saveGuard.current&&!readInFlight.current)await load(stageId)};
 const prepareOffline=async()=>{
  if(!selected||!snapshotFresh||readInFlight.current||offlineSaving||readOnly||!canPrepareOffline)return;
  if(offlinePass.length<14||offlinePass!==offlineConfirm){setError('Для пакета требуется пароль не короче 14 символов и точное подтверждение.');return;}
  setOfflineSaving(true);setError('');setNotice('');
  try{
   const payload=buildOfflineEventPackage({stage:selected,rows,actor:{id:user.id,role:user.customRole?.name??user.role}});
   await createOfflineVault(payload,offlinePass);
   setOfflinePass('');setOfflineConfirm('');setOfflinePrepOpen(false);
   go('/offline-event');
  }catch(e){setError(displayError(e,'Не удалось зашифровать пакет. Возможно, на устройстве уже есть сохранённые черновики.'))}
  finally{setOfflineSaving(false)}
 };

 const inspectionPath=(row:DayRow)=>dayPath('/admin/inspections',stageId,row.id);
 const saveInspection=async(row:DayRow,status:'PASSED'|'FAILED')=>{
  if(!snapshotFresh||!canChangeDayInspection(user,row,readOnly)||savingId||saveGuard.current||readInFlight.current)return;
  if(dayStatus(row)===status){setConfirmPass('');setFailId('');setFailureReason('');setNotice('Этот статус уже подтверждён сервером. Повторная запись не нужна.');return;}
  if(status==='FAILED'&&!failureReason.trim()){setError('Для отказа в допуске обязательно укажите причину.');return;}
  const current=row.stageInspection??row.inspection;
  saveGuard.current=true;const writeToken=requestId.current;
  setSavingId(row.id);setNotice('');setError('');
  try{
   const body={status,notes:status==='FAILED'?failureReason.trim():null};
   if(current?.id)await apiPatch('/inspections/'+encodeURIComponent(current.id),body);
   else await apiPost('/inspections',{registrationId:row.id,status,...(status==='FAILED'?{notes:failureReason.trim()}:{})});
   if(writeToken!==requestId.current)return;
   setConfirmPass('');setFailId('');setFailureReason('');
   const refreshed=await load(stageId);
   if(requestId.current!==writeToken+1)return;
   setNotice((status==='PASSED'?'Допуск подтверждён для '+participantLabel(row):'Причина отказа сохранена для '+participantLabel(row))+(refreshed?'':'. Список не обновился — обновите его перед следующим действием.'));
  }catch(e){if(writeToken===requestId.current){setSnapshotFailed(true);setError(displayError(e,'Не удалось подтвердить сохранение инспекции')+'. Обновите список и проверьте статус перед повторным действием.')}}
  finally{saveGuard.current=false;setSavingId('')}
 };
 const linkToResults=(row:DayRow)=>go(judgingResultLink(stageId,row.id));
 const filterCounts:Record<DayStatus,number>={ALL:counts.active,PENDING:counts.pending,PASSED:counts.passed,FAILED:counts.failed,EQUIPMENT:counts.equipment,CANCELLED:counts.cancelled};
 const filteredTotal=filterCounts[filter];
 const jumpToRoster=()=>{(document.activeElement as HTMLElement|null)?.blur?.();document.getElementById('event-day-records')?.scrollIntoView({block:'start',behavior:'auto'})};
 return <PageFrame className="event-ops-page event-day-page" title="День соревнований" subtitle="Единый рабочий список: въезд, допуски, классы и судейство"
  action={<button type="button" className="secondary-button compact" disabled={loading||stagesBusy||!!savingId||!selected} onClick={()=>void refresh()}><RefreshCw size={15}/>Обновить список</button>}>
  {!canList?<section className="panel event-day-blocked" role="alert"><ShieldAlert size={24}/><h2>Нет доступа к рабочему списку</h2><p>Для работы необходимы права «Регистрации → просмотр». Права на инспекции, регистрацию и результаты настраиваются отдельно.</p></section>:<>
   <section className="panel event-day-heading">
    <div><span className="eyebrow">USD / ОПЕРАТОРСКИЙ ЦЕНТР</span><h2>Рабочая площадка</h2><p>Один список и один выбранный этап для всех действий. Обновление использует текущий сервер — не заменяет автономный режим без сервера.</p></div>
    <div className="usd-event-refresh"><label><input type="checkbox" checked={autoRefresh} disabled={readOnly} onChange={e=>setAutoRefresh(e.target.checked)}/> Автообновление 20 сек.</label><small role="status">{hasSnapshot&&lastUpdated?(snapshotFailed?'Устаревшие данные на ':loading?'Обновляем · данные на ':'Данные на ')+new Date(lastUpdated).toLocaleTimeString('ru-RU'):'Снимок не загружен'}</small></div><label className="event-day-stage-picker">Текущий этап
     <select aria-label="Этап рабочего центра" disabled={stagesBusy||!!savingId} value={stageId} onChange={e=>changeStage(e.target.value)}>
      <option value="">{stagesBusy?'Загрузка этапов…':'Выберите этап'}</option>
      {stageOptions.map(stage=><option value={stage.id} key={stage.id}>{stageLabel(stage)}</option>)}
     </select>
    </label>
   </section>
   {error&&<div className="form-error" role="alert"><AlertTriangle size={16}/>{error}</div>}
   {notice&&<div className="notice" role="status"><Check size={16}/>{notice}</div>}
   {snapshotFailed&&hasSnapshot&&<p className="form-error" role="status">Показан последний полученный список. Подтверждение допуска, отказ и подготовка локального пакета недоступны до успешного обновления.</p>}
   {stagesBusy?<LoadingPage small/>:!selected?<section className="panel"><Empty text={stageId?'Выбранный этап не найден или недоступен для вашей роли. Укажите другой этап.':'Выберите этап для работы'}/></section>:<>
    <section className="event-day-stage-context" aria-label="Информация об этапе"><Flag size={17}/><strong>{selected.name}</strong><span>{selected.city||'Город не указан'} · {dateLabel(selected.date)}</span><button type="button" className="secondary-button compact event-day-list-jump" onClick={jumpToRoster}>↓ К списку участников</button>{readOnly&&<span className="event-day-read-only"><Info size={14}/>Архив: изменения инспекций отключены</span>}</section>
    {(window as Window & {__USD_VENUE_MODE__?:unknown}).__USD_VENUE_MODE__===true&&
     <p className="event-day-live-link"><a href={'http://'+window.location.hostname+'/venue/live'} target="_blank" rel="noopener noreferrer">
      <Trophy size={17}/>Открыть локальное LIVE-табло этапа ↗
     </a><small>Только Wi-Fi площадки; результаты обновляются автоматически.</small></p>}
    <section className="event-day-overview" aria-label="Сводка дня соревнований">
     {([
      ['ALL','Активных',counts.active],
      ['PENDING','Ожидают осмотра',counts.pending],
      ['PASSED','Допущено',counts.passed],
      ['FAILED','Не прошли',counts.failed],
      ['EQUIPMENT','Без оборудования',counts.equipment],
      ['CANCELLED','Отменено',counts.cancelled],
     ] as Array<[DayStatus,string,number]>).map(([id,title,count])=>
      <button type="button" className={'event-day-metric '+(filter===id?'is-active':'')} aria-pressed={filter===id} key={id} onClick={()=>{setFilter(id);jumpToRoster()}}><span>{title}</span><strong>{hasSnapshot?count:'—'}</strong></button>)}
    </section>
    {canSeeResults&&snapshotFresh&&<StageControlProgress rows={rows} stageId={stageId} go={go} canInspect={canSeeInspections}/>}
    <section className="panel event-day-actions" aria-label="Быстрые действия этапа">
     <div><h3>Следующее действие</h3><p>Создавайте профиль на въезде, сканируйте QR, оформляйте допуск и передавайте участников на судейство.</p></div>
     <div className="event-day-action-buttons">
      {canRegister&&!readOnly&&<button type="button" className="primary-button compact" onClick={()=>go(walkInRegistrationPath(stageId))}><Plus size={15}/>Регистрация на въезде</button>}
      {canSeeInspections&&<button type="button" className="secondary-button compact" onClick={()=>go('/admin/inspections?stageId='+encodeURIComponent(stageId)+'&scan=1')}><ScanQrCode size={15}/>QR / USD ID</button>}
      <button type="button" className="secondary-button compact event-day-more-toggle" aria-controls="event-day-extra-actions" aria-expanded={showExtraDayActions} onClick={()=>setShowExtraDayActions(v=>!v)}>{showExtraDayActions?'Скрыть действия':'Ещё действия'}</button>
      <div id="event-day-extra-actions" className={'event-day-extra-actions'+(showExtraDayActions?' is-open':'')}>
      {canSeeInspections&&<button type="button" className="secondary-button compact" onClick={()=>go(dayPath('/admin/inspections',stageId))}><ClipboardCheck size={15}/>Все инспекции</button>}
      {(canSeeInspections||canSeeResults)&&<button type="button" className="secondary-button compact" aria-pressed={filter==='PASSED'} onClick={()=>{setSearch('');setFilter('PASSED');jumpToRoster()}}><Check size={15}/>Сформировать список допущенных · {hasSnapshot?counts.passed:'—'}</button>}
      {canSeeResults&&<button type="button" className="secondary-button compact" onClick={()=>go(judgingResultLink(stageId))}><Trophy size={15}/>Судейский протокол</button>}
      {canExportVenue&&<button type="button" className="secondary-button compact" onClick={()=>go('/admin/venue-server?stageId='+encodeURIComponent(stageId))}><HardDrive size={15}/>Подготовить офлайн-сервер</button>}
      {canExportVenue&&<span className="event-day-venue-export-warning">Настоящий пакет и отдельный ключ для входа действующих судей скачиваются в разделе офлайн-сервера. Пакет действует до 72 часов.</span>}
      {canPrepareOffline&&!readOnly&&<button type="button" className="secondary-button compact" disabled={!snapshotFresh} aria-expanded={offlinePrepOpen} onClick={()=>setOfflinePrepOpen(x=>!x)}><HardDrive size={15}/>Подготовить автономный пакет</button>}
      <button type="button" className="secondary-button compact" onClick={()=>go('/offline-event')}><LockKeyhole size={15}/>Открыть локальные черновики</button>
      </div>
     </div>
    </section>
    {offlinePrepOpen&&canPrepareOffline&&!readOnly&&<section className="panel event-day-offline-prepare" aria-label="Подготовка автономного пакета">
     <h3><LockKeyhole size={19}/>Защищённый пакет на это устройство</h3>
     <p>Сохранится минимум данных выбранного этапа: ФИО, автомобиль, номер, классы и текущий статус осмотра. Без телефонов, email, JWT и всей базы USD. Пакет действует 72 часа и шифруется AES-GCM.</p>
     <p className="event-day-offline-warning">Это резервный офлайн-режим одного устройства. Он позволяет сохранять черновики без интернета и отправлять их через защищённый API после восстановления связи. Для нескольких судей предназначен локальный сервер на ноутбуке через Wi-Fi-роутер.</p>
     <form onSubmit={e=>{e.preventDefault();void prepareOffline()}}>
      <div className="event-day-offline-fields">
       <label>Пароль пакета (от 14 символов)<input type="password" autoComplete="new-password" minLength={14} maxLength={128} value={offlinePass} onChange={e=>setOfflinePass(e.target.value)} required/></label>
       <label>Повторите пароль<input type="password" autoComplete="new-password" minLength={14} maxLength={128} value={offlineConfirm} onChange={e=>setOfflineConfirm(e.target.value)} required/></label>
      </div>
      <div className="event-day-row-actions">
       <button type="submit" className="primary-button compact" disabled={offlineSaving||!snapshotFresh||offlinePass.length<14||offlinePass!==offlineConfirm}>Зашифровать {rows.length} регистраций и открыть</button>
       <button type="button" className="secondary-button compact" onClick={()=>{setOfflinePrepOpen(false);setOfflinePass('');setOfflineConfirm('')}}>Отмена</button>
      </div>
     </form>
     <small>Если на устройстве уже есть пакет, сначала перенесите его черновики и удалите его вручную. Запись поверх запрещена. Перед отключением интернета откройте автономный экран и убедитесь, что оболочка установлена.</small>
    </section>}
    <section id="event-day-records" className="panel event-day-roster" aria-label="Рабочий список участников">
     <header className="event-day-roster-head"><div><span className="eyebrow">СПИСОК УЧАСТНИКОВ</span><h3>{filter==='PASSED'?'Итоговый список допущенных':statusLabels[filter]}</h3><p>{filter==='PASSED'?'Здесь только действующие регистрации с подтверждённой общей инспекцией.':'Поиск по точному номеру участника, ФИО, автомобилю, госномеру и классу.'}</p></div><span aria-live="polite" role="status" className="event-day-count">{hasSnapshot?visible.length+' из '+filteredTotal:loading?'Загрузка…':'Нет данных'}</span></header>
     <div className="event-day-search" role="search"><Search size={19}/><input ref={searchInputRef} type="search" aria-label="Поиск участника в день соревнований" aria-keyshortcuts="/" value={search} onChange={e=>setSearch(e.target.value)} onKeyDown={e=>{if(e.key==='Escape'&&search){e.preventDefault();setSearch('')}}} placeholder="№ участника, ФИО, госномер, автомобиль, класс…" autoComplete="off"/>{search&&<button type="button" className="secondary-button compact event-day-search-clear" aria-label="Очистить поиск" onClick={()=>setSearch('')}><X size={16} aria-hidden="true"/><span>Очистить</span></button>}</div>
     <div className="event-day-filter-tabs" role="group" aria-label="Статус допуска">{(['ALL','PENDING','PASSED','FAILED','EQUIPMENT','CANCELLED'] as DayStatus[]).map(value=><button type="button" className={'secondary-button compact '+(filter===value?'active':'')} key={value} aria-pressed={filter===value} aria-label={statusLabels[value]+' '+(hasSnapshot?filterCounts[value]:'нет данных')} onClick={()=>setFilter(value)}>{statusLabels[value]}{' '}<span className="event-day-filter-count" aria-hidden="true">{hasSnapshot?filterCounts[value]:'—'}</span></button>)}</div>
     {!hasSnapshot?(loading?<LoadingPage small/>:<Empty text="Список ещё не получен. Нажмите «Обновить список»."/>):visible.length===0?<div className="usd-admin-filter-empty"><Empty text={rows.length?'По текущему фильтру участники не найдены':'На выбранном этапе нет регистраций'}/>{rows.length>0&&(search||filter!=='ALL')&&<button type="button" className="secondary-button compact" onClick={()=>{setSearch('');setFilter('ALL')}}>Сбросить поиск и статус</button>}</div>:<div className="event-day-list">
      {visible.map(row=>{
       const inspected=dayStatus(row),numbers=judgingNumbers(row),canInspect=canSeeInspections,canEdit=canChangeDayInspection(user,row,readOnly),incomplete=isPendingEquipment(row);
       const classes=(row.classes??[]).map(c=>[registrationDirectionLabel(c,''),c.class?.name].filter(Boolean).join(' · ')).filter(Boolean);
       return <article className="event-day-person" key={row.id}>
        <div className="event-day-person-head">
         <div className="event-day-number"><span>НОМЕР</span><strong>{numbers.length?numbers.map(n=>String(n).padStart(3,'0')).join(' / '):'—'}</strong></div>
         <div className="event-day-person-details"><h4><AdminEntityLink kind="participant" id={row.participantId}>{participantLabel(row)}</AdminEntityLink></h4><p className="event-day-car-line"><CarFront size={14} aria-hidden="true"/><span className="event-day-car-description"><AdminEntityLink kind="car" id={row.car?.id??row.carId}>{carLabel(row)}</AdminEntityLink>{row.car?.registrationNumber&&<span className="event-day-car-plate"> · {row.car.registrationNumber}</span>}</span></p>{incomplete&&<small className="event-day-equipment">Конфигурация ожидает заполнения после этапа</small>}</div>
         <span className={'event-day-status '+statusClass(inspected)}>{inspected==='PASSED'?'Допущен':inspected==='FAILED'?'Не прошёл':inspected==='CANCELLED'?'Отменена':'Ожидает осмотра'}</span>
        </div>
        <div className="event-day-classes">{classes.length?classes.map((name,i)=><span key={i}>{name}</span>):<span>Классы не назначены</span>}</div>
        {failId===row.id&&<div className="event-day-confirm" role="group" aria-label={'Причина отказа '+participantLabel(row)}>
         <label>Причина отказа в допуске<textarea rows={3} maxLength={2000} autoFocus value={failureReason} onChange={e=>setFailureReason(e.target.value)} placeholder="Укажите конкретную причину, обязательное поле"/></label>
         <div className="event-day-row-actions"><button type="button" className="danger-button compact" disabled={!!savingId||!snapshotFresh||!canEdit||!failureReason.trim()} onClick={()=>void saveInspection(row,'FAILED')}>Подтвердить отказ</button><button type="button" className="secondary-button compact" disabled={!!savingId} onClick={()=>{setFailId('');setFailureReason('')}}>Отмена</button></div>
        </div>}
        {confirmPass===row.id&&<div className="event-day-confirm" role="group" aria-label={'Подтверждение допуска '+participantLabel(row)}>
         <p>Подтвердить допуск для {participantLabel(row)} · {carLabel(row)}?</p><div className="event-day-row-actions"><button type="button" className="primary-button compact" disabled={!!savingId||!snapshotFresh||!canEdit} onClick={()=>void saveInspection(row,'PASSED')}>Подтвердить допуск</button><button type="button" className="secondary-button compact" disabled={!!savingId} onClick={()=>setConfirmPass('')}>Отмена</button></div>
        </div>}
        <div className="event-day-row-actions">
         {canInspect&&<button type="button" className="secondary-button compact" disabled={!!savingId} onClick={()=>go(inspectionPath(row))}>Осмотр и классы<ChevronRight size={14}/></button>}
         {canEdit&&inspected!=='PASSED'&&<button type="button" className="primary-button compact" disabled={!!savingId||!snapshotFresh} onClick={()=>{setConfirmPass(row.id);setFailId('');setFailureReason('')}}><Check size={14}/>Допустить</button>}
         {canEdit&&inspected!=='FAILED'&&<button type="button" className="secondary-button compact" disabled={!!savingId||!snapshotFresh} onClick={()=>{setFailId(row.id);setConfirmPass('');setFailureReason('')}}><X size={14}/>Отказать</button>}
         {inspected==='PASSED'&&canSeeResults&&<button type="button" className={canEnterResult?'primary-button compact':'secondary-button compact'} disabled={!!savingId} onClick={()=>linkToResults(row)}><Trophy size={14}/>{canEnterResult?'Внести результат':'Результаты'}<ArrowUpRight size={14}/></button>}
        </div>
       </article>;
      })}
     </div>}
     <footer className="event-day-roster-footer"><span><Users size={14}/> {hasSnapshot?counts.people:'—'} уникальных участников · {hasSnapshot?counts.active:'—'} активных регистраций</span><span><ShieldAlert size={14}/> Работа с текущим API: центральный сервер или локальный LAN. Без доступа к серверу изменения не отправляются.</span></footer>
    </section>
   </>}
  </>}
 </PageFrame>;
}
