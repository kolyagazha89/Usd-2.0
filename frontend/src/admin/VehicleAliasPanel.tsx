import {useMemo,useState} from 'react';
import {AudioLines,Search,Save,RotateCcw} from 'lucide-react';
import {SearchableSelect} from './FormComponents';
import {aliasesForVehicle,aliasKey,defaultVehicleAliases,parseVehicleAliasInput,saveVehicleAliases} from './vehicle-aliases';
import type {VehicleCatalog,VehicleOverrides} from './vehicle-catalog-management';
import './vehicle-aliases.css';

type Kind='brand'|'model';
type Edit={kind:Kind;id:string;original:string[];value:string};
export default function VehicleAliasPanel({catalog,saving,mutate}:{catalog:VehicleCatalog;saving:boolean;mutate:(apply:(catalog:VehicleCatalog,overrides:VehicleOverrides)=>VehicleOverrides,message:string)=>Promise<boolean>}){
 const [kind,setKind]=useState<Kind>('brand'),[brandId,setBrandId]=useState(''),[modelId,setModelId]=useState('');
 const [edit,setEdit]=useState<Edit|null>(null),[search,setSearch]=useState(''),[page,setPage]=useState(1);
 const activeBrands=useMemo(()=>catalog.brands.filter(b=>b.isActive&&!b.isArchived),[catalog]);
 const names=useMemo(()=>new Map(activeBrands.map(b=>[b.id,b.name])),[activeBrands]);
 const activeModels=useMemo(()=>catalog.models.filter(m=>m.isActive&&!m.isArchived&&names.has(m.brandId)),[catalog,names]);
 const entries=useMemo(()=>[
  ...activeBrands.map(row=>({kind:'brand' as const,id:row.id,brandId:row.id,name:row.name,aliases:aliasesForVehicle('brand',row),custom:row.aliases!==undefined})),
  ...activeModels.map(row=>({kind:'model' as const,id:row.id,brandId:row.brandId,name:(names.get(row.brandId)??'')+' · '+row.name,aliases:aliasesForVehicle('model',row),custom:row.aliases!==undefined})),
 ],[activeBrands,activeModels,names]);
 const populated=entries.filter(row=>row.aliases.length||row.custom);
 const filtered=populated.filter(row=>row.kind===kind&&(!aliasKey(search)||[row.name,...row.aliases].some(value=>aliasKey(value).includes(aliasKey(search)))));
 const pageCount=Math.max(1,Math.ceil(filtered.length/12)),currentPage=Math.min(page,pageCount);
 const visible=filtered.slice((currentPage-1)*12,currentPage*12);
 const selected=entries.find(row=>row.kind===kind&&row.id===(kind==='brand'?brandId:modelId));
 const open=(row:typeof entries[number])=>{
  setKind(row.kind);setBrandId(row.brandId);setModelId(row.kind==='model'?row.id:'');
  setEdit({kind:row.kind,id:row.id,original:row.aliases,value:row.aliases.join('\n')});
 };
 const chooseBrand=(id:string)=>{
  setBrandId(id);setModelId('');setEdit(null);
  if(kind==='brand'){const row=entries.find(row=>row.kind==='brand'&&row.id===id);if(row)open(row)}
 };
 const chooseModel=(id:string)=>{
  setModelId(id);const row=entries.find(row=>row.kind==='model'&&row.id===id);if(row)open(row);else setEdit(null);
 };
 const save=async()=>{
  if(!edit||saving)return;
  const draft=edit,aliases=parseVehicleAliasInput(draft.value);
  const ok=await mutate((fresh,current)=>{
   const row=draft.kind==='brand'?fresh.brands.find(b=>b.id===draft.id):fresh.models.find(m=>m.id===draft.id);
   if(!row||JSON.stringify(aliasesForVehicle(draft.kind,row))!==JSON.stringify(draft.original))
    throw new Error('Сокращения изменились. Выберите запись заново и повторите сохранение.');
   return saveVehicleAliases(fresh,current,draft.kind,draft.id,aliases);
  },'Сокращения сохранены. Экспресс-регистрация использует обновлённый справочник.');
  if(ok)setEdit({...draft,original:aliases,value:aliases.join('\n')});
 };
 const switchKind=(next:Kind)=>{setKind(next);setBrandId('');setModelId('');setEdit(null);setPage(1)};
 return <section className="panel vehicle-alias-panel" aria-label="Справочник разговорных названий">
  <header className="vehicle-alias-header"><span className="vehicle-alias-icon"><AudioLines size={22}/></span><div><h2>Разговорные названия</h2><p className="settings-help">Для голосовой и быстрой текстовой регистрации. Официальные марки и модели остаются неизменными.</p></div></header>
  <div className="vehicle-alias-metrics"><span><strong>{populated.filter(r=>r.kind==='brand').length}</strong> марок</span><span><strong>{populated.filter(r=>r.kind==='model').length}</strong> моделей</span><span><strong>{entries.reduce((sum,row)=>sum+row.aliases.length,0)}</strong> сокращений</span></div>
  <div className="vehicle-alias-switch" role="group" aria-label="Вид сокращений">
   <button type="button" className={kind==='brand'?'primary-button compact':'secondary-button compact'} aria-pressed={kind==='brand'} disabled={saving} onClick={()=>switchKind('brand')}>Марки</button>
   <button type="button" className={kind==='model'?'primary-button compact':'secondary-button compact'} aria-pressed={kind==='model'} disabled={saving} onClick={()=>switchKind('model')}>Модели</button>
  </div>
  <fieldset className="vehicle-alias-editor" disabled={saving}>
   <legend>Редактирование сокращений</legend>
   <label>Марка<SearchableSelect value={brandId} options={activeBrands.map(b=>({id:b.id,label:b.name}))} onChange={chooseBrand} ariaLabel="Марка для сокращений" placeholder="Найдите марку…"/></label>
   {kind==='model'&&brandId&&<label>Модель<SearchableSelect value={modelId} options={activeModels.filter(m=>m.brandId===brandId).map(m=>({id:m.id,label:m.name}))} onChange={chooseModel} ariaLabel="Модель для сокращений" placeholder="Найдите модель…"/></label>}
   {selected&&edit?.id===selected.id?<form className="vehicle-alias-form" onSubmit={event=>{event.preventDefault();void save()}}>
    <div className="vehicle-alias-target"><strong>{selected.name}</strong><small>{selected.custom?'Пользовательские настройки':'Базовый словарь USD'}</small></div>
    <label>Варианты названия<textarea aria-label="Сокращения выбранной записи" rows={4} maxLength={2500} value={edit.value} placeholder={'бэха\nбумер\nбмв'} onChange={e=>setEdit({...edit,value:e.target.value})}/></label>
    <small className="settings-help">До 30 вариантов, через запятую или с новой строки. Пустой список отключает сокращения для записи.</small>
    <div className="vehicle-alias-actions"><button type="submit" className="primary-button compact" disabled={saving}><Save size={16}/>Сохранить</button><button type="button" className="secondary-button compact" onClick={()=>setEdit({...edit,value:defaultVehicleAliases(edit.kind,edit.id).join('\n')})}><RotateCcw size={15}/>Вернуть базовые</button></div>
   </form>:<p className="settings-help">Выберите {kind==='brand'?'марку':'марку и модель'} или строку из списка ниже.</p>}
  </fieldset>
  <div className="search-box"><Search size={16}/><input aria-label="Поиск сокращений" value={search} onChange={e=>{setSearch(e.target.value);setPage(1)}} placeholder="Найти по названию или сокращению…"/></div>
  <div className="vehicle-alias-list">{visible.map(row=><button type="button" key={row.kind+row.id} className="vehicle-alias-row" disabled={saving} onClick={()=>open(row)}>
   <div><strong>{row.name}</strong><small>{row.custom?'Свои настройки':'Базовый словарь'}</small></div>
   <div className="vehicle-alias-chips">{row.aliases.length?row.aliases.map((alias,i)=><span key={i}>{alias}</span>):<small>Сокращения отключены</small>}</div>
  </button>)}{!visible.length&&<p className="settings-help">Совпадений нет. Можно добавить сокращения в редакторе выше.</p>}</div>
  {pageCount>1&&<div className="list-pagination"><span>{currentPage} из {pageCount} · {filtered.length} записей</span><nav aria-label="Страницы сокращений"><button type="button" className="secondary-button compact" disabled={currentPage<=1} onClick={()=>setPage(currentPage-1)}>Назад</button><button type="button" className="secondary-button compact" disabled={currentPage>=pageCount} onClick={()=>setPage(currentPage+1)}>Дальше</button></nav></div>}
 </section>;
}
