import RegionalJudgeMeasurementAuthorityPanel from './RegionalJudgeMeasurementAuthorityPanel';
import {measurementGrantUiAvailable} from '../regional-measurement/measurement-gate';
import PartnerEventDraftAuthorityPanel from '../partner-event-drafts/PartnerEventDraftAuthorityPanel';
import PartnerNationalStageAuthorityPanel from '../partner-national-stages/PartnerNationalStageAuthorityPanel';
import {updateRegionalStaffBusyLane,type RegionalStaffBusyLane} from './regional-staff-busy-lanes';
import RegionalJudgeInspectionAuthorityPanel from './RegionalJudgeInspectionAuthorityPanel';
import {judgeInspectionGrantUiAvailable} from '../regional-inspection/inspection-authority-gate';
import RegionalStaffCalendarAuthorityPanel,{type AuthorityState} from './RegionalStaffCalendarAuthorityPanel';
import {regionalCalendarUiAvailable} from '../regional-calendar/regional-calendar-gate';
import {isVenueLan} from '../venue-runtime';
import RegionalStaffHoldPanel from './RegionalStaffHoldPanel';
import {useEffect,useRef,useState,type FormEvent} from 'react';
import {Globe2,ShieldCheck,CalendarDays,RefreshCw,Save,Trash2} from 'lucide-react';
import {apiGet,apiPostOnce,apiPutOnce} from '../api';
import {parseScopedSeasonCatalog,parseScopedStageCatalog,type ScopedSeason} from './season-year-readiness';
import {changeRegionalCountry,changeRegionalRole,confirmsRegionalWrite,countrySeriesOption,initialRegionalSelection,parseRegionalStaffProjection,regionalStaffWriteBody,scopedStageProof,type RegionalStaffCountry,type RegionalStaffProjection,type RegionalStaffSelection,type StageProof} from './regional-staff-draft-model';
import './regional-staff-draft.css';

const base='/competition-contexts/admin';
const message=(error:unknown)=>error instanceof Error?error.message:'Не удалось выполнить запрос';
const status=(error:unknown)=>(error as {status?:number}|null)?.status;

function useCatalog<T>(path:string,readSerial:number,parse:(data:unknown)=>T|null,onDenied:()=>void){
 const [resolved,setResolved]=useState<{path:string;serial:number;data:T|null;error:string}|null>(null);
 // The parser closes over the exact scope encoded in the path. Changing that
 // path or its serial invalidates even a delayed earlier response.
 useEffect(()=>{let live=true;void apiGet<unknown>(path).then(value=>{if(live){const data=parse(value);setResolved({path,serial:readSerial,data,error:data?'':'Ответ справочника не соответствует выбранному контексту.'})}}).catch(error=>{if(live){if(status(error)===401||status(error)===403){setResolved({path,serial:readSerial,data:null,error:'Недостаточно прав для региональных назначений.'});onDenied()}else setResolved({path,serial:readSerial,data:null,error:message(error)})}});return()=>{live=false};},[path,readSerial]);
 return resolved?.path===path&&resolved.serial===readSerial?{data:resolved.data,error:resolved.error,loading:false}:{data:null,error:'',loading:true};
}

