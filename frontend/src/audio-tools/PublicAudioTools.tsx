import {useEffect,useRef,useState,type FormEvent} from 'react';
import {BookOpen,Calculator,Plus,Save,Trash2} from 'lucide-react';
import {apiGet,apiPatch,apiPost,listData} from '../api';
import {Button,EmptyState,Link} from '../public/PremiumUI';
import {calculationGuideTopic} from './equipment-calculation';
import {wikiPath,wikiTopics} from '../wiki/wiki-model';
import {vehicleWorkspacePath} from '../participant/garage-workspace-model';
import {audioDecimal,audioKey,descriptions,fields,orderedToolValues,readAudioSnapshot,savedToolLink,savedToolPath,supportedAudioFormula,toolKind,toolLink,toolOrder,tools,type CoilGroup,type SavedTool,type AudioCar,type SavedToolDetail,type ToolKind,type ToolResult,type Wiring} from './audio-tool-model';
import './audio-tools.css';
import '../public/equipment-toolkit-actions.css';

type Group=CoilGroup;
type Editing={saved:SavedToolDetail;carId:string;snapshot:NonNullable<ReturnType<typeof readAudioSnapshot>>;reload:()=>void;update:(saved:SavedToolDetail)=>void};
const carName=(car:AudioCar)=>[[car.brand,car.model].filter(Boolean).join(' '),car.registrationNumber].filter(Boolean).join(' · ');
const loadCars=async()=>listData<AudioCar>(await apiGet<unknown>('/participants/me/cars')).filter(car=>car.isActive!==false);
const newGroup=():Group=>({wiring:'series',coils:['4']});
const api='/audio-tools';
const toolError=(error:unknown,fallback:string)=>error instanceof Error&&!(error instanceof TypeError)&&error.name!=='AbortError'?error.message:fallback;
type Draft={values:Record<string,string>;groups:Group[];wiring:Wiring;result:ToolResult};
// The guest hand-off is scoped to the exact login destination, never another car
// or a generic calculator. Do not consume it before the owner check has passed.
const draftKey=(kind:ToolKind,carId?:string)=>'usd:audio-tools:guest:'+toolLink(kind,carId);
function readDraft(kind:ToolKind,accountId?:string,carId?:string):Draft|null{
 if(!accountId)return null;
 try{
  const raw=sessionStorage.getItem(draftKey(kind,carId));
  if(!raw||raw.length>12000)return null;
  const draft=JSON.parse(raw);
  const result=draft?.result;
  return result?.kind===kind&&result.formulaVersion===supportedAudioFormula&&result.values&&typeof result.values==='object'&&
   result.inputs&&typeof result.inputs==='object'&&draft.values&&Array.isArray(draft.groups)&&draft.groups.length<=16?draft:null;
 }catch{return null}
}

