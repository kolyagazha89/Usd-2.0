import {useEffect,useRef,useState,type FormEvent} from 'react';
import {BookOpen,Calculator,Plus,Save,Trash2} from 'lucide-react';
import {apiGet,apiPatch,apiPost,listData} from '../api';
import {Button,EmptyState,Link} from '../public/PremiumUI';
import {calculationGuideTopic} from './equipment-calculation';
import {wikiPath,wikiTopics} from '../wiki/wiki-model';
import {vehicleWorkspacePath} from '../participant/garage-workspace-model';
import {audioDecimal,audioKey,descriptions,fields,orderedToolValues,readAudioSnapshot,savedToolLink,savedToolPath,supportedAudioFormula,toolKind,toolLink,toolOrder,tools,type CoilGroup,type SavedTool,type SavedToolDetail,type ToolKind,type ToolResult,type Wiring} from './audio-tool-model';
import './audio-tools.css';

type Group=CoilGroup;
type Editing={saved:SavedToolDetail;carId:string;snapshot:NonNullable<ReturnType<typeof readAudioSnapshot>>;reload:()=>void;update:(saved:SavedToolDetail)=>void};
type Car={id:string;brand:string;model:string};
const newGroup=():Group=>({wiring:'series',coils:['4']});
const api='/audio-tools';
type Draft={values:Record<string,string>;groups:Group[];wiring:Wiring;result:ToolResult};
const draftKey=(kind:ToolKind)=>'usd:audio-tools:guest:'+kind;
function readDraft(kind:ToolKind,accountId?:string):Draft|null{
 if(!accountId)return null;
 try{
  const raw=sessionStorage.getItem(draftKey(kind));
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
function PublicCalculator({kind,carId,accountId,editing}:{kind:ToolKind;carId?:string;accountId?:string;editing?:Editing}){
 const [draft]=useState(()=>editing?{
  ...editing.snapshot,result:{kind,formulaVersion:editing.saved.formulaVersion,inputs:editing.saved.input,values:editing.saved.output,assumption:editing.saved.assumption},
 }:readDraft(kind,accountId));
 const initial=kind==='impedance'?{}:Object.fromEntries(fields[kind].map(([key,,value])=>[key,value]));
 const [values,setValues]=useState<Record<string,string>>(draft?.values??initial),[groups,setGroups]=useState<Group[]>(draft?.groups??[{wiring:'parallel',coils:['4','4']}]);
 const [wiring,setWiring]=useState<Wiring>(draft?.wiring??'series'),[result,setResult]=useState<ToolResult|null>(draft?.result??null),[busy,setBusy]=useState(false);
 const [error,setError]=useState(''),[notice,setNotice]=useState(''),[title,setTitle]=useState<string>(editing?.saved.title??tools[kind].title),[selected,setSelected]=useState(carId??'');
 const revision=useRef(editing?.saved.revision);
 const [cars,setCars]=useState<Car[]|null>(null),[carsError,setCarsError]=useState(false),[reloadCars,setReloadCars]=useState(0);
 const [saving,setSaving]=useState(false),[conflict,setConflict]=useState(false);
 const requestKey=useRef<string|null>(null);
 const hasResult=Boolean(result);
 useEffect(()=>{if(!editing&&accountId&&draft){try{sessionStorage.removeItem(draftKey(kind))}catch{/* Storage is optional. */}}},[accountId,draft,editing,kind]);
 const rememberGuestDraft=()=>{
  if(!result)return;
  try{sessionStorage.setItem(draftKey(kind),JSON.stringify({values,groups,wiring,result}))}catch{/* Storage is optional. */}
 };

 useEffect(()=>{
  if(!accountId||!hasResult||editing)return;
  let active=true;setCarsError(false);
  apiGet<unknown>('/participants/me/cars').then(data=>{
   if(!active)return;
   const options=listData<Car>(data);
   setCars(options);setSelected(value=>options.some(item=>item.id===value)?value:options.length===1?options[0].id:'');
  },()=>{if(active)setCarsError(true)});
  return()=>{active=false};
 },[accountId,editing,hasResult,reloadCars]);
 const clear=()=>{setResult(null);setNotice('');setError('');requestKey.current=null};
 const updateGroup=(index:number,group:Group)=>{setGroups(values=>values.map((entry,i)=>i===index?group:entry));clear()};
 async function run(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(busy||saving)return;
  setBusy(true);setError('');setNotice('');
  try{
   const inputs=kind==='impedance'?{wiring,groups:groups.map((group,i)=>({wiring:group.wiring,coils:group.coils.map((value,j)=>
    audioDecimal(value,'Группа '+(i+1)+', катушка '+(j+1)))}))}:
    Object.fromEntries(fields[kind].map(([key,label])=>[key,audioDecimal(values[key],label)]));
   const response=await apiPost<ToolResult>(api+'/calculate',{kind,inputs});
   setResult(response);requestKey.current=null;
  }catch(e){setResult(null);setError(e instanceof Error?e.message:'Не удалось посчитать.')}
  finally{setBusy(false)}
 }
 async function save(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(!result||(!selected&&!editing)||!title.trim()||saving||conflict)return;
  setSaving(true);setError('');setNotice('');
  try{
   if(editing){
    const updated=await apiPatch<SavedToolDetail>(savedToolPath(editing.carId,editing.saved.id),{
     kind:result.kind,inputs:result.inputs,title:title.trim(),revision:revision.current,
    });
    revision.current=updated.revision;
    editing.update(updated);
    setTitle(updated.title);
    setResult({kind:updated.kind,formulaVersion:updated.formulaVersion,inputs:updated.input,values:updated.output,assumption:updated.assumption});
    setNotice('Изменения расчёта сохранены.');
    return;
   }
   requestKey.current??=crypto.randomUUID();
   await apiPost<SavedTool>(api+'/cars/'+encodeURIComponent(selected)+'/saved',{
    kind:result.kind,inputs:result.inputs,title:title.trim(),requestKey:requestKey.current,
   });
   setNotice('Расчёт сохранён в гараже.');
  }catch(e){
   if(editing&&typeof e==='object'&&e&&'status' in e&&e.status===409)setConflict(true);
   setError(e instanceof Error?e.message:'Не удалось сохранить расчёт.');
  }
  finally{setSaving(false)}
 }
 return <div className="usd-tool-workspace">
  <form className="u-panel usd-tool-form" onSubmit={event=>void run(event)} aria-label={tools[kind].title}>
   <fieldset disabled={busy||saving}>
    <h2>{tools[kind].title}</h2><p>{tools[kind].summary}</p>
    {editing&&<p className="usd-tool-edit-note">Измените параметры, нажмите «Рассчитать», затем сохраните изменения. Автомобиль у сохранённого расчёта не меняется.</p>}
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
    <button type="submit" className="u-btn u-primary"><Calculator size={18} aria-hidden/>{busy?'Считаем…':'Рассчитать'}</button>
   </fieldset>
  </form>
  <section className="u-panel usd-tool-result" aria-label="Результат расчёта">
   <h2>Результат расчёта</h2>
   {error&&<p role="alert">{error}</p>}
   {editing&&conflict&&<div className="u-actions"><button type="button" className="u-btn u-quiet" onClick={editing.reload}>Открыть сохранённую версию без моих правок</button></div>}
   {result?<><dl className="usd-tool-values">{orderedToolValues(kind,result.values).map(value=><div key={value.key} data-main={value.main||undefined}>
    <dt>{value.label}</dt><dd>{value.value}</dd>
   </div>)}</dl><p>{descriptions[kind]}</p>
    {tools[kind].source&&<p><a className="u-text-link" href={tools[kind].source!} rel="noopener noreferrer" target="_blank">Откуда формула</a></p>}
    {editing?<form className="usd-tool-save" onSubmit={event=>void save(event)} aria-label="Изменение расчёта">
      <label>Название расчёта<input value={title} onChange={event=>{setTitle(event.target.value);setNotice('')}} required maxLength={120} disabled={saving}/></label>
      <button type="submit" className="u-btn u-primary" disabled={saving||conflict||!title.trim()||Boolean(notice)}><Save size={17} aria-hidden/>
       {saving?'Сохраняем…':'Сохранить изменения'}</button>
      {notice&&<p role="status">{notice} <Link className="u-text-link" to={vehicleWorkspacePath(editing.carId,'calculations')}>Вернуться к расчётам в гараже</Link></p>}
     </form>:!accountId?<Link className="u-btn u-quiet" to={'/login?next='+encodeURIComponent(toolLink(kind,carId))} onClick={rememberGuestDraft}>Войти, чтобы сохранить</Link>:
     carsError?<p role="alert">Не удалось загрузить гараж. <button type="button" className="u-btn u-quiet" onClick={()=>setReloadCars(n=>n+1)}>Повторить</button></p>:
     !cars?<p role="status">Загружаем ваш гараж…</p>:
     !cars.length?<Link className="u-btn u-quiet" to="/participant/car/new">Добавить машину для сохранения</Link>:
     <form className="usd-tool-save" onSubmit={event=>void save(event)} aria-label="Сохранение расчёта">
      <label>Автомобиль<select value={selected} onChange={event=>{setSelected(event.target.value);requestKey.current=null;setNotice('')}} required disabled={saving}>
       <option value="">Выберите автомобиль</option>
       {cars.map(car=><option key={car.id} value={car.id}>{[car.brand,car.model].filter(Boolean).join(' ')}</option>)}
      </select></label>
      <label>Название расчёта<input value={title} onChange={event=>{setTitle(event.target.value);requestKey.current=null;setNotice('')}}
       required maxLength={120} disabled={saving}/></label>
      <button type="submit" className="u-btn u-primary" disabled={saving||!selected||!title.trim()||Boolean(notice)}><Save size={17} aria-hidden/>
       {saving?'Сохраняем…':'Сохранить в гараже'}</button>
      {notice&&<p role="status">{notice} <Link className="u-text-link" to={vehicleWorkspacePath(selected,'calculations')}>Открыть расчёты в гараже</Link></p>}
     </form>}
   </>:<p>Заполните параметры и нажмите «Рассчитать». Готовые значения появятся здесь.</p>}
  </section>
 </div>;
}

function OpenSavedCalculation({carId,id,kind,accountId}:{carId:string;id:string;kind:ToolKind;accountId?:string}){
 const [saved,setSaved]=useState<SavedToolDetail|null>(null),[error,setError]=useState(''),[attempt,retry]=useState(0);
 useEffect(()=>{
  if(!accountId)return;
  let active=true;
  apiGet<SavedToolDetail>(savedToolPath(carId,id)).then(value=>{
   if(active)setSaved(value);
  },failure=>{if(active)setError(failure instanceof Error?failure.message:'Не удалось загрузить расчёт.');});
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
  <Link className="u-back" to={back}>К расчётам в гараже</Link>
  <h2>{saved.title}</h2>
  {!saved.editable||!snapshot?<section className="u-panel usd-tool-result" aria-label="Сохранённый результат">
   <h3>Сохранённый результат</h3>
   <p>{snapshot?'Формула этой записи больше не поддерживается для редактирования.':'Исходные параметры этой записи недоступны.'} Сохранённый результат не изменён.</p>
   <dl className="usd-tool-values">{orderedToolValues(savedKind,saved.output).map(value=><div key={value.key} data-main={value.main||undefined}>
    <dt>{value.label}</dt><dd>{value.value}</dd>
   </div>)}</dl>
   <Button to={toolLink(savedKind,carId)} quiet>Начать новый расчёт</Button>
  </section>:<PublicCalculator kind={savedKind} carId={carId} accountId={accountId} editing={{saved,carId,snapshot,update:setSaved,reload:()=>{setSaved(null);setError('');retry(value=>value+1)}}}/>}
 </section>;
}

export default function PublicAudioTools({path,enabled,accountId,wikiEnabled=true}:{path:string;enabled?:boolean;accountId?:string;wikiEnabled?:boolean}){
 const params=new URLSearchParams(path.split('?')[1]??''),kind=toolKind(params.get('tool')),car=audioKey(params.get('car'));
 const calculation=audioKey(params.get('calculation'));
 if(!enabled)return <EmptyState title="Калькуляторы пока недоступны" action={<Button to="/equipment" quiet>Справочник оборудования</Button>}/>;
 if(params.has('calculation'))return car&&calculation
  ?<OpenSavedCalculation key={JSON.stringify([accountId,car,calculation])} carId={car} id={calculation} kind={kind} accountId={accountId}/>
  :<EmptyState title="Ссылка на расчёт неполная" action={<Button to={car?vehicleWorkspacePath(car,'calculations'): '/participant?tab=cars'} quiet>Вернуться в гараж</Button>}>Откройте расчёт из карточки нужного автомобиля.</EmptyState>;
 return <section className="p-section usd-tool-page" aria-label="Калькуляторы USD">
  <p className="p-lead">Расчёты для автозвука и сохранение в свой гараж. Они не заменяют измерений.</p>
  <nav className="u-actions usd-tool-tabs" aria-label="Выбор калькулятора">
   {toolOrder.map(item=><Link className={'u-btn '+(item===kind?'u-primary':'u-quiet')} aria-current={item===kind?'page':undefined}
    to={toolLink(item,car)} key={item}>{tools[item].title}</Link>)}
  </nav>
  <PublicCalculator key={JSON.stringify([kind,accountId,car])} kind={kind} carId={car} accountId={accountId}/>
  {wikiEnabled&&<div className="u-actions"><Link className="u-btn u-quiet" to={wikiPath+'&topic='+calculationGuideTopic[kind]}><BookOpen size={16} aria-hidden/>USD Wiki: {wikiTopics[calculationGuideTopic[kind]]}</Link></div>}
 </section>;
}