function Pager({page,pages,onPage,disabled}:{page:number;pages:number;onPage:(page:number)=>void;disabled:boolean}){
 return pages>1?<div className="regional-staff-pager"><button type="button" className="secondary-button compact" disabled={disabled||page<=1} onClick={()=>onPage(page-1)}>Предыдущая</button><span>Страница {page} из {pages}</span><button type="button" className="secondary-button compact" disabled={disabled||page>=pages} onClick={()=>onPage(page+1)}>Следующая</button></div>:null;
}
function StageChoices({country,season,proof,onChange,disabled,onDenied}:{country:RegionalStaffCountry;season:ScopedSeason;proof:StageProof|null;onChange:(proof:StageProof|null)=>void;disabled:boolean;onDenied:()=>void}){
 const [page,setPage]=useState(1),[serial,setSerial]=useState(0);
 const option=countrySeriesOption(country);
 const path=base+'/stages/catalog?'+new URLSearchParams({seriesCode:option.code,seasonId:season.id,page:String(page)}).toString();
 const read=useCatalog(path,serial,value=>parseScopedStageCatalog(value,option,season,page),onDenied);
 const available=(read.data?.items??[]).filter(row=>scopedStageProof(country,season,row)!==null);
 function reset(next:number){onChange(null);setPage(next);setSerial(n=>n+1)}
 return <div className="regional-staff-catalog">
  <div className="regional-staff-row"><label>Этап<select aria-label="Этап" value={proof?.stageId??''} disabled={disabled||read.loading||!read.data||!available.length} onChange={event=>{const stage=available.find(row=>row.id===event.target.value);onChange(stage?scopedStageProof(country,season,stage):null)}}><option value="">Выберите точный этап</option>{available.map(stage=><option key={stage.id} value={stage.id}>{stage.stageNumber}. {stage.name||'Этап без названия'}{stage.city?' · '+stage.city:''}</option>)}</select></label><button aria-label="Обновить этапы" type="button" className="secondary-button compact" disabled={disabled||read.loading} onClick={()=>reset(page)}><RefreshCw size={15}/><span>Обновить</span></button></div>
  {read.loading?<p role="status">Загрузка этапов…</p>:read.error?<p role="alert" className="regional-staff-error">{read.error}</p>:read.data&&!available.length?<p>На этой странице нет доступных этапов.</p>:null}
  {read.data&&<><Pager page={page} pages={read.data.pages} disabled={disabled} onPage={reset}/>{page>Math.max(1,read.data.pages)&&<button type="button" className="secondary-button compact" disabled={disabled} onClick={()=>reset(1)}>Вернуться на первую страницу этапов</button>}</>}
 </div>;
}
function StageChooser({country,proof,onChange,disabled,onDenied}:{country:RegionalStaffCountry;proof:StageProof|null;onChange:(proof:StageProof|null)=>void;disabled:boolean;onDenied:()=>void}){
 const [page,setPage]=useState(1),[serial,setSerial]=useState(0),[selected,setSelected]=useState('');
 const option=countrySeriesOption(country);
 const path=base+'/seasons/catalog?'+new URLSearchParams({seriesCode:option.code,page:String(page)}).toString();
 const read=useCatalog(path,serial,value=>parseScopedSeasonCatalog(value,option,page),onDenied);
 const season=read.data?.items.find(row=>row.id===selected);
 function reset(next:number){onChange(null);setSelected('');setPage(next);setSerial(n=>n+1)}
 return <div className="regional-staff-stage-chooser">
  <div className="regional-staff-row"><label>Сезон<select aria-label="Сезон" value={season?.id??''} disabled={disabled||read.loading||!read.data?.items.length} onChange={event=>{onChange(null);setSelected(event.target.value)}}><option value="">Выберите сезон</option>{read.data?.items.map(row=><option key={row.id} value={row.id}>{row.year} · {row.name}</option>)}</select></label><button aria-label="Обновить сезоны" className="secondary-button compact" type="button" disabled={disabled||read.loading} onClick={()=>reset(page)}><RefreshCw size={15}/><span>Обновить</span></button></div>
  {read.loading?<p role="status">Загрузка сезонов…</p>:read.error?<p role="alert" className="regional-staff-error">{read.error}</p>:read.data&&!read.data.items.length?<p>В этой серии пока нет сезонов на выбранной странице.</p>:null}
  {read.data&&<><Pager page={page} pages={read.data.pages} disabled={disabled} onPage={reset}/>{page>Math.max(1,read.data.pages)&&<button type="button" className="secondary-button compact" disabled={disabled} onClick={()=>reset(1)}>Вернуться на первую страницу сезонов</button>}</>}
  {season&&<StageChoices key={country.seriesCode+':'+season.id+':'+serial} country={country} season={season} proof={proof} onChange={onChange} disabled={disabled} onDenied={onDenied}/>}
 </div>;
}