function WiringPicker({label,value,update}:{label:string;value:Wiring;update:(value:Wiring)=>void}){
 return <label>{label}<select aria-label={label} value={value} onChange={event=>update(event.target.value as Wiring)}>
  <option value="series">Последовательно</option><option value="parallel">Параллельно</option>
 </select></label>;
}
function PublicCalculator({kind,carId,accountId,editing,vehicle}:{kind:ToolKind;carId?:string;accountId?:string;editing?:Editing;vehicle?:AudioCar}){
 const [draft]=useState(()=>editing?{
  ...editing.snapshot,result:{kind,formulaVersion:editing.saved.formulaVersion,inputs:editing.saved.input,values:editing.saved.output,assumption:editing.saved.assumption},
 }:readDraft(kind,accountId,carId));
 const initial=kind==='impedance'?{}:Object.fromEntries(fields[kind].map(([key,,value])=>[key,value]));
 const [values,setValues]=useState<Record<string,string>>(draft?.values??initial),[groups,setGroups]=useState<Group[]>(draft?.groups??[{wiring:'parallel',coils:['4','4']}]);
 const [wiring,setWiring]=useState<Wiring>(draft?.wiring??'series'),[result,setResult]=useState<ToolResult|null>(draft?.result??null),[busy,setBusy]=useState(false);
 const [error,setError]=useState(''),[notice,setNotice]=useState(''),[title,setTitle]=useState<string>(editing?.saved.title??tools[kind].title),[selected,setSelected]=useState(carId??'');
 const revision=useRef(editing?.saved.revision);
 const [cars,setCars]=useState<AudioCar[]|null>(null),[carsError,setCarsError]=useState(false),[reloadCars,setReloadCars]=useState(0);
 const [saving,setSaving]=useState(false),[conflict,setConflict]=useState(false);
 const [targetClosed,setTargetClosed]=useState(false);
 const requestKey=useRef<string|null>(null);
 const hasResult=Boolean(result);
 const destination=vehicle??cars?.find(car=>car.id===selected);
 const [recalculated,setRecalculated]=useState(false);
 const previous=editing&&recalculated?orderedToolValues(kind,editing.saved.output).find(item=>item.main):undefined;
 const output=useRef<HTMLElement>(null),reveal=useRef(false);
 useEffect(()=>{
  if(!reveal.current||busy||!output.current)return;
  reveal.current=false;
  // Only an explicit calculation should move focus, never opening a saved result.
  // Leave the user alone if they already moved to a different part of the page.
  if(document.activeElement!==document.body&&!output.current.parentElement?.contains(document.activeElement))return;
  output.current.focus({preventScroll:true});
  output.current.scrollIntoView?.({block:'nearest',behavior:'instant'});
 },[busy,result,error]);
 const unchanged=editing&&!recalculated&&title.trim()===editing.saved.title;
 useEffect(()=>{if(!editing&&accountId&&draft){try{sessionStorage.removeItem(draftKey(kind,carId))}catch{/* Storage is optional. */}}},[accountId,carId,draft,editing,kind]);
 const rememberGuestDraft=()=>{
  if(!result)return;
  try{sessionStorage.setItem(draftKey(kind,carId),JSON.stringify({values,groups,wiring,result}))}catch{/* Storage is optional. */}
 };

 useEffect(()=>{
  if(!accountId||!hasResult||editing||carId)return;
  let active=true;setCarsError(false);
  loadCars().then(options=>{
   if(!active)return;
   setCars(options);
   setSelected(value=>value||(options.length===1?options[0].id:''));
  },()=>{if(active)setCarsError(true)});
  return()=>{active=false};
 },[accountId,carId,editing,hasResult,reloadCars]);
 const clear=()=>{setResult(null);setCars(null);setNotice('');setError('');requestKey.current=null};
 const updateGroup=(index:number,group:Group)=>{setGroups(values=>values.map((entry,i)=>i===index?group:entry));clear()};
 async function run(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(busy||saving||targetClosed)return;
  setBusy(true);setError('');setNotice('');
  try{
   const inputs=kind==='impedance'?{wiring,groups:groups.map((group,i)=>({wiring:group.wiring,coils:group.coils.map((value,j)=>
    audioDecimal(value,'Группа '+(i+1)+', катушка '+(j+1)))}))}:
    Object.fromEntries(fields[kind].map(([key,label])=>[key,audioDecimal(values[key],label)]));
   const response=await apiPost<ToolResult>(api+'/calculate',{kind,inputs});
   // A JSONB round trip reorders object properties. Compare normalized snapshots,
   // so re-entering the same figures (12.50 or 12,5) isn't an unsaved change.
   setResult(response);
   setRecalculated(Boolean(editing&&JSON.stringify(readAudioSnapshot(kind,response.inputs))!==JSON.stringify(editing.snapshot)));
   requestKey.current=null;
  }catch(e){setResult(null);setError(toolError(e,'Не удалось получить результат. Повторите расчёт.'))}
  finally{reveal.current=true;setBusy(false)}
 }
 async function save(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(!result||!title.trim()||busy||saving||conflict||notice||unchanged||targetClosed)return;
  setSaving(true);setError('');setNotice('');
  try{
   if(editing){
    const updated=await apiPatch<SavedToolDetail>(savedToolPath(editing.carId,editing.saved.id),{
     kind:result.kind,inputs:result.inputs,title:title.trim(),revision:revision.current,
    });
    if(updated.id!==editing.saved.id||(updated.car&&updated.car.id!==editing.carId))throw new Error('Не удалось подтвердить сохранение для этой машины.');
    revision.current=updated.revision;
    setRecalculated(false);
    editing.update(updated);
    setTitle(updated.title);
    setResult({kind:updated.kind,formulaVersion:updated.formulaVersion,inputs:updated.input,values:updated.output,assumption:updated.assumption});
    setNotice('Изменения расчёта сохранены.');
    return;
   }
   if(!accountId||!destination||(carId&&destination.id!==carId))return;
   requestKey.current??=crypto.randomUUID();
   await apiPost<SavedTool>(api+'/cars/'+encodeURIComponent(destination.id)+'/saved',{
    kind:result.kind,inputs:result.inputs,title:title.trim(),requestKey:requestKey.current,
   });
   setNotice('Расчёт сохранён в гараже.');
  }catch(e){
   const status=e&&typeof e==='object'&&'status' in e?e.status:undefined;
   if(editing&&status===409)setConflict(true);
   if(carId&&(status===403||status===404))setTargetClosed(true);
   setError(toolError(e,'Ответ не получен. Повторите сохранение.'));
  }
  finally{setSaving(false)}
 }
 return <div className="usd-tool-workspace" data-kind={kind}>
  <form className="usd-tool-form" onSubmit={event=>void run(event)} aria-label={tools[kind].title}>
   <fieldset disabled={busy||saving||targetClosed}>
    {editing?<h3>Параметры{editing.saved.title!==tools[kind].title?' · '+tools[kind].title.toLocaleLowerCase('ru'):''}</h3>
     :<><h2>{tools[kind].title}</h2><p>{tools[kind].summary}</p></>}
    {kind==='impedance'?<>
     <WiringPicker label="Соединение групп" value={wiring} update={next=>{setWiring(next);clear()}}/>
     <div className="usd-tool-groups">{groups.map((group,i)=><fieldset className="usd-tool-group" key={i}>
      <legend>Группа {i+1}</legend>
      <WiringPicker label={'Соединение катушек в группе '+(i+1)} value={group.wiring} update={next=>updateGroup(i,{...group,wiring:next})}/>
      <div className="usd-tool-form-grid">{group.coils.map((value,j)=><div className="usd-tool-coil" key={j}>
       <label>Катушка {j+1}, Ом<input required inputMode="decimal" maxLength={9}
        aria-label={'Группа '+(i+1)+', катушка '+(j+1)+', Ом'} value={value} onChange={event=>updateGroup(i,{...group,coils:group.coils.map((item,k)=>k===j?event.target.value:item)})}/></label>
       {group.coils.length>1&&<button type="button" className="u-btn u-quiet" aria-label={'Убрать катушку '+(j+1)+' из группы '+(i+1)}
        onClick={()=>updateGroup(i,{...group,coils:group.coils.filter((_,k)=>j!==k)})}><Trash2 size={16} aria-hidden/></button>}
      </div>)}</div>
      <div className="u-actions"><button type="button" className="u-btn u-quiet" disabled={group.coils.length>=8}
       onClick={()=>updateGroup(i,{...group,coils:[...group.coils,'4']})}><Plus size={16} aria-hidden/> Катушка</button>
       {groups.length>1&&<button type="button" className="u-btn u-quiet" onClick={()=>{setGroups(items=>items.filter((_,j)=>i!==j));clear()}}>Убрать группу</button>}</div>
     </fieldset>)}</div>
     <button type="button" className="u-btn u-quiet" disabled={groups.length>=16} onClick={()=>{setGroups(items=>[...items,newGroup()]);clear()}}>
      <Plus size={16} aria-hidden/> Добавить группу
     </button>
    </>:<div className="usd-tool-form-grid">{fields[kind].map(([key,label])=><label key={key}>{label}<input required inputMode="decimal" maxLength={12}
     value={values[key]??''} onChange={event=>{setValues(state=>({...state,[key]:event.target.value}));clear()}}/></label>)}</div>}
    <button type="submit" className={'u-btn '+(result?'u-quiet':'u-primary')}><Calculator size={18} aria-hidden/>{busy?'Считаем…':'Рассчитать'}</button>
   </fieldset>
  </form>
  <section className="usd-tool-result" ref={output} tabIndex={-1} aria-label="Результат расчёта">
   {editing?<h3>{recalculated?'После пересчёта':'Результат расчёта'}</h3>:<h2>Результат расчёта</h2>}
   {error&&<p role="alert">{error}</p>}
   {targetClosed&&<Button to="/participant?tab=cars" quiet>Вернуться в гараж</Button>}
   {editing&&conflict&&<div className="u-actions"><button type="button" className="u-btn u-quiet" onClick={editing.reload}>Открыть сохранённую версию без моих правок</button></div>}
   {result?<><dl className="usd-tool-values" aria-live="polite">{orderedToolValues(kind,result.values).map(value=><div key={value.key} data-main={value.main||undefined}>
    <dt>{value.label}{value.main&&previous&&previous.value!==value.value&&<small>Было: {previous.value}</small>}</dt><dd>{value.value}</dd>
   </div>)}</dl>
    {targetClosed?null:editing?<form className="usd-tool-save" onSubmit={event=>void save(event)} aria-label="Изменение расчёта">
      <label>Название расчёта<input value={title} onChange={event=>{setTitle(event.target.value);setNotice('')}} required maxLength={120} disabled={saving}/></label>
      <button type="submit" className="u-btn u-primary" disabled={busy||saving||conflict||unchanged||!title.trim()||Boolean(notice)}><Save size={17} aria-hidden/>
       {saving?'Сохраняем…':'Сохранить изменения'}</button>
      {notice&&<p role="status">{notice} <Link className="u-text-link" to={vehicleWorkspacePath(editing.carId,'calculations')}>Вернуться к расчётам в гараже</Link></p>}
     </form>:!accountId?<Link className="u-btn u-quiet" to={'/login?next='+encodeURIComponent(toolLink(kind,carId))} onClick={rememberGuestDraft}>Войти, чтобы сохранить</Link>:
     carsError?<p role="alert">Не удалось загрузить гараж. <button type="button" className="u-btn u-quiet" onClick={()=>setReloadCars(n=>n+1)}>Повторить</button></p>:
     !vehicle&&!cars?<p role="status">Загружаем ваш гараж…</p>:
     !vehicle&&!cars?.length?<Link className="u-btn u-quiet" to="/participant/car/new">Добавить машину для сохранения</Link>:
     <form className="usd-tool-save" onSubmit={event=>void save(event)} aria-label="Сохранение расчёта">
      {vehicle?<p className="usd-tool-vehicle">{carName(vehicle)}</p>:<label>Автомобиль<select value={destination?.id??''} onChange={event=>{setSelected(event.target.value);requestKey.current=null;setNotice('')}} required disabled={saving}>
       <option value="">Выберите автомобиль</option>
       {cars?.map(car=><option key={car.id} value={car.id}>{carName(car)}</option>)}
      </select></label>}
      <label>Название расчёта<input value={title} onChange={event=>{setTitle(event.target.value);requestKey.current=null;setNotice('')}}
       required maxLength={120} disabled={saving}/></label>
      <button type="submit" className="u-btn u-primary" disabled={busy||saving||!destination||!title.trim()||Boolean(notice)}><Save size={17} aria-hidden/>
       {saving?'Сохраняем…':'Сохранить в гараже'}</button>
      {notice&&<p role="status">{notice} <Link className="u-text-link" to={vehicleWorkspacePath(selected,'calculations')}>Открыть расчёты в гараже</Link></p>}
     </form>}
   </>:!error&&<p>{editing?'Нажмите «Рассчитать», затем сохраните изменения.':'Заполните параметры и нажмите «Рассчитать».'}</p>}
   <p className="usd-tool-assumption">{descriptions[kind]}
    {tools[kind].source&&<> <a className="u-text-link" href={tools[kind].source!} rel="noopener noreferrer" target="_blank">Откуда формула</a></>}
   </p>
  </section>
 </div>;
}

