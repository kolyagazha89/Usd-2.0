import RegionalStageDraftEditPanel from './RegionalStageDraftEditPanel';
import {canOpenStageDraftEdit,type StageEditScope} from './regional-stage-draft-edit';
import RegionalDraftCreationPanel from './RegionalDraftCreationPanel';
import StageHostCountryEditor from './StageHostCountryEditor';
import {useEffect,useRef,useState,type FormEvent,type ComponentType} from 'react';
import {Globe2,Plus,RefreshCw,History,Save,CalendarDays,Info,ChevronDown,ChevronUp,MapPin} from 'lucide-react';
import {apiGet,apiPost,apiPatch,apiPut} from '../api';
import {formatMinor,minorToInput,parseMinor,quoteTotal,tariffWriteBody,validExponent,type TariffTarget,type TariffInput} from './country-tariff-model';
import {seasonSeriesOptions,seasonYearInput,parseSeasonYearReadiness,parseScopedSeasonCatalog,parseScopedStageCatalog,parseInternationalHostPreflight,type SeasonSeriesOption,type ScopedSeason,type InternationalStageKind,type InternationalBlocker,type InternationalFinalSlot} from './season-year-readiness';
import {stageScheduleAdminView} from './stage-schedule-admin-view';
import './country-tariff-admin.css';

