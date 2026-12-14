import {AdminEquipmentReviews} from '../equipment/EquipmentReviews';
import {AdminLoadMore,useIncrementalRows} from './AdminLoadMore';
import {CatalogWorkspace} from './CatalogWorkspace';
import {SearchableSelect} from './FormComponents';
import CollapsibleFilters from '../CollapsibleFilters';
import {useEffect,useState} from 'react';
import {filterComponentRequests} from './component-request-filter';
import {AlertTriangle,Check,CheckCircle2,Layers,Package,Plus,RefreshCw,Search,Trash2,Pencil,DownloadCloud} from 'lucide-react';
import {activationCounts,archiveCatalogBrand,archiveCatalogModel,editComponentModel,editCatalogEvidence,enableAllCatalogItems,renameComponentBrand,toggleCatalogBrand,toggleCatalogModel,type ComponentCatalog} from './component-catalog-management';
import {getSiteSettings,updateSiteSettings,getComponentCatalogRequests,approveComponentCatalogRequest,rejectComponentCatalogRequest,retryComponentCatalogRequestEmail,previewComponentBrandMerge,mergeComponentBrands} from '../api';
import {parseAudioCatalogCsv,planAudioCatalogImport,type AudioCsvRow,MAX_AUDIO_CSV_BYTES} from './catalog-csv-import';