function OpenSavedCalculation({carId,id,kind,accountId}:{carId:string;id:string;kind:ToolKind;accountId?:string}){
 const [saved,setSaved]=useState<SavedToolDetail|null>(null),[error,setError]=useState(''),[attempt,retry]=useState(0);
 useEffect(()=>{
  if(!accountId)return;
  let active=true;
  apiGet<SavedToolDetail>(savedToolPath(carId,id)).then(value=>{
   if(!active)return;
   if(value.id!==id||(value.car&&value.car.id!==carId)){setError('Расчёт недоступен для этой машины.');return}
   setSaved(value);
  },failure=>{if(active)setError(toolError(failure,'Не удалось загрузить расчёт. Повторите попытку.'));});
  return()=>{active=false;};
 },[accountId,attempt,carId,id]);
 const back=vehicleWorkspacePath(carId,'calculations');
 if(!accountId)return <EmptyState title="Войдите, чтобы открыть свой расчёт"
  action={<Button to={'/login?next='+encodeURIComponent(savedToolLink(kind,carId,id))}>Войти в USD</Button>}>Этот расчёт виден только владельцу машины.</EmptyState>;
 if(error)return <section className="u-panel" aria-label="Сохранённый расчёт">
  <h2>Не удалось открыть расчёт</h2><p role="alert">{error}</p><div className="u-actions">
   <button type="button" className="u-btn u-quiet" onClick={()=>{setError('');retry(value=>value+1)}}>Повторить</button>
   <Button to={back} quiet>К расчётам в гараже</Button>
  </div>
 </section>;
 if(!saved)return <p role="status">Загружаем сохранённый расчёт…</p>;
 const savedKind=toolKind(saved.kind),supportedKind=savedKind===saved.kind;
 const snapshot=supportedKind?readAudioSnapshot(savedKind,saved.input):null;
 return <section className="p-section usd-tool-page" aria-label="Сохранённый расчёт">
  <header className="usd-tool-context">
   <Link className="u-back" to={back}>К расчётам в гараже</Link>
   {saved.car&&<span className="usd-tool-vehicle">{carName(saved.car)}</span>}
  </header>
  <h2 className="usd-tool-title">{saved.title}</h2>
  {!saved.editable||!snapshot?<section className="usd-tool-result" aria-label="Сохранённый результат">
   <h3>Сохранённый результат</h3>
   <p>{snapshot?'Формула этой записи больше не поддерживается для редактирования.':'Исходные параметры этой записи недоступны.'} Сохранённый результат не изменён.</p>
   <dl className="usd-tool-values">{orderedToolValues(savedKind,saved.output).map(value=><div key={value.key} data-main={value.main||undefined}>
    <dt>{value.label}</dt><dd>{value.value}</dd>
   </div>)}</dl>
   <Button to={toolLink(savedKind,carId)} quiet>Начать новый расчёт</Button>
  </section>:<PublicCalculator kind={savedKind} carId={carId} accountId={accountId} editing={{saved,carId,snapshot,update:value=>setSaved({...value,car:saved.car}),reload:()=>{setSaved(null);setError('');retry(value=>value+1)}}}/>}
 </section>;
}