export default function RegionalStaffDraftPanel({userId,actorId,targetMode,onBusyChange}:{userId:string;actorId?:string;targetMode?:string;onBusyChange?:(busy:boolean)=>void}){
 const path=base+'/regional-staff/users/'+encodeURIComponent(userId);
 const [data,setData]=useState<RegionalStaffProjection|null>(null),[form,setForm]=useState<RegionalStaffSelection>(()=>initialRegionalSelection(null));
 const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[holdBusy,setHoldBusy]=useState(false),[authorityBusy,setAuthorityBusy]=useState(false),[inspectionBusy,setInspectionBusy]=useState(false),[proposalBusy,setProposalBusy]=useState(false),[nationalAdminBusy,setNationalAdminBusy]=useState(false),[measurementBusy,setMeasurementBusy]=useState(false),[measurementRefresh,setMeasurementRefresh]=useState(0),[authorityState,setAuthorityState]=useState<AuthorityState>('unknown'),[authorityRefresh,setAuthorityRefresh]=useState(0),[holdEpoch,setHoldEpoch]=useState(0),[needsRead,setNeedsRead]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[confirmWithdraw,setConfirmWithdraw]=useState(false),[chooserVersion,setChooserVersion]=useState(0);
 const mounted=useRef(false),requestRef=useRef(0),lock=useRef(false),accessDenied=useRef(false),busyLanes=useRef(new Set<RegionalStaffBusyLane>());
 function reportBusy(lane:RegionalStaffBusyLane,value:boolean){onBusyChange?.(updateRegionalStaffBusyLane(busyLanes.current,lane,value))}
 const authorityEligible=typeof actorId==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(actorId)&&actorId!==userId&&!isVenueLan();
 const lastKnownAuthority=useRef<AuthorityState>('unknown');
 function authorityChanged(state:AuthorityState){
  setAuthorityState(state);
  if((state==='active'||state==='revoked')&&lastKnownAuthority.current!==state){setHoldEpoch(n=>n+1);setMeasurementRefresh(n=>n+1)}
  if(state!=='unknown')lastKnownAuthority.current=state;
 }
 // Real activation history must be resolved before editing or cancelling the
 // lower preparation. A SCOPED account never silently regains old controls.
 const secondaryAuthorityEligible=authorityEligible&&(targetMode==='SCOPED'||lastKnownAuthority.current==='active'||lastKnownAuthority.current==='revoked');
 const lowerBlocked=targetMode==='SCOPED'||(authorityEligible&&!['none','absent'].includes(authorityState));

 useEffect(()=>{mounted.current=true;void load();return()=>{mounted.current=false;requestRef.current++;busyLanes.current.clear();onBusyChange?.(false)}},[path]);
 function denyAccess(){
  if(!mounted.current)return;
  // Invalidate any concurrently resolving private read or write and prevent
  // a disabled child catalogue from leaving the current draft visible.
  accessDenied.current=true;requestRef.current++;setLoading(false);setData(null);setForm(initialRegionalSelection(null));setNeedsRead(true);setConfirmWithdraw(false);setNotice('');setError('Недостаточно прав для региональных назначений.');
 }
 function apply(next:RegionalStaffProjection){
  accessDenied.current=false;if(authorityEligible)authorityChanged('unknown');setData(next);setForm(initialRegionalSelection(next.assignment));setChooserVersion(n=>n+1);setNeedsRead(false);setConfirmWithdraw(false);
 }
 async function load(){
  const request=++requestRef.current;setLoading(true);setError('');setNotice('');setConfirmWithdraw(false);
  try{
   const next=parseRegionalStaffProjection(await apiGet<unknown>(path),userId);
   if(!next)throw Error('Не удалось подтвердить карточку регионального назначения.');
   if(mounted.current&&request===requestRef.current)apply(next);
  }catch(error){if(mounted.current&&request===requestRef.current){if(status(error)===401||status(error)===403){denyAccess()}else{setError(message(error));setData(null);setForm(initialRegionalSelection(null));setNeedsRead(true)}}}
  finally{if(mounted.current&&request===requestRef.current)setLoading(false)}
 }
 const country=data?.countries.find(row=>row.countryCode===form.countryCode),template=data?.roles.find(row=>row.role===form.role);
 const body=data?regionalStaffWriteBody(data,form):null;
 const locked=loading||busy||holdBusy||authorityBusy||inspectionBusy||proposalBusy||measurementBusy||nationalAdminBusy||lowerBlocked||needsRead||confirmWithdraw;
 const editDisabled=locked||!data?.editable;
 const stored=data?.assignment;
 const savedCountry=stored&&data?.countries.find(row=>row.countryCode===stored.countryCode&&row.seriesCode===stored.seriesCode);
 const savedRole=stored&&data?.roles.find(row=>row.role===stored.role);
 function begin(){if(lock.current||busyLanes.current.size>0||loading||holdBusy||authorityBusy||inspectionBusy||proposalBusy||measurementBusy||nationalAdminBusy||lowerBlocked||needsRead||accessDenied.current)return false;lock.current=true;setBusy(true);reportBusy('draft',true);setError('');setNotice('');setConfirmWithdraw(false);return true;}
 function end(){lock.current=false;if(mounted.current){setBusy(false);reportBusy('draft',false);}}
 function afterError(error:unknown){
  if(!mounted.current)return;
  // Any failed or malformed write could represent a committed operation.
  // Never replay it automatically; force a fresh authoritative read.
  if(status(error)===401||status(error)===403){denyAccess();return;}
  if(accessDenied.current)return;
  setNeedsRead(true);setError(status(error)===409?'Назначение изменилось или заблокировано. Сверьте данные с сервером перед повторной записью.':'Сохранение не подтверждено. Изменения могли сохраниться. Сверьте данные с сервером.');
 }
 async function save(event:FormEvent){
  event.preventDefault();if(!body||!country||locked||!begin())return;
  try{
   const next=parseRegionalStaffProjection(await apiPutOnce<unknown>(path,body),userId);
   if(!next||!confirmsRegionalWrite(next,body,country.seriesCode))throw Error('Сохранённое назначение не подтверждено.');
   if(mounted.current&&!accessDenied.current){apply(next);setNotice('Черновик сохранён. Действующие права не изменены.');}
  }catch(error){afterError(error)}finally{end()}
 }
 async function withdraw(){
  if(!stored||!confirmWithdraw||busy||!begin())return;
  try{
   const next=parseRegionalStaffProjection(await apiPostOnce<unknown>(path+'/withdraw',{expectedRevision:stored.revision}),userId);
   if(!next||next.assignment!==null)throw Error('Отзыв черновика не подтверждён.');
   if(mounted.current&&!accessDenied.current){apply(next);setNotice('Черновик отозван. Действующие права не изменены.');}
  }catch(error){afterError(error)}finally{end()}
 }
 return <section className="regional-staff-panel" aria-label="Региональное назначение" aria-busy={loading||busy||holdBusy||authorityBusy||inspectionBusy||proposalBusy||measurementBusy||nationalAdminBusy}>
  <header className="regional-staff-heading"><div><span className="eyebrow"><Globe2 size={15} aria-hidden="true"/> СТРАНЫ · ПОЛНОМОЧИЯ</span><h3>Региональное назначение</h3></div><span className="regional-staff-draft-badge">{authorityState==='active'?'Календарь · только чтение':authorityState==='revoked'?'Календарь · доступ отозван':lowerBlocked?'Сверка полномочий':'Черновик · не активирован'}</span></header>
  <div className="regional-staff-note"><ShieldCheck size={18} aria-hidden="true"/><p>Планирование доступа представителя страны или судьи. Сохранение черновика <strong>не выдаёт права</strong>, не меняет системную роль и не открывает доступ к другим странам. Активация производится отдельно.</p></div>
  {loading?<p role="status">Загрузка регионального назначения…</p>:busy?<p role="status">Сохраняем черновик. Дождитесь подтверждения сервера.</p>:null}
  {error&&<div role="alert" className="regional-staff-error">{error}</div>}
  {notice&&<p role="status" className="regional-staff-success">{notice}</p>}
  {!loading&&(needsRead||!data)&&<button type="button" className="secondary-button" disabled={busy||holdBusy||authorityBusy||inspectionBusy||proposalBusy||measurementBusy||nationalAdminBusy} onClick={()=>void load()}><RefreshCw size={15}/>Сверить с сервером</button>}
  {!loading&&data&&<>
   <div className="regional-staff-current"><span className="regional-staff-caption">Сохранённый черновик</span>{stored?<><strong>{savedRole?.label??stored.role} · {savedCountry?.countryName??stored.countryCode}</strong><span>Серия: {stored.seriesCode}</span><span>{stored.stageId?<><CalendarDays size={14} aria-hidden="true"/> Только этап · ID: <code>{stored.stageId}</code></>:<>Вся национальная серия</>}</span></>:<span>Назначение пока не создано.</span>}</div>
   {authorityEligible&&<RegionalStaffHoldPanel key={userId+':'+chooserVersion+':'+holdEpoch} userId={userId} assignment={stored??null} countries={data.countries} roles={data.roles} disabled={loading||busy||authorityBusy||inspectionBusy||proposalBusy||measurementBusy||nationalAdminBusy||needsRead||confirmWithdraw||lowerBlocked} authorityLocked={lowerBlocked} onBusyChange={value=>{setHoldBusy(value);reportBusy('hold',value)}} onDraftRefresh={()=>void load()} onDenied={denyAccess} onDurableChange={()=>{authorityChanged('unknown');setAuthorityRefresh(n=>n+1)}}/>}
   {lowerBlocked&&<p className="regional-staff-muted">{authorityState==='active'?'Назначение используется для действующего полномочия календаря. Для его прекращения используйте отдельный отзыв.':authorityState==='revoked'||targetMode==='SCOPED'?'Учётная запись в ограниченном режиме SCOPED; прежние действия по назначению недоступны.':'Сначала сервер должен подтвердить состояние действующего полномочия.'}</p>}
   {!data.editable&&<p className="regional-staff-muted">Новый черновик для этой учётной записи недоступен. Действующие права не изменяются.</p>}
   {data.editable&&<form onSubmit={save} className="regional-staff-form">
    <fieldset disabled={editDisabled}>
     <legend className="sr-only">Настройка регионального черновика</legend>
     <div className="regional-staff-fields"><label>Региональная роль<select aria-label="Региональная роль" value={form.role} onChange={event=>{const value=event.target.value;setForm(old=>changeRegionalRole(old,value==='PARTNER'||value==='JUDGE'?value:''));setNotice('')}}><option value="">Выберите роль</option>{data.roles.map(row=><option key={row.role} value={row.role}>{row.label}</option>)}</select></label>
     <label>Страна<select aria-label="Страна назначения" value={form.countryCode} onChange={event=>{setForm(old=>changeRegionalCountry(old,event.target.value));setNotice('')}}><option value="">Выберите страну</option>{data.countries.map(row=><option key={row.countryCode} value={row.countryCode}>{row.countryName} · {row.countryCode}{row.enabled?'':' (отключена)'}</option>)}</select></label></div>
     {country&&<p className="regional-staff-muted">Национальная серия: <strong>{country.seriesName} · {country.seriesCode}</strong>. {!country.enabled?'Страна отключена; доступ остаётся только запланированным.':''}</p>}
     {template&&<div className="regional-staff-permissions"><h4>Планируемые права · {template.label}</h4><ul>{template.permissions.map(permission=><li key={permission}>{permission}</li>)}</ul><p>Без выдачи глобальных прав администратора.</p></div>}
     {form.role==='JUDGE'&&country&&<div className="regional-staff-scope"><label>Охват судейства<select aria-label="Охват судейства" value={form.scope} onChange={event=>{const value=event.target.value;setForm(old=>({...old,scope:value==='country'||value==='stage'?value:'',stage:null}));setNotice('')}}><option value="">Выберите охват</option><option value="country">Вся национальная серия</option><option value="stage">Только конкретный этап</option></select></label>
      {form.scope==='stage'&&<><p className="regional-staff-muted">Выбор ограничивает назначение одним этапом этой национальной серии. {stored?.stageId&&!form.stage?'Чтобы изменить сохранённое ограничение, выберите этап заново из актуального списка.':''}</p><StageChooser key={country.countryCode+':'+country.seriesCode+':'+chooserVersion} country={country} proof={form.stage} onChange={stage=>setForm(old=>({...old,stage}))} disabled={editDisabled} onDenied={denyAccess}/></>}
      {form.scope==='country'&&<p className="regional-staff-muted">Запланированный охват распространяется на все этапы выбранной национальной серии.</p>}
     </div>}
    </fieldset>
    <div className="regional-staff-actions"><button type="submit" className="primary-button" disabled={editDisabled||!body}><Save size={16}/>{busy?'Сохранение…':'Сохранить черновик'}</button><button type="button" className="secondary-button" disabled={busy||holdBusy||authorityBusy||inspectionBusy||proposalBusy||measurementBusy||nationalAdminBusy||lowerBlocked||loading||needsRead||confirmWithdraw} onClick={()=>{setForm(initialRegionalSelection(stored??null));setChooserVersion(n=>n+1);setNotice('')}}>Сбросить изменения</button></div>
   </form>}
   {stored&&<div className="regional-staff-withdraw">{confirmWithdraw?<div role="alert"><p><strong>Отозвать черновик назначения?</strong> Планируемая роль и привязка будут сняты. Действующие права пользователя останутся прежними.</p><div className="regional-staff-actions"><button className="danger-button" type="button" disabled={busy||holdBusy||authorityBusy||inspectionBusy||proposalBusy||measurementBusy||nationalAdminBusy||lowerBlocked||loading||needsRead} onClick={()=>void withdraw()}>Подтвердить отзыв</button><button className="secondary-button" type="button" disabled={busy} onClick={()=>setConfirmWithdraw(false)}>Отмена</button></div></div>:<button className="secondary-button" type="button" disabled={locked} onClick={()=>setConfirmWithdraw(true)}><Trash2 size={15}/>Отозвать черновик</button>}</div>}
  </>}
  {authorityEligible&&!accessDenied.current&&<RegionalStaffCalendarAuthorityPanel key={userId+':authority'} userId={userId} assignment={stored??null} targetScoped={targetMode==='SCOPED'} activateUiEnabled={regionalCalendarUiAvailable()} canActivate={!!data?.editable&&!loading&&!needsRead} disabled={busy||holdBusy||inspectionBusy||proposalBusy||measurementBusy||nationalAdminBusy||confirmWithdraw} refreshSerial={chooserVersion+authorityRefresh} onStateChange={authorityChanged} onBusyChange={value=>{setAuthorityBusy(value);reportBusy('calendar',value)}} onDenied={denyAccess}/>}
  {secondaryAuthorityEligible&&!accessDenied.current&&<RegionalJudgeInspectionAuthorityPanel key={userId+':inspection'} userId={userId} assignment={stored??null} grantEnabled={judgeInspectionGrantUiAvailable()} calendarActive={authorityState==='active'&&!loading&&!needsRead} disabled={loading||busy||holdBusy||authorityBusy||proposalBusy||measurementBusy||nationalAdminBusy||confirmWithdraw} refreshSerial={chooserVersion+authorityRefresh} onBusyChange={value=>{if(!value&&busyLanes.current.has('inspection'))setMeasurementRefresh(n=>n+1);setInspectionBusy(value);reportBusy('inspection',value)}} onDenied={denyAccess}/>}
  {secondaryAuthorityEligible&&!accessDenied.current&&<RegionalJudgeMeasurementAuthorityPanel key={userId+':measurement'} userId={userId} assignment={stored??null} grantEnabled={measurementGrantUiAvailable()} calendarActive={authorityState==='active'&&!loading&&!needsRead} disabled={loading||busy||holdBusy||authorityBusy||inspectionBusy||proposalBusy||nationalAdminBusy||confirmWithdraw} refreshSerial={chooserVersion+authorityRefresh+measurementRefresh} onBusyChange={value=>{setMeasurementBusy(value);reportBusy('measurement',value)}} onDenied={denyAccess}/>}
  {secondaryAuthorityEligible&&!accessDenied.current&&<PartnerEventDraftAuthorityPanel historicalOnly key={userId+':event-draft-authority'} userId={userId} assignment={stored??null} calendarState={authorityState} disabled={loading||busy||holdBusy||authorityBusy||inspectionBusy||measurementBusy||nationalAdminBusy||confirmWithdraw} refreshSerial={chooserVersion+authorityRefresh} onBusyChange={value=>{setProposalBusy(value);reportBusy('partner',value)}} onDenied={denyAccess}/>}
  {secondaryAuthorityEligible&&!accessDenied.current&&<PartnerNationalStageAuthorityPanel key={userId+':national-stage-admin-authority'} userId={userId} assignment={stored??null} calendarState={authorityState} disabled={loading||busy||holdBusy||authorityBusy||inspectionBusy||proposalBusy||measurementBusy||confirmWithdraw} refreshSerial={chooserVersion+authorityRefresh} onBusyChange={value=>{setNationalAdminBusy(value);reportBusy('national-stage-admin',value)}} onDenied={denyAccess}/>}
 </section>;
}