type CountryRow={countryCode:string;countryName:string;currencyCode:string;locales:string[];countryEnabled:boolean;seriesCode:string|null;seriesName:string|null;seriesEnabled:boolean|null;editable:boolean;editVersion?:string|null};
type Catalog={version:number;capability:string;countries:CountryRow[];internationalSeries:{code:string;name:string;isEnabled:boolean}[]};
type Tariff={id:string;revision:number;currencyCode:string;currencyExponent:number;enabled:boolean;baseMinor:string;additionalClassMinor:string;createdAt:string};
type PriceCountry={code:string;name:string;isEnabled:boolean;currencyCode:string;currencyExponent:number|null;expectedCurrencyExponent:number|null;current:Tariff|null};
type PriceStage={id:string;name:string;stageNumber:number;status:string;isDeleted:boolean;date?:unknown;schedule?:unknown;season:{id:string;name:string;year:number;seriesCode:string|null};hostCountryCode:string|null;country:PriceCountry|null;override:Tariff|null;inheritedCountryTariff:Tariff|null;effective:Tariff|null};
type FeeHistory={items:Tariff[];nextBeforeRevision:number|null};
type CountryDetail={country:PriceCountry;current:Tariff|null;history:FeeHistory};
type StageDetail={stage:PriceStage;history:FeeHistory};
type StageList={items:PriceStage[];pagination:{page:number;limit:number;total:number;pages:number}};
type Receipt={operationId:string;mode:'SET'|'INHERIT';originalVersionId:string|null;resultVersionId:string|null;version:Tariff|null;createdAt:string};
const catalogPath='/competition-contexts/admin/catalog';
const draftPath='/competition-contexts/admin/drafts';
const feesPath='/entry-fees/admin';
const pathId=encodeURIComponent;
const errorText=(error:unknown)=>error instanceof Error?error.message:'Не удалось выполнить запрос';
const statusOf=(error:unknown)=>(error as {status?:number}|null)?.status;
function useRead<T>(url:string|null,refresh:number){
 const [result,setResult]=useState<{url:string|null;refresh:number;data:T|null;error:string}>({url:null,refresh:-1,data:null,error:''});
 useEffect(()=>{if(!url)return;let live=true;void apiGet<T>(url).then(data=>{if(live)setResult({url,refresh,data,error:''})}).catch(error=>{if(live)setResult({url,refresh,data:null,error:errorText(error)})});return()=>{live=false};},[url,refresh]);
 return result.url===url&&result.refresh===refresh?{data:result.data,error:result.error,loading:false}:{data:null,error:'',loading:Boolean(url)};
}
function ReadState({loading,error,retry}:{loading:boolean;error:string;retry:()=>void}){
 if(loading)return <div className="usd-fee-empty" role="status">Загрузка данных…</div>;
 if(error)return <div className="error-panel" role="alert"><div><strong>Не удалось загрузить данные</strong><p>{error}</p><button className="secondary-button compact" onClick={retry}>Повторить</button></div></div>;
 return null;
}
function TariffBadge({tariff}:{tariff:Tariff|null|undefined}){return <span className={'badge '+(tariff?.enabled?'good':'')}>{!tariff?'Не задан':tariff.enabled?'Ред. '+tariff.revision:'Выключен · ред. '+tariff.revision}</span>}
function TariffSummary({tariff}:{tariff:Tariff|null|undefined}){return <div className="usd-fee-summary"><TariffBadge tariff={tariff}/>{tariff&&<span>{formatMinor(tariff.baseMinor,tariff.currencyExponent,tariff.currencyCode)} + {formatMinor(tariff.additionalClassMinor,tariff.currencyExponent,tariff.currencyCode)} за доп. класс</span>}</div>}
const isEditVersion=(value:unknown):value is string=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const emptyDraft={countryCode:'',countryName:'',currencyCode:'',seriesCode:'',seriesName:'',locales:''};
function CatalogForm({row,onSaved,onLockChange}:{row:CountryRow|null;onSaved:()=>void;onLockChange:(locked:boolean)=>void}){
 const [form,setForm]=useState(()=>row?{countryCode:row.countryCode,countryName:row.countryName,currencyCode:row.currencyCode,seriesCode:row.seriesCode??'',seriesName:row.seriesName??'',locales:row.locales.join(', ')}:emptyDraft);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[needsRefresh,setNeedsRefresh]=useState(false);
 const lock=useRef(false);
 const editable=!row||row.editable===true&&row.countryEnabled===false&&row.seriesEnabled===false&&isEditVersion(row.editVersion);
 const values={...form,countryCode:form.countryCode.trim().toUpperCase(),currencyCode:form.currencyCode.trim().toUpperCase(),seriesCode:form.seriesCode.trim().toUpperCase(),countryName:form.countryName.trim(),seriesName:form.seriesName.trim(),locales:form.locales.split(',').map(x=>x.trim()).filter(Boolean)};
 const valid=values.countryName.length>0&&values.seriesName.length>0&&values.locales.length>0&&values.locales.length<=8&&/^[A-Z]{2}$/.test(values.countryCode)&&/^[A-Z]{3}$/.test(values.currencyCode)&&/^[A-Z][A-Z0-9_-]{1,31}$/.test(values.seriesCode);
 async function submit(event:FormEvent){event.preventDefault();if(!valid||!editable||needsRefresh||lock.current)return;lock.current=true;onLockChange(true);setBusy(true);setError('');setNotice('');
  let unlock=true;
  try{
   const result=row?await apiPatch<CountryRow>(draftPath+'/'+pathId(row.countryCode),{expectedEditVersion:row.editVersion,countryName:values.countryName,seriesName:values.seriesName,locales:values.locales}):await apiPost<CountryRow>(draftPath,values);
   const canonicalLocales=values.locales.map(value=>Intl.getCanonicalLocales(value)[0]);
   if(!result||result.countryCode!==values.countryCode||result.currencyCode!==values.currencyCode||result.seriesCode!==values.seriesCode||result.countryName!==values.countryName.normalize('NFC')||result.seriesName!==values.seriesName.normalize('NFC')||JSON.stringify(result.locales)!==JSON.stringify(canonicalLocales)||result.countryEnabled!==false||result.seriesEnabled!==false||result.editable!==true||!isEditVersion(result.editVersion))throw Error('Ответ не подтверждает сохранённый черновик.');
   setNotice('Черновик сохранён. Публикация не изменена.');if(!row)setForm(emptyDraft);onSaved();
  }
  catch(e){const status=statusOf(e);if(status===409){unlock=false;setNeedsRefresh(true);setError('Конфликт данных. Обновите справочник, прежде чем повторять сохранение.');}
   else if(status===400){setError(errorText(e));}
   else{unlock=false;setNeedsRefresh(true);setError('Сохранение не подтверждено. Изменения могли сохраниться. Обновите справочник перед повторной записью.');}}
  finally{lock.current=false;setBusy(false);if(unlock)onLockChange(false);}
 }
 const field=(key:keyof typeof emptyDraft,label:string,placeholder='',limit=120,immutable=false)=><label>{label}<input required maxLength={limit} value={form[key]} placeholder={placeholder} readOnly={!!row&&immutable} onChange={e=>setForm(f=>({...f,[key]:e.target.value}))}/></label>;
 return <section className="panel usd-fee-card"><h2>{row?'Карточка страны':'Новый черновик страны'}</h2><p className="usd-fee-muted">{editable?'Коды страны, серии и валюты после создания неизменяемы.':'Редактирование недоступно: нужна актуальная версия отключённой страны и серии.'}</p>
  <form onSubmit={submit}><fieldset disabled={busy||!editable||needsRefresh} className="usd-fee-fields"><legend className="sr-only">Данные страны и серии</legend>
   {field('countryCode','Код страны (ISO 3166-1)','BY',2,true)}
   {field('countryName','Название страны','Беларусь')}
   {field('currencyCode','Валюта (ISO 4217)','BYN',3,true)}
   {field('seriesCode','Код национальной серии','USD_BY',32,true)}
   {field('seriesName','Название национальной серии','USD Беларусь',160)}
   {field('locales','Языковые теги через запятую','be-BY, ru-BY',300)}
  </fieldset>{error&&<><p className="usd-fee-error" role="alert">{error}</p><button type="button" className="secondary-button" onClick={onSaved}>Обновить справочник</button></>}{notice&&<p role="status">{notice}</p>}
   {editable&&<button type="submit" className="primary-button" disabled={!valid||busy||needsRefresh}><Save size={16}/>{busy?'Сохранение…':row?'Сохранить черновик':'Создать отключённый черновик'}</button>}</form>
 </section>;
}
function InternationalHostCheck({option,season,countries}:{option:SeasonSeriesOption;season:ScopedSeason;countries:CountryRow[]}){
 const choices=countries.filter(row=>/^[A-Z]{2}$/.test(row.countryCode)&&typeof row.countryName==='string'&&row.countryName.trim()&&countries.filter(other=>other.countryCode===row.countryCode).length===1);
 const [host,setHost]=useState(''),[kind,setKind]=useState<InternationalStageKind>('REGULAR'),[requested,setRequested]=useState<{host:string;kind:InternationalStageKind}|null>(null),[refresh,setRefresh]=useState(0);
 const exact=requested&&requested.host===host&&requested.kind===kind&&choices.some(row=>row.countryCode===host)?requested:null;
 const endpoint=exact?'/competition-contexts/admin/seasons/'+pathId(season.id)+'/international-host-preflight?'+new URLSearchParams({seriesCode:option.code,year:String(season.year),hostCountryCode:exact.host,stageKind:exact.kind}).toString():null;
 const read=useRead<unknown>(endpoint,refresh),data=exact&&read.data?parseInternationalHostPreflight(read.data,option,season,exact.host,exact.kind):null;
 const blockers:Record<InternationalBlocker,string>={INTERNATIONAL_DRAFT_NOT_INACTIVE:'Серия или сезон не находится в отключённом черновике.',HOST_COUNTRY_DISABLED:'Страна проведения отключена.',HOST_COUNTRY_REGISTRY_INVALID:'Связь страны с национальной серией не подтверждена.',FINAL_SLOT_NOT_READY:'Финал уже существует или требуется сверка.',INTERNATIONAL_HOST_APPROVAL_REQUIRED:'Разрешение на проведение международного этапа не подтверждено.'};
 const slots:Record<InternationalFinalSlot,string>={FREE:'Финалов пока нет',DRAFT_FINAL_PRESENT:'Уже есть черновик финала',ACTIVE_FINAL_PRESENT:'Финал уже назначен',REQUIRES_RECONCILIATION:'Историю финала необходимо сверить'};
 function submit(e:FormEvent){e.preventDefault();if(!choices.some(row=>row.countryCode===host))return;setRequested({host,kind});setRefresh(n=>n+1)}
 return <div className="usd-fee-int-host" role="region" aria-label="Проверка международного проведения"><h3>Международный этап или финал</h3><p className="usd-fee-muted">Страна проведения и страны, допущенные к международному зачёту, проверяются отдельно.</p><form onSubmit={submit}><fieldset className="usd-fee-fields"><legend className="sr-only">Место и тип международного этапа</legend><label>Страна проведения<select value={host} onChange={event=>{setHost(event.target.value);setRequested(null)}}><option value="">Выберите страну</option>{choices.map(row=><option key={row.countryCode} value={row.countryCode}>{row.countryName} · {row.countryCode}{row.countryEnabled?'':' (отключена)'}</option>)}</select></label><label>Тип международного этапа<select value={kind} onChange={event=>{setKind(event.target.value==='FINAL'?'FINAL':'REGULAR');setRequested(null)}}><option value="REGULAR">Этап</option><option value="FINAL">Финал</option></select></label></fieldset><button type="submit" className="secondary-button compact" disabled={!choices.some(row=>row.countryCode===host)||read.loading}><RefreshCw size={14}/>Проверить проведение</button></form>
 {read.loading?<p role="status" className="usd-fee-muted">Проверяем международный сезон…</p>:read.error||exact&&!data?<p role="alert" className="usd-fee-error">Не удалось подтвердить выбранный международный контекст.</p>:data?<div className="usd-fee-int-result" role="status"><div><strong>{data.hostName} · {kind==='FINAL'?'Финал':'Этап'}</strong><span className="badge">Создание закрыто</span></div><p>{data.hostParticipates?'Страна включена в список участников. Это не разрешение на проведение.':'Страна не включена в список участников. Это отдельная настройка.'}</p><p><strong>Страны в списке участия:</strong> {data.countries.length?data.countries.map(row=>`${choices.find(x=>x.countryCode===row.code)?.countryName??row.code}${row.isEnabled?'':' (отключена)'}`).join(', '):'Не настроены'}</p>{data.finalSlot&&<p><strong>{slots[data.finalSlot.status]}</strong> · активных {data.finalSlot.activeFinalCount}, черновиков {data.finalSlot.draftFinalCount}</p>}<ul>{data.blockers.map(reason=><li key={reason}>{blockers[reason]}</li>)}</ul></div>:null}</div>;
}
function ScopedStageCatalog({option,season}:{option:SeasonSeriesOption;season:ScopedSeason}){
 const [page,setPage]=useState(1),[refresh,setRefresh]=useState(0),[editor,setEditor]=useState<StageEditScope|null>(null),[editBusy,setEditBusy]=useState(false);
 const endpoint='/competition-contexts/admin/stages/catalog?'+new URLSearchParams({seriesCode:option.code,seasonId:season.id,page:String(page)}).toString();
 const read=useRead<unknown>(endpoint,refresh),data=read.data?parseScopedStageCatalog(read.data,option,season,page):null;
 useEffect(()=>{if(data&&page>Math.max(1,data.pages)){setPage(Math.max(1,data.pages));setEditor(null);setRefresh(n=>n+1)}},[data?.pages,page]);
 useEffect(()=>{if(data&&editor&&!data.items.some(row=>row.id===editor.stageId&&canOpenStageDraftEdit(option,season,row)))setEditor(null)},[data,editor,option,season]);
 const statuses={DRAFT:'Черновик',PUBLISHED:'Опубликован',COMPLETED:'Завершён',CANCELLED:'Отменён'};
 const kinds={OPENING:'Открытие',REGULAR:'Этап',FINAL:'Финал',WINTER_CUP:'Зимний кубок'};
 return <div className="usd-fee-stage-catalog" role="region" aria-label={'Этапы сезона '+season.year}><div className="usd-fee-heading"><div><h3>Этапы сезона{data?` · ${data.total}`:''}</h3><p className="usd-fee-muted">{option.name} · {season.year}. Просмотр и проверка отключённых черновиков, без публикации.</p></div><button className="secondary-button compact" type="button" disabled={read.loading||editBusy} onClick={()=>setRefresh(n=>n+1)}><RefreshCw size={14}/>Обновить этапы</button></div>
 {read.loading?<p role="status" className="usd-fee-muted">Загрузка этапов…</p>:read.error||!data?<p role="alert" className="usd-fee-error">Не удалось подтвердить этапы выбранного сезона.</p>:data?.items.length?<div className="usd-fee-stage-rows">{data.items.map(row=>{const time=stageScheduleAdminView({...row,season:{seriesCode:row.seriesCode}},row.seriesCode!=='RU');return <article key={row.id}><div className="usd-fee-stage-top"><span className="usd-fee-stage-number">{String(row.stageNumber).padStart(2,'0')}</span><div><strong>{row.name.trim()||'Этап без названия'}</strong><small>{row.kind?kinds[row.kind]:'Тип не указан'}{row.isActiveFinal?' · Финал сезона':''}</small></div><span className={'badge '+(row.status==='PUBLISHED'?'good':'')}>{statuses[row.status]}</span></div><div className="usd-fee-stage-meta"><span><MapPin size={14} aria-hidden="true"/>{row.city?.trim()||'Город не указан'} · {row.hostCountryCode??'Страна не указана'}</span><span><CalendarDays size={14} aria-hidden="true"/>{time.date??'Дата не подтверждена'}{time.time?` · ${time.time}`:' · Время не подтверждено'}</span></div>{row.registrationOpen&&<span className="usd-fee-muted">В данных этапа регистрация отмечена открытой</span>}{canOpenStageDraftEdit(option,season,row)&&<div className="usd-fee-actions"><button className="secondary-button compact" type="button" disabled={editBusy} onClick={()=>setEditor({stageId:row.id,stageNumber:row.stageNumber,seriesCode:row.seriesCode,seasonId:row.seasonId,year:season.year,hostCountryCode:option.countryCode!})}>Проверить редактирование</button></div>}</article>})}</div>:data?<p className="usd-fee-muted">{data.total===0?'В этом сезоне пока нет этапов.':'Список изменился. Обновляем страницу.'}</p>:null}
 {data&&data.pages>1&&<div className="usd-fee-actions"><button className="secondary-button compact" type="button" disabled={page<=1||editBusy} onClick={()=>{setEditor(null);setPage(n=>n-1);setRefresh(n=>n+1)}}>Предыдущая</button><span>Страница {page} из {data.pages}</span><button className="secondary-button compact" type="button" disabled={page>=data.pages||editBusy} onClick={()=>{setEditor(null);setPage(n=>n+1);setRefresh(n=>n+1)}}>Следующая</button></div>}{editor&&<RegionalStageDraftEditPanel key={editor.stageId+':'+editor.seasonId+':'+editor.seriesCode+':'+editor.year+':'+editor.hostCountryCode+':'+editor.stageNumber} scope={editor} onBusyChange={setEditBusy} onRefresh={()=>setRefresh(n=>n+1)} onDenied={()=>{setEditor(null);setRefresh(n=>n+1)}} onClose={()=>setEditor(null)}/>} {option.code!=='RU'&&<RegionalDraftCreationPanel key={option.code+':'+option.kind+':'+option.countryCode+':'+season.id+':'+season.year} scope={{kind:'STAGE',seriesCode:option.code,seriesKind:option.kind,countryCode:option.countryCode,year:season.year,seasonId:season.id}} onRefresh={()=>setRefresh(n=>n+1)}/>}</div>;
}
function SeasonYearReadiness({catalog}:{catalog:Catalog}){
 const options=seasonSeriesOptions(catalog.countries,catalog.internationalSeries);
 const [selected,setSelected]=useState(''),[year,setYear]=useState(()=>String(new Date().getUTCFullYear()+1)),[request,setRequest]=useState<{option:SeasonSeriesOption;year:number}|null>(null),[refresh,setRefresh]=useState(0),[listPage,setListPage]=useState(1),[listRefresh,setListRefresh]=useState(0),[expanded,setExpanded]=useState<string|null>(null);
 const option=options.find(x=>x.code===selected),canonicalYear=seasonYearInput(year);
 const catalogRead=useRead<unknown>(option?'/competition-contexts/admin/seasons/catalog?'+new URLSearchParams({seriesCode:option.code,page:String(listPage)}).toString():null,listRefresh);
 const scoped=option&&catalogRead.data?parseScopedSeasonCatalog(catalogRead.data,option,listPage):null;
 useEffect(()=>{if(scoped&&listPage>Math.max(1,scoped.pages)){setListPage(Math.max(1,scoped.pages));setListRefresh(n=>n+1);setExpanded(null)}},[scoped?.pages,listPage]);
 const exact=request&&option&&request.option.code===option.code&&request.option.countryCode===option.countryCode&&request.option.kind===option.kind&&request.year===canonicalYear?request:null;
 const endpoint=exact?'/competition-contexts/admin/seasons/preflight?'+new URLSearchParams({seriesCode:exact.option.code,year:String(exact.year)}).toString():null;
 const read=useRead<unknown>(endpoint,refresh);const result=exact&&read.data?parseSeasonYearReadiness(read.data,exact.option,exact.year):null;
 function submit(event:FormEvent){event.preventDefault();if(!option||canonicalYear===null)return;setRequest({option,year:canonicalYear});setRefresh(x=>x+1);}
 return <section className="panel usd-fee-card" aria-label="Проверка сезона по серии"><div className="usd-fee-heading"><div><h2><CalendarDays size={18} aria-hidden="true"/> Проверка сезона</h2><p className="usd-fee-muted">Проверьте год отдельно для национальной или международной серии. Проверка не создаёт сезон.</p></div></div><form onSubmit={submit}><fieldset className="usd-fee-fields"><legend className="sr-only">Спортивная серия и год</legend><label>Спортивная серия<select value={selected} onChange={event=>{setSelected(event.target.value);setRequest(null);setListPage(1);setListRefresh(n=>n+1);setExpanded(null)}}><option value="">Выберите серию</option>{options.map(row=><option key={row.code} value={row.code}>{row.name} · {row.code}</option>)}</select></label><label>Год сезона<input value={year} inputMode="numeric" maxLength={4} pattern="[0-9]{4}" onChange={event=>{setYear(event.target.value);setRequest(null)}} aria-invalid={year!==''&&canonicalYear===null}/></label></fieldset><button type="submit" className="secondary-button" disabled={!option||canonicalYear===null||read.loading}><RefreshCw size={16}/>Проверить год</button></form>
 {option&&<div className="usd-fee-scope-seasons" aria-label="Сезоны выбранной серии"><div className="usd-fee-heading"><h3>Сезоны выбранной серии{scoped?` · ${scoped.total}`:''}</h3><button className="secondary-button compact" type="button" disabled={catalogRead.loading} onClick={()=>setListRefresh(n=>n+1)}><RefreshCw size={14}/>Обновить список</button></div>{catalogRead.loading?<p className="usd-fee-muted" role="status">Загрузка сезонов…</p>:catalogRead.error||catalogRead.data!==null&&!scoped?<p className="usd-fee-error" role="alert">Не удалось подтвердить сезоны выбранной серии.</p>:scoped?.items.length?<div className="usd-fee-season-list">{scoped.items.map(row=><div key={row.id}><div><strong>{row.year} · {row.name}</strong><small>{row.stageCount} {row.stageCount%100>=11&&row.stageCount%100<=14?'этапов':row.stageCount%10===1?'этап':row.stageCount%10>=2&&row.stageCount%10<=4?'этапа':'этапов'}</small></div><div className="usd-fee-season-controls"><span className={'badge '+(row.status==='ACTIVE'&&row.isActive?'good':'')}>{row.status==='DRAFT'?'Черновик':row.status==='ARCHIVED'?'Архив':row.isActive?'Активен':'Неактивен'}</span><button type="button" className="secondary-button compact" aria-expanded={expanded===row.id} aria-label={'Этапы сезона '+row.year} onClick={()=>setExpanded(id=>id===row.id?null:row.id)}>{expanded===row.id?<ChevronUp size={14}/>:<ChevronDown size={14}/>}Этапы</button></div></div>)}</div>:scoped?<p className="usd-fee-muted">{scoped.total===0?'В этой серии пока нет сезонов.':'Список изменился. Обновляем страницу.'}</p>:null}{scoped&&scoped.pages>1&&<div className="usd-fee-actions"><button className="secondary-button compact" type="button" disabled={listPage<=1} onClick={()=>{setListPage(n=>n-1);setListRefresh(n=>n+1);setExpanded(null)}}>Назад</button><span>Страница {listPage} из {scoped.pages}</span><button className="secondary-button compact" type="button" disabled={listPage>=scoped.pages} onClick={()=>{setListPage(n=>n+1);setListRefresh(n=>n+1);setExpanded(null)}}>Далее</button></div>}</div>}
 {option&&scoped?.items.find(row=>row.id===expanded)&&<><ScopedStageCatalog key={option.code+':'+expanded} option={option} season={scoped.items.find(row=>row.id===expanded)!}/>{option.kind==='INTERNATIONAL'&&<InternationalHostCheck key={option.code+':'+expanded+':host'} option={option} season={scoped.items.find(row=>row.id===expanded)!} countries={catalog.countries}/>}</>}
 {read.loading?<p className="usd-fee-muted" role="status">Проверяем фактические данные…</p>:read.error?<p className="usd-fee-error" role="alert">Не удалось подтвердить год сезона. Повторите проверку.</p>:read.data!==null&&!result?<p className="usd-fee-error" role="alert">Ответ сервера не соответствует выбранной серии и году. Повторите проверку.</p>:result?<div className="usd-fee-note" role="status"><Info size={18} aria-hidden="true"/><div><strong>{result.title}</strong><p>{result.description}</p></div></div>:null}
 {option&&option.code!=='RU'&&canonicalYear!==null&&<RegionalDraftCreationPanel key={option.code+':'+option.kind+':'+option.countryCode+':'+canonicalYear} scope={{kind:'SEASON',seriesCode:option.code,seriesKind:option.kind,countryCode:option.countryCode,year:canonicalYear,seasonId:null}} onRefresh={()=>{setRequest(null);setListRefresh(n=>n+1)}}/>}
 </section>;
}
function CatalogPane(){
 const [refresh,setRefresh]=useState(0),[code,setCode]=useState(''),[creating,setCreating]=useState(false),[navigationLocked,setNavigationLocked]=useState(false);
 const reload=()=>{setNavigationLocked(false);setRefresh(x=>x+1)};
 const read=useRead<Catalog>(catalogPath,refresh);const valid=read.data?.version===1&&read.data.capability==='DRAFT_ADMIN_ONLY'&&Array.isArray(read.data.countries)&&Array.isArray(read.data.internationalSeries);
 const rows=valid?read.data!.countries:[];
 const current=rows.find(row=>row.countryCode===code);
 return <><section className="panel usd-fee-card"><div className="usd-fee-heading"><div><h2>Страны и национальные серии</h2><p className="usd-fee-muted">Настройка черновиков. Создание не включает страну или серию на публичном сайте.</p></div><button type="button" className="secondary-button" disabled={!valid||navigationLocked} onClick={()=>{setCode('');setCreating(true)}}><Plus size={16}/>Добавить страну</button></div>
  <ReadState {...read} retry={()=>setRefresh(x=>x+1)}/>
  {read.data&&!valid&&<p className="usd-fee-error" role="alert">Справочник недоступен: сервер вернул неподдерживаемый формат.</p>}
  {valid&&(rows.length?<div className="usd-fee-list">{rows.map(row=><button type="button" className="usd-fee-select-row" key={row.countryCode} disabled={navigationLocked} aria-pressed={current?.countryCode===row.countryCode&&!creating} onClick={()=>{setCode(row.countryCode);setCreating(false)}}><span><strong>{row.countryName}</strong><small>{row.countryCode} · {row.currencyCode} · {row.seriesName??'Нет национальной серии'}</small></span><span className={'badge '+(row.countryEnabled||row.seriesEnabled?'good':'')}>{row.editable&&!row.countryEnabled&&row.seriesEnabled===false&&isEditVersion(row.editVersion)?'Черновик':'Только просмотр'}</span></button>)}</div>:<p className="usd-fee-empty">Страны ещё не созданы.</p>)}
  {valid&&read.data!.internationalSeries.length>0&&<div className="usd-fee-international"><h3>Международные серии</h3>{read.data!.internationalSeries.map(s=><p key={s.code}>{s.name} · {s.code} <span className="badge">{s.isEnabled?'Активна':'Отключена'}</span></p>)}</div>}
 </section>{valid&&(creating||current)&&<CatalogForm key={creating?'new':current!.countryCode+':'+(current!.editVersion??'read-only')} row={creating?null:current!} onSaved={reload} onLockChange={setNavigationLocked}/>} {valid&&<SeasonYearReadiness catalog={read.data!}/>}</>;
}
function validHistory(value:FeeHistory|undefined):value is FeeHistory{return !!value&&Array.isArray(value.items)&&(value.nextBeforeRevision===null||Number.isSafeInteger(value.nextBeforeRevision)&&value.nextBeforeRevision>0)}
function historyUrl(endpoint:string,before:number){return endpoint+'?beforeRevision='+encodeURIComponent(String(before))}
function HistoryPane({endpoint,history}:{endpoint:string;history:FeeHistory}){
 const [extra,setExtra]=useState<Tariff[]>([]),[next,setNext]=useState(history.nextBeforeRevision),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const lock=useRef(false);
 async function load(){if(next===null||lock.current)return;lock.current=true;setBusy(true);setError('');try{const result=await apiGet<{history:FeeHistory}>(historyUrl(endpoint,next));if(!validHistory(result.history))throw Error('Неверный формат истории');setExtra(old=>[...old,...result.history.items]);setNext(result.history.nextBeforeRevision);}catch(e){setError(errorText(e))}finally{lock.current=false;setBusy(false)}}
 const items=[...new Map([...history.items,...extra].map(x=>[x.id,x])).values()];
 return <section className="panel usd-fee-card"><h2><History size={18}/> История цен</h2>{!items.length?<p className="usd-fee-empty">Версии тарифов ещё не создавались.</p>:<div className="usd-fee-history">{items.map(t=><div key={t.id}><div><strong>Редакция {t.revision}</strong><small>{new Date(t.createdAt).toLocaleString('ru-RU')}</small></div><TariffSummary tariff={t}/></div>)}</div>}
 {error&&<p className="usd-fee-error" role="alert">{error}</p>}{next!==null&&<button className="secondary-button" onClick={()=>void load()} disabled={busy}>{busy?'Загрузка…':'Показать предыдущие редакции'}</button>}</section>;
}
type Pending={body:Record<string,unknown>;operationId:string};
function TariffEditor({endpoint,target,initial,current,inherited,onRefresh}:{endpoint:string;target:TariffTarget;initial:Tariff|null;current:Tariff|null;inherited?:Tariff|null;onRefresh:()=>void}){
 const [base,setBase]=useState(()=>minorToInput(initial?.baseMinor,target.currencyExponent)?.replace('.',',')??'');
 const [additional,setAdditional]=useState(()=>minorToInput(initial?.additionalClassMinor,target.currencyExponent)?.replace('.',',')??'');
 const [enabled,setEnabled]=useState(initial?.enabled??true),[count,setCount]=useState(2);
 const [busy,setBusy]=useState(false),[pending,setPending]=useState<Pending|null>(null),[error,setError]=useState(''),[conflict,setConflict]=useState(false),[confirmInherit,setConfirmInherit]=useState(false),[saved,setSaved]=useState(false);
 const operation=useRef<Pending|null>(null),lock=useRef(false);
 const available=!!target.currencyCode&&validExponent(target.currencyExponent)&&(target.kind==='country'||!!target.hostCountryCode&&!!target.seasonId&&!!target.seriesCode);
 const baseMinor=parseMinor(base,target.currencyExponent),additionalClassMinor=parseMinor(additional,target.currencyExponent),total=quoteTotal(baseMinor,additionalClassMinor,count);
 async function send(request:Pending){if(lock.current)return;lock.current=true;operation.current=request;setPending(request);setBusy(true);setError('');setConfirmInherit(false);
  try{const receipt=await apiPut<Receipt>(endpoint,request.body);if(receipt?.operationId!==request.operationId)throw Error('Не удалось подтвердить результат операции.');setPending(null);operation.current=null;setSaved(true);onRefresh();}
  catch(e){if(statusOf(e)===409){setConflict(true);setPending(null);operation.current=null;setError('Тариф или контекст изменился. Обновите данные и проверьте новую цену перед сохранением.');}
   else if(statusOf(e)&&statusOf(e)!<500&&statusOf(e)!==408&&statusOf(e)!==429){setPending(null);operation.current=null;setError(errorText(e));}
   else setError('Не удалось подтвердить запись. Повторите тот же запрос или обновите данные для сверки. '+errorText(e));}
  finally{lock.current=false;setBusy(false)}
 }
 function save(input:TariffInput){if(!available||lock.current||operation.current||conflict||saved)return;const operationId=crypto.randomUUID();const body=tariffWriteBody(target,operationId,input);if(!body)return;void send({body,operationId});}
 const locked=busy||!!pending||conflict||saved||!available;
 return <section className="panel usd-fee-card"><h2>{target.kind==='country'?'Тариф страны':'Тариф этапа'}</h2>
  {!available?<p className="usd-fee-note" role="status"><Info size={18}/>Тариф пока изменить нельзя: на сервере не настроена валюта или у этапа не указана страна проведения и сезон. Сначала укажите этот контекст в соответствующем разделе.</p>:<p className="usd-fee-muted">Валюта: <strong>{target.currencyCode}</strong> · {target.currencyExponent} знаков после запятой. {current?'Текущая редакция '+current.revision:'Собственная версия пока не задана.'}</p>}
  {target.kind==='stage'&&<div className="usd-fee-note"><div><strong>Тариф страны</strong><TariffSummary tariff={inherited}/></div><div><strong>Собственная версия этапа</strong><TariffSummary tariff={current}/></div></div>}
  <form onSubmit={e=>{e.preventDefault();save({mode:'SET',base,additional,enabled})}}>
   <fieldset disabled={locked} className="usd-fee-fields"><legend className="sr-only">Настройка цены</legend>
    <label>Первый класс<input inputMode="decimal" autoComplete="off" maxLength={60} value={base} onChange={e=>setBase(e.target.value)} aria-invalid={base!==''&&baseMinor===null} placeholder="0"/></label>
    <label>Каждый дополнительный класс<input inputMode="decimal" autoComplete="off" maxLength={60} value={additional} onChange={e=>setAdditional(e.target.value)} aria-invalid={additional!==''&&additionalClassMinor===null} placeholder="0"/></label>
    <label className="usd-fee-check"><input type="checkbox" checked={enabled} onChange={e=>setEnabled(e.target.checked)}/>Использовать эту редакцию тарифа</label>
    <div className="usd-fee-total"><label>Пример расчёта, классов<select value={count} onChange={e=>setCount(Number(e.target.value))}>{[1,2,3,4,5].map(n=><option key={n}>{n}</option>)}</select></label><div><span>Итого</span><strong>{enabled&&total!==null?formatMinor(total,target.currencyExponent,target.currencyCode):'—'}</strong></div></div>
   </fieldset>
   <p className="usd-fee-muted">Цена считается один раз за первый класс и за каждый дополнительный. Это настройка редакции, не приём оплаты. {target.kind==='stage'?'Выключенная собственная редакция не заменяется тарифом страны автоматически.':''}</p>
   <div className="usd-fee-actions"><button type="submit" className="primary-button" disabled={locked||baseMinor===null||additionalClassMinor===null||total===null}><Save size={16}/>{busy?'Сохранение…':'Сохранить новую редакцию'}</button>
   {target.kind==='stage'&&current&&available&&<button type="button" className="secondary-button" disabled={locked} onClick={()=>setConfirmInherit(true)}>Вернуть тариф страны</button>}</div>
  </form>
  {confirmInherit&&<div className="usd-fee-note" role="alert"><div><strong>Убрать собственный тариф этапа?</strong><p>История сохранится. Для новых расчётов будет выбран тариф страны, если он задан. Это отдельное действие.</p></div><div className="usd-fee-actions"><button className="secondary-button" onClick={()=>setConfirmInherit(false)}>Отмена</button><button className="primary-button" onClick={()=>save({mode:'INHERIT'})}>Подтвердить наследование</button></div></div>}
  {error&&<p className="usd-fee-error" role="alert">{error}</p>}
  {pending&&!busy&&<div className="usd-fee-actions"><button className="primary-button" onClick={()=>void send(pending)}>Повторить тот же запрос</button><button className="secondary-button" onClick={onRefresh}>Сверить с сервером</button></div>}
  {conflict&&<button className="secondary-button" onClick={onRefresh}>Обновить тариф с сервера</button>}
  {saved&&<div role="status" className="usd-fee-note"><span>Редакция сохранена. Обновите карточку для проверки актуального тарифа.</span><button className="secondary-button" onClick={onRefresh}><RefreshCw size={15}/>Обновить карточку</button></div>}
 </section>;
}
function CountryPricePane(){
 const [refresh,setRefresh]=useState(0),[code,setCode]=useState('');
 const read=useRead<{items:PriceCountry[]}>(feesPath+'/countries',refresh);
 const rows=Array.isArray(read.data?.items)?read.data!.items:[];
 const endpoint=code?feesPath+'/countries/'+pathId(code):null;
 const detail=useRead<CountryDetail>(endpoint,refresh);
 const detailValid=!!detail.data?.country&&detail.data.current!==undefined&&validHistory(detail.data.history);
 const country=detailValid?detail.data!.country:null,current=detailValid?detail.data!.current:null;
 const exponent=country?.currencyExponent===null?country.expectedCurrencyExponent:country?.currencyExponent;
 const target:TariffTarget|null=country?{kind:'country',id:country.code,currentId:current?.id??null,currencyCode:country.currencyCode,currencyExponent:validExponent(exponent)?exponent:null}:null;
 const update=()=>setRefresh(x=>x+1);
 return <><section className="panel usd-fee-card"><h2>Общие тарифы стран</h2><p className="usd-fee-muted">Валюта берётся из справочника страны. Отдельная цена этапа может переопределять тариф страны.</p><ReadState {...read} retry={update}/>{read.data&&!rows.length&&<p className="usd-fee-empty">Нет доступных стран.</p>}
 <div className="usd-fee-list">{rows.map(r=><button className="usd-fee-select-row" key={r.code} aria-pressed={code===r.code} onClick={()=>setCode(r.code)}><span><strong>{r.name}</strong><small>{r.code} · {r.currencyCode}</small></span><TariffSummary tariff={r.current}/></button>)}</div></section>
 {code&&<ReadState {...detail} retry={update}/>}
 {detail.data&&!detailValid&&<p className="usd-fee-error" role="alert">Неполная карточка тарифа. Обновите данные.</p>}
 {endpoint&&target&&detail.data&&<><TariffEditor key={code+':'+refresh+':'+target.currentId} endpoint={endpoint} target={target} initial={current} current={current} onRefresh={update}/><HistoryPane key={code+':history:'+refresh} endpoint={endpoint} history={detail.data.history}/></>}</>;
}
function StagePricePane(){
 const [refresh,setRefresh]=useState(0),[countryCode,setCountryCode]=useState(''),[page,setPage]=useState(1),[stageId,setStageId]=useState('');
 const countries=useRead<{items:PriceCountry[]}>(feesPath+'/countries',refresh);
 const read=useRead<StageList>(feesPath+'/stages?page='+page+(countryCode?'&countryCode='+pathId(countryCode):''),refresh);
 const rows=Array.isArray(read.data?.items)?read.data!.items:[];
 const endpoint=stageId?feesPath+'/stages/'+pathId(stageId):null;
 const detail=useRead<StageDetail>(endpoint,refresh);
 const detailValid=!!detail.data?.stage&&detail.data.stage.id===stageId&&detail.data.stage.override!==undefined&&validHistory(detail.data.history);
 const stage=detailValid?detail.data!.stage:null,override=stage?.override??null;
 const stageEditable=stage&&!stage.isDeleted&&!['COMPLETED','CANCELLED'].includes(stage.status);
 const target:TariffTarget|null=stage?{kind:'stage',id:stage.id,currentId:override?.id??null,currencyCode:stage.country?.currencyCode??null,currencyExponent:stage.country?.currencyExponent??null,hostCountryCode:stageEditable?stage.hostCountryCode:null,seasonId:stage.season?.id,seriesCode:stage.season?.seriesCode}:null;
 const update=()=>setRefresh(x=>x+1);
 return <><section className="panel usd-fee-card"><h2>Тарифы отдельных этапов</h2><label className="usd-fee-filter">Страна проведения<select value={countryCode} onChange={e=>{setCountryCode(e.target.value);setPage(1);setStageId('')}}><option value="">Все страны</option>{(countries.data?.items??[]).map(c=><option value={c.code} key={c.code}>{c.name}</option>)}</select></label>
 <ReadState {...read} retry={update}/>{read.data&&!rows.length&&<p className="usd-fee-empty">Этапы не найдены.</p>}
 <div className="usd-fee-list">{rows.map(s=><button key={s.id} type="button" className="usd-fee-select-row" aria-pressed={stageId===s.id} onClick={()=>setStageId(s.id)}><span><strong>№{s.stageNumber} · {s.name}</strong><small>{s.season?.name} · {s.hostCountryCode??'Страна не задана'}{s.isDeleted?' · Удалённый этап':''}</small></span><span><small>{s.override?'Собственный тариф':'Тариф страны'}</small><TariffSummary tariff={s.effective}/></span></button>)}</div>
 {read.data?.pagination&&<div className="usd-fee-actions"><button className="secondary-button" disabled={page<=1} onClick={()=>{setPage(p=>p-1);setStageId('')}}>Назад</button><span>Страница {read.data.pagination.page} из {Math.max(1,read.data.pagination.pages)}</span><button className="secondary-button" disabled={page>=read.data.pagination.pages} onClick={()=>{setPage(p=>p+1);setStageId('')}}>Далее</button></div>}</section>
 {stageId&&<ReadState {...detail} retry={update}/>}
 {detail.data&&!detailValid&&<p className="usd-fee-error" role="alert">Неполная карточка этапа. Обновите данные.</p>}
 {stageId&&<StageHostCountryEditor key={stageId} stageId={stageId} revision={refresh} onRefresh={update} scheduleStage={stage}/>}
 {endpoint&&target&&stage&&detail.data&&<>{!stageEditable&&<p className="usd-fee-note" role="status">Завершённый, отменённый или удалённый этап доступен только для просмотра тарифов.</p>}<TariffEditor key={stageId+':'+refresh+':'+target.currentId} endpoint={endpoint} target={target} initial={override??stage.inheritedCountryTariff??null} current={override} inherited={stage.inheritedCountryTariff} onRefresh={update}/><HistoryPane key={stageId+':history:'+refresh} endpoint={endpoint} history={detail.data.history}/></>}</>;
}
export default function CountryTariffAdminPage({PageFrame}:{PageFrame:ComponentType<any>}){
 const [tab,setTab]=useState<'catalog'|'countries'|'stages'>('catalog');
 return <PageFrame title="Страны и тарифы участия" subtitle="Черновики серий и редакции стоимости регистрации" className="usd-country-tariff-page" showHelp={false}>
 <div className="usd-fee-note"><Globe2 size={20}/><span>Этот раздел не активирует страны, не открывает регистрации и не принимает оплату. Оплата на инспекции — отдельная операция.</span></div>
 <nav className="usd-fee-tabs" aria-label="Разделы настройки стран и тарифов">{([['catalog','Страны и серии',Globe2],['countries','Тарифы стран',Save],['stages','Тарифы этапов',CalendarDays]] as const).map(([id,label,Icon])=><button key={id} type="button" className="secondary-button" aria-pressed={tab===id} onClick={()=>setTab(id)}><Icon size={16}/>{label}</button>)}</nav>
 {tab==='catalog'?<CatalogPane/>:tab==='countries'?<CountryPricePane/>:<StagePricePane/>}
 </PageFrame>;
}