type ToolPageProps={kind:ToolKind;car?:string;accountId?:string;wikiEnabled:boolean};
function ToolPage({kind,car,accountId,wikiEnabled,vehicle}:ToolPageProps&{vehicle?:AudioCar}){
 return <section className="p-section usd-tool-page" aria-label="Калькуляторы USD">
  {vehicle?<header className="usd-tool-context">
   <Link className="u-back" to={vehicleWorkspacePath(vehicle.id,'calculations')}>К расчётам в гараже</Link>
   <span className="usd-tool-vehicle">{carName(vehicle)}</span>
  </header>:<p className="p-lead">Расчёты для автозвука. Они не заменяют измерений.</p>}
  <nav className="equipment-toolkit-switcher equipment-toolkit-kinds" aria-label="Выбор калькулятора">
   {toolOrder.map(item=><Link aria-current={item===kind?'page':undefined}
    to={toolLink(item,car)} key={item}>{tools[item].title}</Link>)}
  </nav>
  <PublicCalculator key={JSON.stringify([kind,accountId,car])} kind={kind} carId={car} accountId={accountId} vehicle={vehicle}/>
  {wikiEnabled&&<div className="u-actions"><Link className="u-btn u-quiet" to={wikiPath+'&topic='+calculationGuideTopic[kind]}><BookOpen size={16} aria-hidden/>База знаний: {wikiTopics[calculationGuideTopic[kind]]}</Link></div>}
 </section>;
}