type CatalogMode='vibration'|'components';
type CatalogCategory='HEAD_UNIT'|'AUDIO_COMPONENT'|'AMPLIFIER'|'SUBWOOFER'|'DSP'|'BATTERY'|'GENERATOR'|'WIRING'|'ACCESSORY';
const CATALOG_CATEGORIES:{value:CatalogCategory;label:string}[]=[
 {value:'HEAD_UNIT',label:'Головные устройства'},
 {value:'AUDIO_COMPONENT',label:'Акустика и динамики'},
 {value:'AMPLIFIER',label:'Усилители'},
 {value:'SUBWOOFER',label:'Сабвуферы'},
 {value:'DSP',label:'Процессоры / DSP'},
 {value:'BATTERY',label:'Аккумуляторы'},
 {value:'GENERATOR',label:'Генераторы'},
 {value:'WIRING',label:'Проводка и силовые компоненты'},
 {value:'ACCESSORY',label:'Аксессуары'},
];
const DEFAULT_VIBRATION_BRANDS=['STP','ComfortMat','Audior','Global'];
export function CatalogPage({mode,routePath='',PageFrame,PanelTitle,LoadingPage,Empty}:{mode:CatalogMode;routePath?:string;PageFrame:React.ComponentType<any>;PanelTitle:React.ComponentType<any>;LoadingPage:React.ComponentType<any>;Empty:React.ComponentType<any>}){
 const vibration=mode==='vibration';
 const [settings,setSettings]=useState<any|null>(null),[loading,setLoading]=useState(true),[saving,setSaving]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[query,setQuery]=useState('');
 const [batteryCode,setBatteryCode]=useState(''),[batteryName,setBatteryName]=useState(''),[batteryChemistry,setBatteryChemistry]=useState('LEAD_ACID'),[batteryConstruction,setBatteryConstruction]=useState('AGM'),[batteryDrafts,setBatteryDrafts]=useState<Record<string,{name:string;chemistry:string;construction:string}>>({});
 const [importRows,setImportRows]=useState<AudioCsvRow[]|null>(null),[importFilename,setImportFilename]=useState(''),[importConfirmed,setImportConfirmed]=useState(false);
 const [brand,setBrand]=useState(''),[category,setCategory]=useState<CatalogCategory>('HEAD_UNIT'),[modelBrand,setModelBrand]=useState(''),[model,setModel]=useState(''),[confirmRemoveKey,setConfirmRemoveKey]=useState(''),[requests,setRequests]=useState<any[]>([]),[requestBusy,setRequestBusy]=useState(''),[requestNote,setRequestNote]=useState<Record<string,string>>({}),[lifecycleFilter,setLifecycleFilter]=useState<'ALL'|'ACTIVE'|'DISCONTINUED'>('ALL');
 const [activityFilter,setActivityFilter]=useState<'ALL'|'ENABLED'|'DISABLED'|'ARCHIVED'>('ALL');
 const [mergeSource,setMergeSource]=useState(''),[mergeTarget,setMergeTarget]=useState(''),[mergeScope,setMergeScope]=useState('CATEGORY'),[mergePreview,setMergePreview]=useState<any>(null);
 const desiredTab=new URLSearchParams(routePath.split('?')[1]??'').get('tab');
 const requestedTab=desiredTab==='reviews'||desiredTab==='requests'?desiredTab:'catalog';
 const [workspace,setWorkspace]=useState<'browse'|'manage'|'import'>('browse');
 const [tab,setTab]=useState<'catalog'|'requests'|'reviews'>(requestedTab),[requestStatus,setRequestStatus]=useState('PENDING'),[requestCategory,setRequestCategory]=useState('ALL'),[requestQuery,setRequestQuery]=useState(''),[requestError,setRequestError]=useState('');
 const [editor,setEditor]=useState<{kind:'brand'|'model';id:string;value:string;brand:string;
  evidence?:{url:string;checkedOn:string;specs:string;initial:string;dirty:boolean}}|null>(null);
 const editModelEvidence=(item:any)=>{
  const source=item.evidence?.url??'',checkedOn=item.evidence?.checkedOn??'';
  const specs=Array.isArray(item.specs)?item.specs.map((row:any)=>row.name+': '+row.value).join('\n'):'';
  setEditor({kind:'model',id:item.id,value:item.model,brand:item.brand,
   evidence:{url:source,checkedOn,specs,initial:JSON.stringify([item.evidence??null,item.specs??[]]),dirty:false}});
 };
 const patchEvidence=(field:'url'|'checkedOn'|'specs',value:string)=>{
  if(editor?.evidence)setEditor({...editor,evidence:{...editor.evidence,[field]:value,dirty:true}});
 };
 const [confirmBulkScope,setConfirmBulkScope]=useState<'ALL'|CatalogCategory|null>(null);
 const selectCategory=(next:CatalogCategory)=>{setCategory(next);setMergeSource('');setMergeTarget('');setMergePreview(null);setModelBrand('');setEditor(null);setConfirmBulkScope(null);setConfirmRemoveKey('');setError('');setNotice('')};
 const load=async()=>{setLoading(true);setError('');try{const r=await getSiteSettings();const raw=r?.settings??{};const catalogs=raw.catalogs??{};setSettings({...raw,catalogs:{...catalogs,vibrationBrands:Array.isArray(catalogs.vibrationBrands)?catalogs.vibrationBrands:DEFAULT_VIBRATION_BRANDS,componentBrands:Array.isArray(catalogs.componentBrands)?catalogs.componentBrands:[],componentModels:Array.isArray(catalogs.componentModels)?catalogs.componentModels:[],batteryTypes:Array.isArray(catalogs.batteryTypes)?catalogs.batteryTypes:[],teams:Array.isArray(catalogs.teams)?catalogs.teams:[]}})}catch(e){setError(e instanceof Error?e.message:'Не удалось загрузить справочник')}finally{setLoading(false)}};
 const loadRequests=async()=>{setRequestError('');try{const r=await getComponentCatalogRequests();setRequests(Array.isArray(r?.items)?r.items:[])}catch(e){setRequestError(e instanceof Error?e.message:'Не удалось загрузить запросы')}};
 useEffect(()=>{void load();if(!vibration)void loadRequests()},[]);
 useEffect(()=>setTab(requestedTab),[requestedTab]);
 const filteredRequests=filterComponentRequests(requests,requestStatus,requestCategory,requestQuery);
 const requestList=useIncrementalRows('component-requests',filteredRequests,JSON.stringify([requestStatus,requestCategory,requestQuery]),20);
 const catalogs=settings?.catalogs??{vibrationBrands:DEFAULT_VIBRATION_BRANDS,componentBrands:[],componentModels:[],teams:[]};
 const addBatteryType=async()=>{
  const code=batteryCode.trim().toUpperCase(),name=batteryName.trim();
  if(!/^[A-Z0-9_]{2,32}$/.test(code)||!name){setError('Укажите код (латиница, цифры) и название типа аккумулятора.');return}
  if((catalogs.batteryTypes??[]).some((x:any)=>x.code===code)){setError('Тип с таким кодом уже существует.');return}
  await saveCatalogs({...catalogs,batteryTypes:[...(catalogs.batteryTypes??[]),{code,name,chemistry:batteryChemistry,construction:batteryConstruction,isActive:true}]});
  setBatteryCode('');setBatteryName('');
 };
 const saveBatteryType=async(item:any)=>{
  const next=batteryDrafts[item.code]??{name:item.name,chemistry:item.chemistry,construction:item.construction};
  await saveCatalogs({...catalogs,batteryTypes:(catalogs.batteryTypes??[]).map((x:any)=>x.code===item.code?{...x,...next}:x)});
 };
 const saveCatalogs=async(next:any)=>{if(!settings||saving)return;setSaving(true);setError('');setNotice('');try{const result=await updateSiteSettings({catalogs:next});setSettings((old:any)=>({...old,catalogs:result?.settings?.catalogs??next}));setNotice('Изменения сохранены')}catch(e){setError(e instanceof Error?e.message:'Не удалось сохранить справочник')}finally{setSaving(false)}};
 const applyCatalogAction=async(change:(value:ComponentCatalog)=>ComponentCatalog,message:string)=>{
  if(saving)return false;
  setSaving(true);setError('');setNotice('');
  try{
   // Transform the latest server snapshot: one admin must not overwrite another
   // admin's imports or unrelated site settings with a stale whole-form PATCH.
   const current=await getSiteSettings();
   const old=current?.settings?.catalogs??{};
   const next=change({...old,componentBrands:old.componentBrands??[],componentModels:old.componentModels??[]});
   const saved=await updateSiteSettings({catalogs:next});
   setSettings((previous:any)=>({...previous,catalogs:saved?.settings?.catalogs??next}));
   setNotice(message);
   return true;
  }catch(e){setError(e instanceof Error?e.message:'Не удалось сохранить изменения');return false}
  finally{setSaving(false)}
 };
 const saveEditor=async()=>{
  if(!editor)return;
  const ok=await applyCatalogAction(c=>{
   if(editor.kind==='brand')return renameComponentBrand(c,editor.id,editor.value);
   const next=editComponentModel(c,editor.id,editor.value,editor.brand),source=editor.evidence;
   if(!source?.dirty)return next;
   const current=c.componentModels.find(item=>item.id===editor.id);
   if(JSON.stringify([current?.evidence??null,current?.specs??[]])!==source.initial){
    throw new Error('Другой администратор изменил характеристики. Откройте свежую редакцию.');
   }
   return editCatalogEvidence(next,editor.id,source.url,source.checkedOn,source.specs);
  },'Изменения сохранены');
  if(ok){if(editor.kind==='brand'&&modelBrand) setModelBrand('');setEditor(null)}
 };
 const deleteCatalogEntry=async(kind:'brand'|'model',id:string)=>{
  const ok=await applyCatalogAction(c=>kind==='brand'?archiveCatalogBrand(c,id):archiveCatalogModel(c,id),
   'Запись убрана из выбора. ID и история конфигураций сохранены.');
  if(ok){setConfirmRemoveKey('');if(kind==='brand')setModelBrand('')}
 };
 const activateAll=async(scope:'ALL'|CatalogCategory)=>{
  const ok=await applyCatalogAction(c=>enableAllCatalogItems(c,scope),
    scope==='ALL'?'Все доступные марки и модели включены':'Марки и модели категории включены');
  if(ok)setConfirmBulkScope(null);
 };
 const addVibrationBrand=async()=>{const value=brand.trim();if(!value)return;if(catalogs.vibrationBrands.some((x:string)=>x.toLocaleLowerCase('ru')===value.toLocaleLowerCase('ru'))){setError('Такая марка уже есть в справочнике');return}await saveCatalogs({...catalogs,vibrationBrands:[...catalogs.vibrationBrands,value].sort((a:string,b:string)=>a.localeCompare(b,'ru'))});setBrand('')};
 const removeVibrationBrand=async(value:string)=>{await saveCatalogs({...catalogs,vibrationBrands:catalogs.vibrationBrands.filter((x:string)=>x!==value)})};
 const matchesActivity=(x:any)=>activityFilter==='ALL'||(activityFilter==='ARCHIVED'?x.isArchived===true:activityFilter==='ENABLED'?x.isActive!==false&&!x.isArchived:x.isActive===false&&!x.isArchived);
 const brands=(catalogs.componentBrands as any[]).filter((x:any)=>x.category===category).filter(matchesActivity).filter((x:any)=>!query||x.name.toLocaleLowerCase('ru').includes(query.toLocaleLowerCase('ru'))).sort((a:any,b:any)=>a.name.localeCompare(b.name,'ru'));
 const selectBrands=(catalogs.componentBrands as any[]).filter((x:any)=>x.category===category&&!x.isArchived).sort((a:any,b:any)=>a.name.localeCompare(b.name,'ru'));
 const models=(catalogs.componentModels as any[]).filter((x:any)=>x.category===category&&(!modelBrand||x.brand===modelBrand)).filter(matchesActivity).filter((x:any)=>lifecycleFilter==='ALL'||(x.lifecycle??'UNKNOWN')===lifecycleFilter).filter((x:any)=>!query||[x.brand,x.model].join(' ').toLocaleLowerCase('ru').includes(query.toLocaleLowerCase('ru'))).sort((a:any,b:any)=>a.brand.localeCompare(b.brand,'ru')||a.model.localeCompare(b.model,'ru'));
 const componentCatalog=catalogs as ComponentCatalog;
 const modelList=useIncrementalRows('component-models',models,JSON.stringify([category,query,activityFilter,lifecycleFilter,modelBrand]),20);const visibleModels=modelList.rows;
 const categoryCounts=activationCounts(componentCatalog,category);
 const allCounts=activationCounts(componentCatalog,'ALL');
 const addComponentBrand=async()=>{
  const value=brand.trim().replace(/\s+/g,' ');
  if(!value||value.length>100){setError('Название марки не должно превышать 100 символов.');return}
  const ok=await applyCatalogAction(c=>{
   if(c.componentBrands.some(x=>x.category===category&&x.name.trim().toLocaleLowerCase('ru')===value.toLocaleLowerCase('ru')))
    throw new Error('Эта марка уже есть в выбранной категории.');
   return {...c,componentBrands:[...c.componentBrands,{id:crypto.randomUUID(),category,name:value,isActive:true}]};
  },'Марка добавлена');
  if(ok)setBrand('');
 };
 const addComponentModel=async()=>{
  const value=model.trim().replace(/\s+/g,' ');
  if(!modelBrand||!value||value.length>160){setError('Выберите марку и укажите модель до 160 символов.');return}
  const ok=await applyCatalogAction(c=>{
   const parent=c.componentBrands.find(x=>x.category===category&&x.name===modelBrand);
   if(!parent||parent.isActive===false||parent.isArchived)throw new Error('Сначала включите выбранную марку.');
   if(c.componentModels.some(x=>x.category===category&&x.brand===parent.name&&x.model.trim().toLocaleLowerCase('ru')===value.toLocaleLowerCase('ru')))
    throw new Error('Эта модель уже есть у выбранной марки.');
   return {...c,componentModels:[...c.componentModels,{id:crypto.randomUUID(),category,brand:parent.name,model:value,isActive:true,lifecycle:'ACTIVE',sourceType:'ADMIN_ADDED',verifiedAt:new Date().toISOString()}]};
  },'Модель добавлена');
  if(ok)setModel('');
 };
 // Preserve IDs and historical snapshots when changing availability.
 const toggleComponentBrand=async(item:any)=>{const active=item.isActive===false||item.isArchived;const ok=await applyCatalogAction(c=>toggleCatalogBrand(c,item.id),'Марка '+(active?'включена':'отключена'));if(ok&&!active&&modelBrand===item.name)setModelBrand('')};
 const toggleComponentModel=async(item:any)=>{await applyCatalogAction(c=>toggleCatalogModel(c,item.id),'Статус модели обновлён')};
 // A CSV is only read locally until the administrator has reviewed the preview.
 // Never replace historical catalog entries or submit unrelated site settings.
 const importPreview=(()=>{
  if(!importRows)return null;
  try{return planAudioCatalogImport(catalogs,importRows,()=> 'preview-only')}
  catch{return null}
 })();
 const previewUsdCatalog=async()=>{
  setImportRows(null);setImportConfirmed(false);setImportFilename('');setError('');setNotice('');
  try{
   const response=await fetch('/catalogs/usd_audio.csv',{credentials:'omit',cache:'no-store'});
   if(!response.ok)throw new Error('Не удалось загрузить встроенный справочник USD.');
   const rows=parseAudioCatalogCsv(await response.text());
   planAudioCatalogImport(catalogs,rows,()=> 'preview-only');
   setImportRows(rows);
   setImportFilename('Базовый каталог USD · '+rows.length.toLocaleString('ru-RU')+' моделей');
  }catch(error){setError(error instanceof Error?error.message:'Не удалось подготовить базовый каталог')}
 };
 const previewCsv=async(file:File)=>{
  setImportRows(null);setImportConfirmed(false);setImportFilename('');setError('');setNotice('');
  try{
   if(file.size>MAX_AUDIO_CSV_BYTES)throw new Error('CSV превышает лимит 1 МБ.');
   const rows=parseAudioCatalogCsv(await file.text());
   planAudioCatalogImport(catalogs,rows,()=> 'preview-only');
   setImportRows(rows);setImportFilename(file.name);
  }catch(error){setError(error instanceof Error?error.message:'Не удалось прочитать CSV')}
 };
 const applyCsv=async()=>{
  if(!settings||!importRows||!importConfirmed||saving)return;
  setSaving(true);setError('');setNotice('');
  try{
   // Re-read current admin catalog so an older screen cannot undo new entries
   // that another administrator added while the CSV was being reviewed.
   const current=await getSiteSettings();
   const freshCatalogs=current?.settings?.catalogs??{};
   const merged=planAudioCatalogImport(freshCatalogs,importRows,()=>crypto.randomUUID());
   if(merged.addedModels){
    const saved=await updateSiteSettings({catalogs:merged.catalogs});
    setSettings((old:any)=>({...old,catalogs:saved?.settings?.catalogs??merged.catalogs}));
   }else{
    setSettings((old:any)=>({...old,catalogs:freshCatalogs}));
   }
   setNotice('Импорт завершён: добавлено '+merged.addedModels+' моделей и '+merged.addedBrands+' марок. Уже существующие записи и их ID сохранены.');
   setImportRows(null);setImportFilename('');setImportConfirmed(false);
  }catch(error){setError(error instanceof Error?error.message:'Не удалось импортировать каталог')}
  finally{setSaving(false)}
 };
 if(loading)return <PageFrame title={vibration?'Виброизоляция':'Комплектующие'} subtitle="Управляемый справочник для конфигураций автомобилей"><LoadingPage/></PageFrame>;
 return <PageFrame className={!vibration?'catalog-workspace-page':undefined} title={vibration?'Виброизоляция':'Комплектующие'} subtitle={vibration?'Марки виброизоляции, доступные при описании конфигурации автомобиля':'Каталог марок и моделей оборудования автозвука по категориям'} action={<button className="secondary-button compact" onClick={()=>void load()}><RefreshCw size={14}/>Обновить</button>}>
 {error&&<div className="form-error"><AlertTriangle size={16}/><span>{error}</span></div>}{notice&&<div className="notice"><CheckCircle2 size={16}/>{notice}</div>}
 {!vibration&&<nav className="catalog-category-tabs" aria-label="Разделы комплектующих"><button type="button" className={'secondary-button compact '+(tab==='catalog'?'active':'')} aria-pressed={tab==='catalog'} onClick={()=>setTab('catalog')}>Каталог</button><button type="button" className={'secondary-button compact '+(tab==='requests'?'active':'')} aria-pressed={tab==='requests'} onClick={()=>setTab('requests')}>Запросы · {requests.filter(x=>x.status==='PENDING').length}</button><button type="button" className={'secondary-button compact '+(tab==='reviews'?'active':'')} aria-pressed={tab==='reviews'} onClick={()=>setTab('reviews')}>Отзывы</button></nav>}
 {!vibration&&tab==='reviews'&&<AdminEquipmentReviews/>}
 {!vibration&&tab==='catalog'&&<nav className="catalog-workspace-tabs" role="group" aria-label="Рабочие вкладки каталога">
  <button type="button" aria-pressed={workspace==='browse'} className={workspace==='browse'?'active':''} onClick={()=>setWorkspace('browse')}>Каталог</button>
  <button type="button" aria-pressed={workspace==='manage'} className={workspace==='manage'?'active':''} onClick={()=>setWorkspace('manage')}>Управление</button>
  <button type="button" aria-pressed={workspace==='import'} className={workspace==='import'?'active':''} onClick={()=>setWorkspace('import')}>Импорт CSV</button>
 </nav>}
 {!vibration&&tab==='catalog'&&workspace==='import'&&<section className="panel catalog-import-panel" aria-label="Импорт оборудования из CSV">
  <PanelTitle title="Массовый импорт моделей" icon={Package}/>
  <p className="settings-help">Загрузите CSV из справочников USD: ровно три столбца «бренд,модель,категория». Поддерживаются усилители, сабвуферы, акустика, головные устройства и DSP. Файл проверяется в браузере; данные не меняются до явного подтверждения. Существующие модели, статусы и ID не заменяются.</p>
  <button type="button" className="secondary-button compact" disabled={saving} onClick={()=>void previewUsdCatalog()}><DownloadCloud size={16}/>Подготовить базовый каталог USD</button>
   <label className="file-picker">
   <input type="file" accept=".csv,text/csv" disabled={saving} onChange={e=>{const file=e.currentTarget.files?.[0];if(file)void previewCsv(file);e.currentTarget.value=''}}/>
   <span>{importFilename?'Выбрать другой CSV':'Выбрать CSV (до 1 МБ)'}</span>
  </label>
  {importRows&&<div className="catalog-import-preview" aria-live="polite">
   <h3>Предпросмотр импорта: {importFilename}</h3>
   {importPreview?<><p className="settings-help">Моделей в файле: {importRows.length}. Новых моделей: <strong>{importPreview.addedModels}</strong>, новых марок: <strong>{importPreview.addedBrands}</strong>, уже существующих: {importPreview.unchangedModels}.</p>
    <div className="catalog-list" aria-label="Примеры записей из файла">{importRows.slice(0,8).map((entry,index)=><div className="catalog-list-row" key={index}><span>{entry.brand} — {entry.model}</span><small>{entry.category}</small></div>)}</div>
    <label className="checkbox-row"><input type="checkbox" checked={importConfirmed} onChange={e=>setImportConfirmed(e.target.checked)}/>Подтверждаю добавление проверенных моделей в публичный справочник USD</label>
    <button type="button" className="primary-button compact" disabled={saving||!importConfirmed||importPreview.addedModels===0} onClick={()=>void applyCsv()}><Check size={15}/>{saving?'Сохранение…':'Импортировать '+importPreview.addedModels+' моделей'}</button>
   </>:<p className="form-error" role="alert">Справочник изменился или содержит отключённую марку. Обновите страницу и проверьте CSV.</p>}
   <button type="button" className="secondary-button compact" disabled={saving} onClick={()=>{setImportRows(null);setImportFilename('');setImportConfirmed(false)}}>Отменить импорт</button>
  </div>}
 </section>}
 { !vibration && tab==='requests' && <div className="panel component-request-queue"><PanelTitle title={`Очередь запросов участников · ${requests.filter((x:any)=>x.status==='PENDING').length}`} icon={Package}/><p className="settings-help">Запросы доступны здесь и в центре уведомлений ADMIN; на подключённые устройства отправляются PUSH. После добавления модели участник получает сервисное письмо.</p><div className="catalog-add-row catalog-request-filters"><label>Статус<select value={requestStatus} onChange={e=>{setRequestStatus(e.target.value);}}><option value="PENDING">Ожидают</option><option value="RESOLVED">Рассмотрены</option><option value="ALL">Все</option></select></label><label>Категория<select value={requestCategory} onChange={e=>{setRequestCategory(e.target.value);}}><option value="ALL">Все категории</option>{CATALOG_CATEGORIES.map(x=><option key={x.value} value={x.value}>{x.label}</option>)}</select></label><label>Поиск<input value={requestQuery} onChange={e=>{setRequestQuery(e.target.value);}} placeholder="Марка, модель или участник"/></label></div>{requestError?<div role="alert" className="form-error">{requestError} <button type="button" className="secondary-button compact" onClick={()=>void loadRequests()}>Повторить</button></div>:filteredRequests.length===0?<Empty text="Запросов по фильтру нет"/>:<div className="catalog-list">{requestList.rows.map((item:any)=><article className="catalog-request-row" key={item.id}><div className="catalog-model-label"><strong>{item.brand} {item.model}</strong><small>{CATALOG_CATEGORIES.find(x=>x.value===item.category)?.label??item.category} · {item.userEmail}</small><small>{new Date(item.createdAt).toLocaleString('ru-RU')} · {item.status==='PENDING'?'Ожидает':item.status==='APPROVED'?'Добавлено':'Отклонено'}</small><small>Администраторам: центр уведомлений и PUSH{item.status==='APPROVED'?' · письмо участнику: '+(item.participantEmailStatus==='PROVIDER_ACCEPTED'?'провайдер принял':item.participantEmailStatus==='FAILED'?'ошибка отправки':'ожидает отправки'):''}</small>{item.details&&<p>{item.details}</p>}{item.adminNote&&<small>Комментарий: {item.adminNote}</small>}</div>{(item.status==='APPROVED'&&item.participantEmailStatus==='FAILED')&&<button className="secondary-button compact" disabled={!!requestBusy} onClick={async()=>{setRequestBusy(item.id);try{await retryComponentCatalogRequestEmail(item.id);const r=await getComponentCatalogRequests();setRequests(r.items??[])}catch(e){setError(e instanceof Error?e.message:'Не удалось повторить отправку письма')}finally{setRequestBusy('')}}}>Повторить отправку письма</button>}{item.status==='PENDING'&&<div className="catalog-request-actions"><input aria-label="Комментарий участнику по запросу оборудования" value={requestNote[item.id]??''} onChange={e=>setRequestNote(s=>({...s,[item.id]:e.target.value}))} placeholder="Комментарий участнику (необязательно)"/><div className="catalog-category-tabs"><button className="primary-button compact" disabled={!!requestBusy} onClick={async()=>{setRequestBusy(item.id);try{await approveComponentCatalogRequest(item.id,requestNote[item.id]);const r=await getComponentCatalogRequests();setRequests(r.items??[]);await load()}catch(e){setError(e instanceof Error?e.message:'Не удалось добавить комплектующее')}finally{setRequestBusy('')}}}>{requestBusy===item.id?'Обработка…':'Добавить и уведомить'}</button><button className="secondary-button compact" disabled={!!requestBusy} onClick={async()=>{setRequestBusy(item.id);try{await rejectComponentCatalogRequest(item.id,requestNote[item.id]);const r=await getComponentCatalogRequests();setRequests(r.items??[])}catch(e){setError(e instanceof Error?e.message:'Не удалось отклонить запрос')}finally{setRequestBusy('')}}}>Отклонить</button></div></div>}</article>)}</div>}<AdminLoadMore label="запросов комплектующих" total={filteredRequests.length} shown={requestList.rows.length} onMore={requestList.showMore} busy={Boolean(requestBusy)}/></div> }

 {(vibration||tab==='catalog')&&(vibration?<><div className="panel catalog-add-panel"><PanelTitle title="Добавить марку" icon={Layers}/><p className="settings-help">Здесь хранятся только бренды виброизоляции — без шумоизоляции и прочих материалов.</p><form className="catalog-add-row" onSubmit={e=>{e.preventDefault();void addVibrationBrand()}}><input aria-label="Марка виброизоляции" value={brand} onChange={e=>setBrand(e.target.value)} placeholder="Например, STP, ComfortMat, Audior" required/><button className="primary-button compact" disabled={saving||!brand.trim()}><Plus size={15}/>Добавить</button></form></div><div className="panel"><PanelTitle title={'Марки в справочнике · '+catalogs.vibrationBrands.length} icon={Layers}/><div className="catalog-chip-list">{catalogs.vibrationBrands.filter((x:string)=>x.toLocaleLowerCase('ru').includes(query.toLocaleLowerCase('ru'))).map((x:string)=><div className="catalog-chip" key={x}><strong>{x}</strong>{confirmRemoveKey==='vibration:'+x?<span className="inline-confirm-actions"><span>Удалить марку?</span><button className="danger-button compact" disabled={saving} onClick={()=>void removeVibrationBrand(x)}>Подтвердить</button><button className="secondary-button compact" onClick={()=>setConfirmRemoveKey("")}>Отмена</button></span>:<button className="icon-button danger" disabled={saving} title={'Удалить '+x} onClick={()=>setConfirmRemoveKey('vibration:'+x)}><Trash2 size={14}/></button>}</div>)}{!catalogs.vibrationBrands.length&&<Empty text="Добавьте первую марку виброизоляции"/>}</div></div></>:<>
{workspace!=='import'&&<section className="panel catalog-category-panel">
  <PanelTitle title="Категория оборудования" icon={Package}/>
  <label className="catalog-category-mobile"><span>Выберите категорию</span><select aria-label="Категория оборудования" value={category} disabled={saving} onChange={e=>selectCategory(e.target.value as CatalogCategory)}>{CATALOG_CATEGORIES.map(x=><option key={x.value} value={x.value}>{x.label}</option>)}</select></label>
  <div className="catalog-category-tabs">{CATALOG_CATEGORIES.map(x=><button type="button" key={x.value} disabled={saving} aria-pressed={category===x.value} className={'secondary-button compact '+(category===x.value?'active':'')} onClick={()=>selectCategory(x.value)}>{x.label}</button>)}</div>
 </section>}
 {workspace==='manage'&&<section className="panel catalog-merge" aria-label="Объединение марок">
  <PanelTitle title="Объединить марки" icon={Layers}/>
  <p className="settings-help">Модели перейдут к выбранной марке. История и идентификаторы сохранятся; совпадающие модели будут архивированы.</p>
  <div className="catalog-add-row">
   <label>Исходная марка<select disabled={saving} value={mergeSource} onChange={e=>{setMergeSource(e.target.value);setMergePreview(null)}}><option value="">Выберите марку</option>{selectBrands.filter((b:any)=>b.isActive!==false).map((b:any)=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
   <label>Оставить название<select disabled={saving} value={mergeTarget} onChange={e=>{setMergeTarget(e.target.value);setMergePreview(null)}}><option value="">Выберите марку</option>{selectBrands.filter((b:any)=>b.isActive!==false&&b.id!==mergeSource).map((b:any)=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
   <label>Область<select disabled={saving} value={mergeScope} onChange={e=>{setMergeScope(e.target.value);setMergePreview(null)}}><option value="CATEGORY">Эта категория</option><option value="ALL">Все категории</option></select></label>
   <button type="button" className="secondary-button compact" disabled={saving||!mergeSource||!mergeTarget||mergeSource===mergeTarget} onClick={async()=>{setSaving(true);setError('');setMergePreview(null);try{const input={sourceId:mergeSource,targetId:mergeTarget,scope:mergeScope==='ALL'?'ALL':category};const result=await previewComponentBrandMerge(input);setMergePreview({...result,input})}catch(e){setError(e instanceof Error?e.message:'Не удалось подготовить объединение')}finally{setSaving(false)}}}>Предпросмотр</button>
  </div>
  {mergePreview&&<div className="catalog-import-preview" aria-live="polite"><h3>Предпросмотр объединения</h3><p>Марок: {mergePreview.brands}, моделей: {mergePreview.models}, совпадений: {mergePreview.collisions}.</p><ul>{mergePreview.moved.map((m:any)=><li key={m.id}>{m.category} · {m.model}{m.collision?' — совпадение, будет архивирована':''}</li>)}</ul><button type="button" className="danger-button compact" disabled={saving} onClick={async()=>{setSaving(true);setError('');try{await mergeComponentBrands({...mergePreview.input,revision:mergePreview.revision});setMergePreview(null);setMergeSource('');setMergeTarget('');await load();setNotice('Марки объединены. История сохранена.')}catch(e){setError(e instanceof Error?e.message:'Не удалось объединить марки');setMergePreview(null)}finally{setSaving(false)}}}>Подтвердить объединение</button><button type="button" className="secondary-button compact" disabled={saving} onClick={()=>setMergePreview(null)}>Отмена</button></div>}
 </section>}
 {workspace==='manage'&&<section className="panel catalog-bulk-panel" aria-label="Массовое включение комплектующих">
  <PanelTitle title="Доступность справочника" icon={CheckCircle2}/>
  <p className="settings-help">«Включить все» активирует отключённые марки и модели за одно сохранение. Удалённые (архивные) записи остаются в архиве и восстанавливаются отдельно.</p>
  <div className="catalog-bulk-actions">
   <button type="button" className="secondary-button compact" disabled={saving||categoryCounts.total===0} onClick={()=>setConfirmBulkScope(category)}>Включить все в категории · {categoryCounts.total}</button>
   <button type="button" className="secondary-button compact" disabled={saving||allCounts.total===0} onClick={()=>setConfirmBulkScope('ALL')}>Включить все во всём справочнике · {allCounts.total}</button>
  </div>
  {confirmBulkScope&&<div className="catalog-inline-confirm" role="group" aria-label="Подтверждение массового включения">
   <span>{confirmBulkScope==='ALL'?'Весь справочник':CATALOG_CATEGORIES.find(x=>x.value===confirmBulkScope)?.label}: включить {activationCounts(componentCatalog,confirmBulkScope).brands} марок и {activationCounts(componentCatalog,confirmBulkScope).models} моделей?</span>
   <button type="button" className="primary-button compact" disabled={saving} onClick={()=>void activateAll(confirmBulkScope)}>Подтвердить включение</button>
   <button type="button" className="secondary-button compact" disabled={saving} onClick={()=>setConfirmBulkScope(null)}>Отмена</button>
  </div>}
 </section>}
 {workspace==='browse'&&<div className="toolbar catalog-filter-bar">
  <div className="search-box"><Search size={15}/><input value={query} aria-label="Поиск по брендам и моделям" onChange={e=>{setQuery(e.target.value);setModelBrand('');}} placeholder="Поиск марки или модели"/></div>
  <CollapsibleFilters activeCount={Number(activityFilter!=='ALL')}><label className="catalog-filter-label">Статус
   <select value={activityFilter} onChange={e=>{setActivityFilter(e.target.value as typeof activityFilter);}} aria-label="Статус записей справочника">
    <option value="ALL">Все записи</option><option value="ENABLED">Включены</option><option value="DISABLED">Отключены</option><option value="ARCHIVED">Удалённые (архив)</option>
   </select>
  </label></CollapsibleFilters>
  {(query||activityFilter!=='ALL'||lifecycleFilter!=='ALL'||modelBrand)&&<button type="button" className="secondary-button compact catalog-filter-reset" aria-label="Сбросить фильтры комплектующих" onClick={()=>{setQuery('');setActivityFilter('ALL');setLifecycleFilter('ALL');setModelBrand('');}}>Сбросить фильтры</button>}
 </div>}
 {workspace==='browse'&&<CatalogWorkspace selection={modelBrand} resetKey={category}>
  <section className="panel">
   <PanelTitle title={'Марки · '+brands.length} icon={Layers}/>
   <form className="catalog-add-row" onSubmit={e=>{e.preventDefault();void addComponentBrand()}}>
    <input value={brand} onChange={e=>setBrand(e.target.value)} placeholder="Новая марка" aria-label="Новая марка комплектующих" required maxLength={100}/>
    <button type="submit" className="primary-button compact" disabled={saving||!brand.trim()}><Plus size={15}/>Добавить</button>
   </form>
   <div className="catalog-list">{brands.map((x:any)=>
    <div className={'catalog-list-row catalog-manage-row '+(modelBrand===x.name?'selected':'')} key={x.id}>
     {editor?.kind==='brand'&&editor.id===x.id?
      <form className="catalog-inline-editor" onSubmit={e=>{e.preventDefault();void saveEditor()}}>
       <label>Название марки<input autoFocus value={editor.value} onChange={e=>setEditor({...editor,value:e.target.value})} maxLength={100}/></label>
       <div className="catalog-row-actions"><button type="submit" className="primary-button compact" disabled={saving||!editor.value.trim()}>Сохранить</button><button type="button" className="secondary-button compact" disabled={saving} onClick={()=>setEditor(null)}>Отмена</button></div>
      </form>:
      <>
       <button type="button" className="catalog-list-select" onClick={()=>{setModelBrand(x.name);}} aria-pressed={modelBrand===x.name}>
        <strong>{x.name}</strong>
        <small>{x.isArchived?'Удалена (архив)':x.isActive===false?'Отключена':'Включена'} · {catalogs.componentModels.filter((m:any)=>m.category===category&&m.brand===x.name&&m.isActive!==false&&!m.isArchived).length} активных моделей</small>
       </button>
       <div className="catalog-row-actions">
        <button type="button" className="secondary-button compact" disabled={saving||!!x.mergedIntoId} title={x.mergedIntoId?'Объединённая марка сохраняется для истории':'Изменить марку'} onClick={()=>setEditor({kind:'brand',id:x.id,value:x.name,brand:x.name})}><Pencil size={13}/>Редактировать</button>
        <button type="button" className="secondary-button compact" disabled={saving||!!x.mergedIntoId} onClick={()=>void toggleComponentBrand(x)}>{x.isArchived?'Восстановить':x.isActive===false?'Включить марку':'Отключить марку'}</button>
        {confirmRemoveKey==='brand:'+x.id?
         <div className="catalog-inline-confirm" role="group"><span>Убрать марку и её модели из выбора? История сохранится.</span><button type="button" className="danger-button compact" disabled={saving} onClick={()=>void deleteCatalogEntry('brand',x.id)}>Подтвердить</button><button type="button" className="secondary-button compact" onClick={()=>setConfirmRemoveKey('')}>Отмена</button></div>:
         !x.isArchived&&<button type="button" className="danger-button compact" disabled={saving} onClick={()=>setConfirmRemoveKey('brand:'+x.id)}><Trash2 size={13}/>Удалить</button>}
       </div>
      </>}
    </div>)}
    {!brands.length&&<Empty text={query||activityFilter!=='ALL'?'Марки по фильтру не найдены':'В этой категории пока нет марок'}/>}
   </div>
  </section>
  <section className="panel">
   <PanelTitle title={'Модели · '+models.length} icon={Package}/>
   <p className="settings-help">{modelBrand?'Выбрана марка: '+modelBrand:'Выберите марку слева для добавления модели или просматривайте все модели.'} Удаление сохраняет ID и историю конфигураций.</p>
   <form className="catalog-add-row" onSubmit={e=>{e.preventDefault();void addComponentModel()}}>
    <SearchableSelect ariaLabel="Марка новой модели" value={modelBrand} onChange={(value:string)=>{setModelBrand(value);}} options={selectBrands.map((x:any)=>({id:x.name,label:x.name}))} required placeholder="Найти марку"/>
    <input aria-label="Название новой модели" value={model} onChange={e=>setModel(e.target.value)} placeholder="Модель / серия" maxLength={160} required/>
    <button type="submit" className="primary-button compact" disabled={saving||!modelBrand||!model.trim()}><Plus size={15}/>Добавить</button>
   </form>
   <CollapsibleFilters activeCount={Number(lifecycleFilter!=='ALL')+Number(Boolean(modelBrand))} className="usd-catalog-lifecycle-drawer" label="Фильтры моделей"><div className="catalog-category-tabs catalog-model-filters">
    <button type="button" className={'secondary-button compact '+(lifecycleFilter==='ALL'?'active':'')} onClick={()=>setLifecycleFilter('ALL')}>Все</button>
    <button type="button" className={'secondary-button compact '+(lifecycleFilter==='ACTIVE'?'active':'')} onClick={()=>setLifecycleFilter('ACTIVE')}>Актуальные</button>
    <button type="button" className={'secondary-button compact '+(lifecycleFilter==='DISCONTINUED'?'active':'')} onClick={()=>setLifecycleFilter('DISCONTINUED')}>Снятые с производства</button>
    {modelBrand&&<button type="button" className="secondary-button compact" onClick={()=>setModelBrand('')}>Все марки</button>}
   </div></CollapsibleFilters>
   <div className="catalog-list">{visibleModels.map((x:any)=>
    <div className="catalog-list-row catalog-manage-row" key={x.id}>
     {editor?.kind==='model'&&editor.id===x.id?
      <form className="catalog-inline-editor" onSubmit={e=>{e.preventDefault();void saveEditor()}}>
       <label>Модель<input autoFocus value={editor.value} onChange={e=>setEditor({...editor,value:e.target.value})} maxLength={160}/></label>
       <label>Марка<select value={editor.brand} onChange={e=>setEditor({...editor,brand:e.target.value})}>{selectBrands.map((b:any)=><option key={b.id} value={b.name}>{b.name}</option>)}</select></label>
       {editor.evidence&&<details className="public-equipment-evidence-editor"><summary>Публичные характеристики и источник</summary>
        <label>Ссылка на источник<input type="url" maxLength={600} value={editor.evidence.url} onChange={event=>patchEvidence('url',event.target.value)} placeholder="https://"/></label>
        <label>Дата проверки<input type="date" value={editor.evidence.checkedOn} onChange={event=>patchEvidence('checkedOn',event.target.value)}/></label>
        <label>Характеристики<textarea rows={4} maxLength={5500} value={editor.evidence.specs}
         placeholder={'Диаметр: 12 дюймов'} onChange={event=>patchEvidence('specs',event.target.value)}/></label>
        <small>Одна строка на параметр: «Название: значение». Без источника характеристики не показываются.</small>
       </details>}
       <div className="catalog-row-actions"><button type="submit" className="primary-button compact" disabled={saving||!editor.value.trim()}>Сохранить</button><button type="button" className="secondary-button compact" disabled={saving} onClick={()=>setEditor(null)}>Отмена</button></div>
      </form>:
      <>
       <div className="catalog-model-label">
        <strong>{x.model}</strong>
        <small>{x.brand} · {x.evidence?.url?'есть источник · ':''}{x.isArchived?'Удалена (архив)':x.isActive===false?'Отключена':'Включена'} · {(x.lifecycle??'UNKNOWN')==='DISCONTINUED'?'снята с производства':(x.lifecycle??'UNKNOWN')==='ACTIVE'?'актуальная':'статус не проверен'}</small>
       </div>
       <div className="catalog-row-actions">
        <button type="button" className="secondary-button compact" disabled={saving||!!x.mergedIntoId} title={x.mergedIntoId?'Объединённая модель сохраняется для истории':'Изменить модель'} onClick={()=>editModelEvidence(x)}><Pencil size={13}/>Редактировать</button>
        <button type="button" className="secondary-button compact" disabled={saving||!!x.mergedIntoId} onClick={()=>void applyCatalogAction(c=>({...c,componentModels:c.componentModels.map(m=>m.id===x.id?{...m,lifecycle:m.lifecycle==='DISCONTINUED'?'ACTIVE':'DISCONTINUED'}:m)}),'Статус актуальности обновлён')}>{x.lifecycle==='DISCONTINUED'?'Вернуть в актуальные':'Снята с производства'}</button>
        <button type="button" className="secondary-button compact" disabled={saving||!!x.mergedIntoId} onClick={()=>void toggleComponentModel(x)}>{x.isArchived?'Восстановить':x.isActive===false?'Включить модель':'Отключить модель'}</button>
        {confirmRemoveKey==='model:'+x.id?
         <div className="catalog-inline-confirm" role="group"><span>Убрать модель из выбора? История сохранится.</span><button type="button" className="danger-button compact" disabled={saving} onClick={()=>void deleteCatalogEntry('model',x.id)}>Подтвердить</button><button type="button" className="secondary-button compact" onClick={()=>setConfirmRemoveKey('')}>Отмена</button></div>:
         !x.isArchived&&<button type="button" className="danger-button compact" disabled={saving} onClick={()=>setConfirmRemoveKey('model:'+x.id)}><Trash2 size={13}/>Удалить</button>}
       </div>
      </>}
    </div>)}
    {!models.length&&<Empty text="Нет моделей по выбранному фильтру"/>}
   </div>
   <AdminLoadMore label="моделей комплектующих" total={models.length} shown={visibleModels.length} onMore={modelList.showMore}/>
  </section>
 </CatalogWorkspace>}
 </>)}
 {!vibration&&tab==='catalog'&&workspace==='manage'&&<section className="panel" aria-label="Типы аккумуляторов">
  <PanelTitle title={'Типы аккумуляторов · '+(catalogs.batteryTypes??[]).length} icon={Layers}/>
  <p className="settings-help">Химия и конструкция — разные свойства. AGM, GEL и EFB относятся к свинцово-кислотным аккумуляторам. Не удаляйте используемый тип: отключите его для новых конфигураций.</p>
  <form className="catalog-add-row" onSubmit={e=>{e.preventDefault();void addBatteryType()}}>
   <input aria-label="Код типа аккумулятора" value={batteryCode} onChange={e=>setBatteryCode(e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g,''))} maxLength={32} placeholder="Код (например, LTO)" required/>
   <input aria-label="Название типа аккумулятора" value={batteryName} onChange={e=>setBatteryName(e.target.value)} maxLength={100} placeholder="Название типа" required/>
   <select aria-label="Химия нового аккумулятора" value={batteryChemistry} onChange={e=>{const v=e.target.value;setBatteryChemistry(v);setBatteryConstruction(v==='LEAD_ACID'?'AGM':'CELLS')}}><option value="LTO">LTO</option><option value="LFP">LiFePO4 / LFP</option><option value="NMC">NMC</option><option value="LEAD_ACID">Свинцово-кислотный</option></select>
   <select aria-label="Конструкция нового аккумулятора" value={batteryConstruction} onChange={e=>setBatteryConstruction(e.target.value)}>{(batteryChemistry==='LEAD_ACID'?['AGM','GEL','FLOODED','EFB']:['CELLS']).map(x=><option key={x} value={x}>{x}</option>)}</select>
   <button type="submit" className="primary-button compact" disabled={saving||!batteryCode.trim()||!batteryName.trim()}><Plus size={15}/>Добавить</button>
  </form>
  <div className="catalog-list">{(catalogs.batteryTypes??[]).map((item:any)=>{
   const draft=batteryDrafts[item.code]??{name:item.name,chemistry:item.chemistry,construction:item.construction};
   return <div className="catalog-list-row battery-catalog-row" key={item.code}>
    <div className="catalog-model-label"><strong>{item.code}</strong><small>{item.isActive===false?'Отключён':'Доступен'} · {draft.chemistry} / {draft.construction}</small></div>
    <input aria-label={'Название '+item.code} value={draft.name} maxLength={100} onChange={e=>setBatteryDrafts(s=>({...s,[item.code]:{...draft,name:e.target.value}}))}/>
    <select aria-label={'Химия '+item.code} value={draft.chemistry} onChange={e=>{const chemistry=e.target.value;setBatteryDrafts(s=>({...s,[item.code]:{...draft,chemistry,construction:chemistry==='LEAD_ACID'?'AGM':'CELLS'}}))}}><option value="LTO">LTO</option><option value="LFP">LFP</option><option value="NMC">NMC</option><option value="LEAD_ACID">Свинцово-кислотный</option></select>
    <select aria-label={'Конструкция '+item.code} value={draft.construction} onChange={e=>setBatteryDrafts(s=>({...s,[item.code]:{...draft,construction:e.target.value}}))}>{(draft.chemistry==='LEAD_ACID'?['AGM','GEL','FLOODED','EFB']:['CELLS']).map(x=><option key={x} value={x}>{x}</option>)}</select>
    <button className="secondary-button compact" disabled={saving||!draft.name.trim()} onClick={()=>void saveBatteryType(item)}>Сохранить</button>
    <button className="secondary-button compact" disabled={saving} onClick={()=>void saveCatalogs({...catalogs,batteryTypes:catalogs.batteryTypes.map((x:any)=>x.code===item.code?{...x,isActive:x.isActive===false}:x)})}>{item.isActive===false?'Включить':'Отключить'}</button>
   </div>;
  })}</div>
 </section>}
 </PageFrame>
}

export default CatalogPage;