// Verify the exact garage target before restoring a guest input or showing a save
// action. A stale link must not silently become the user's other (or only) car.
function CarTools(props:ToolPageProps&{car:string;accountId:string}){
 const [vehicle,setVehicle]=useState<AudioCar|null>(),[failed,setFailed]=useState(false),[attempt,retry]=useState(0);
 useEffect(()=>{
  let active=true;
  loadCars().then(cars=>{
   if(active)setVehicle(cars.find(item=>item.id===props.car)??null);
  },()=>{if(active)setFailed(true)});
  return()=>{active=false};
 },[props.car,props.accountId,attempt]);
 if(failed)return <section className="usd-tool-page"><p role="alert">Не удалось загрузить автомобиль.</p>
  <button type="button" className="u-btn u-quiet" onClick={()=>{setFailed(false);retry(n=>n+1)}}>Повторить</button></section>;
 if(vehicle===undefined)return <p role="status">Загружаем автомобиль…</p>;
 if(!vehicle)return <EmptyState title="Автомобиль недоступен" action={<Button to="/participant?tab=cars" quiet>Вернуться в гараж</Button>}>
  Откройте калькулятор из карточки нужной машины.
 </EmptyState>;
 return <ToolPage {...props} vehicle={vehicle}/>;
}

export default function PublicAudioTools({path,enabled,accountId,wikiEnabled=true}:{path:string;enabled?:boolean;accountId?:string;wikiEnabled?:boolean}){
 const params=new URLSearchParams(path.split('?')[1]??''),kind=toolKind(params.get('tool')),car=audioKey(params.get('car'));
 const calculation=audioKey(params.get('calculation'));
 if(!enabled)return <EmptyState title="Калькуляторы пока недоступны" action={<Button to="/equipment" quiet>Справочник оборудования</Button>}/>;
 if((params.has('car')&&!car)||params.getAll('car').length>1||params.getAll('calculation').length>1)
  return <EmptyState title="Ссылка на расчёт некорректна" action={<Button to="/participant?tab=cars" quiet>Вернуться в гараж</Button>}>Откройте расчёт из карточки нужного автомобиля.</EmptyState>;
 if(params.has('calculation'))return car&&calculation
  ?<OpenSavedCalculation key={JSON.stringify([accountId,car,calculation])} carId={car} id={calculation} kind={kind} accountId={accountId}/>
  :<EmptyState title="Ссылка на расчёт неполная" action={<Button to={car?vehicleWorkspacePath(car,'calculations'): '/participant?tab=cars'} quiet>Вернуться в гараж</Button>}>Откройте расчёт из карточки нужного автомобиля.</EmptyState>;
 return accountId&&car
  ?<CarTools key={JSON.stringify([accountId,car])} car={car} accountId={accountId} kind={kind} wikiEnabled={wikiEnabled}/>
  :<ToolPage car={car} kind={kind} accountId={accountId} wikiEnabled={wikiEnabled}/>;
}
