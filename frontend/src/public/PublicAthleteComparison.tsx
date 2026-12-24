import {useEffect,useRef,useState} from 'react';
import {apiGet} from '../api';
import {athletePoints,type Point,type SportEntry} from './athlete-model';
import {headToHead} from './sport-next';
import {comparisonCandidates,resolveComparisonSlots,comparisonLimit,comparisonOverview,groupComparisons} from './athlete-group-comparison';
import {personName} from './premium-model';
import {publicResultUnit,publicResultValue} from '../public-result-utils';
import {usePublicResource} from './use-public-resource';
import {Link,PublicReadError} from './PremiumUI';
import {usePublicQuery} from './use-public-query';
import './sport-insights.css';

type Person={id:string;firstName?:string;lastName?:string;middleName?:string;city?:string|null;team?:string|null};
type Profile=Person&{isPublic?:boolean;sportAwardsVisible?:boolean;registrations?:SportEntry[]};
type Loaded={id:string;state:'loaded';name:string;points:Point[]}|{id:string;state:'unavailable'};
const athletesPath=(id:string)=>'/participants/'+encodeURIComponent(id);
const resultPath=(id:string)=>'/results?stageId='+encodeURIComponent(id);
const resultUnit=(point:{unit:string;className:string;direction:string})=>publicResultUnit(point.unit,{name:point.className,direction:{name:point.direction}});

export default function PublicAthleteComparison({initialOpen=false,shareable=false}:{initialOpen?:boolean;shareable?:boolean}){
 const [preset,setPreset]=usePublicQuery('athletes');
 const [storedYear,storeYear]=usePublicQuery('compareYear');
 const edited=useRef<string|null>(null);
 const resolvedSelection=useRef<string|null>(null);
 const [open,setOpen]=useState(initialOpen);
 const [query,setQuery]=useState(''),[search,setSearch]=useState('');
 const [localSelection,setLocalSelection]=useState<string[]>([]);
 const selected=shareable?comparisonCandidates(preset.split(',')):localSelection;
 const selectionKey=selected.join(',');
 const [choices,setChoices]=useState<Record<string,string>>({});
 const [loaded,setLoaded]=useState<Loaded[]|null>(null),[busy,setBusy]=useState(false),[year,setYear]=useState(''),[limit,setLimit]=useState(12);
 const [pair,setPair]=useState<[string,string]>(['','']);
 const request=useRef(0);useEffect(()=>()=>{request.current++},[]);
 const resultTitle=useRef<HTMLHeadingElement>(null);
 const focusResults=useRef(false);
 useEffect(()=>{
  const title=resultTitle.current;
  if(!loaded||!title||!focusResults.current)return;
  title.focus({preventScroll:true});
  title.scrollIntoView({block:'center',behavior:'instant'});
  focusResults.current=false;
 },[loaded]);
 useEffect(()=>{
  const timer=window.setTimeout(()=>setSearch(query.trim()),240);
  return ()=>window.clearTimeout(timer);
 },[query]);
 const resource=usePublicResource<{data:Person[]}>(open&&search.length>=2?'/participants/directory?q='+encodeURIComponent(search):'');
 const searchPending=search!==query.trim()||resource.loading;

 function resetLoaded(){request.current++;setBusy(false);setLoaded(null);setYear('');setLimit(12);setPair(['',''])}
 // Restore a shared URL or a history entry, but never submit an in-progress selection.
 useEffect(()=>{
  // Replacing historical ids in this same selection must not discard the
  // response, scroll/focus again, or make a second round of requests.
  if(open&&resolvedSelection.current===selectionKey){resolvedSelection.current=null;return}
  resolvedSelection.current=null;
  resetLoaded();
  if(open&&shareable&&selectionKey&&edited.current!==selectionKey)void compare(true);
  edited.current=null;
 },[selectionKey,open,shareable]);
 function apply(next:string[]){
  resolvedSelection.current=null;
  resetLoaded();
  if(shareable){
   edited.current=next.join(',');
   storeYear('');
   setPreset(edited.current);
  }
  else setLocalSelection(next);
 }
 function toggle(){if(open)resetLoaded();setOpen(!open)}
 async function compare(restore=false){
  if(!selected.length||(!restore&&busy))return;
  focusResults.current=!restore;
  const wave=++request.current,ids=[...selected];
  setBusy(true);setLoaded(null);setLimit(12);setYear('');
  try{
   const records=await Promise.allSettled(ids.map(async id=>{
    const response=await apiGet<Profile|{data:Profile}>(athletesPath(id));
    return response&&'data' in response?response.data:response;
   }));
   if(wave!==request.current)return;
   const slots=resolveComparisonSlots(ids,records.map(record=>record.status==='fulfilled'?record.value:null));
   const result:Loaded[]=slots.map(({id,profile})=>profile
    ?{id,state:'loaded',name:personName(profile),points:profile.sportAwardsVisible===false?[]:athletePoints(profile.registrations??[])}
    :{id,state:'unavailable'});
   const normalizedIds=slots.map(slot=>slot.id),normalizedKey=normalizedIds.join(',');
   if(normalizedKey!==selectionKey){
    resolvedSelection.current=normalizedKey;
    if(shareable)setPreset(normalizedKey);else setLocalSelection(normalizedIds);
   }
   const profiles=result.filter(item=>item.state==='loaded');
   setChoices(prev=>({...prev,...Object.fromEntries(profiles.map(item=>[item.id,item.name]))}));
   // The comparison has its own season, separate from the standings filters.
   const wanted=shareable?storedYear:year;
   const available=profiles.some(item=>item.points.some(point=>Number.isInteger(point.year)&&String(point.year)===wanted));
   if(available)setYear(wanted);
   else if(shareable&&wanted&&profiles.length===result.length)storeYear('');
   setLoaded(result);setPair([profiles[0]?.id??'',profiles[1]?.id??'']);
  }finally{if(wave===request.current)setBusy(false)}
 }
 const ready=loaded?.filter(item=>item.state==='loaded')??[];
 const years=[...new Set(ready.flatMap(item=>item.points.flatMap(point=>Number.isInteger(point.year)?[point.year as number]:[])))].sort((a,b)=>b-a);
 const season=year?Number(year):undefined;
 const rows=loaded?groupComparisons(loaded.map(item=>item.state==='loaded'?item.points:[]),season):[];
 const label=(id:string,n:number)=>{const item=loaded?.find(p=>p.id===id);return item?.state==='loaded'?item.name:
  item?.state==='unavailable'?'Профиль недоступен':Object.hasOwn(choices,id)?choices[id]:'Спортсмен '+(n+1)};
 const left=ready.find(row=>row.id===pair[0]),right=ready.find(row=>row.id===pair[1]);
 const meetings=left&&right?headToHead(left.points,right.points,season):[];
 return <section className="ath-panel usd-sport-insights" aria-label="Сравнение спортсменов USD">
  {!initialOpen?<button type="button" className="u-btn u-quiet" aria-expanded={open} onClick={toggle}>{open?'Скрыть сравнение':'Сравнить спортсменов'}</button>:
   <h3>Сравнение спортсменов</h3>}
  {open&&<>
   <p>Выберите от двух до четырёх спортсменов. Сравниваем только опубликованные замеры в одинаковых классах и единицах. BassRace исключён.</p>
   <label>Найти спортсмена для сравнения<input type="search" aria-label="Найти спортсмена для сравнения" placeholder="Имя, команда, автомобиль" value={query} onChange={event=>setQuery(event.target.value)} maxLength={100}/></label>
   {query.trim().length===1&&<p>Введите минимум два символа.</p>}
   {query.trim().length>=2&&searchPending&&<p role="status">Ищем спортсменов…</p>}
   {resource.failed&&!searchPending&&<PublicReadError retry={resource.retry}>Не удалось найти участников.</PublicReadError>}
   {search.length>=2&&!resource.failed&&!searchPending&&resource.data?.data.length===0&&<p role="status">Спортсмены не найдены. Проверьте имя или попробуйте другой запрос.</p>}
   <div className="usd-compare-options" role="group" aria-label="Найденные спортсмены">{!resource.failed&&!searchPending&&query.trim().length>=2&&resource.data?.data.slice(0,12).map(person=>
    <button type="button" className="u-btn u-quiet" aria-pressed={selected.includes(person.id)} disabled={selected.length>=comparisonLimit||selected.includes(person.id)}
     key={person.id} onClick={()=>{setChoices(prev=>({...prev,[person.id]:personName(person)}));apply(comparisonCandidates([...selected,person.id]));}}>
      <span>{personName(person)}</span>{(person.city||person.team)&&<small>{[person.city,person.team].filter(Boolean).join(' · ')}</small>}
    </button>)}</div>
   {selected.length>0&&<div className="usd-compare-selected" role="group" aria-label="Выбрано спортсменов">
    {selected.map((id,index)=><div className="usd-compare-slot usd-compare-picked" key={id}>
     <strong>{label(id,index)}</strong>
     <button type="button" className="u-btn u-quiet" aria-label={'Убрать спортсмена '+(index+1)} onClick={()=>apply(selected.filter(item=>item!==id))}>Убрать</button>
    </div>)}
   </div>}
   <div className="u-actions"><button type="button" className="u-btn u-primary" disabled={selected.length<2||busy} onClick={()=>void compare()}>
    {busy?'Загружаем результаты…':'Сравнить результаты'}</button>
    <span role="status">{selected.length===0?'Начните с поиска спортсмена.':selected.length===1?'Добавьте ещё одного спортсмена.':'Выбрано '+selected.length+' из '+comparisonLimit}</span>
   </div>
   {loaded&&(loaded.length>=2||ready.length===0)&&<>
    <h4 tabIndex={-1} ref={resultTitle}>{ready.length>=2?'Результаты сравнения':'Не удалось собрать сравнение'}</h4>
    {ready.length!==loaded.length&&<PublicReadError retry={()=>void compare()} retryLabel="Повторить загрузку профилей">
     Не все профили доступны. {ready.length>=2?'Сравниваем только загруженные профили.':'Для сравнения нужны два открытых профиля.'}
    </PublicReadError>}
    {ready.length>=2&&<>
    {!!years.length&&<label>Сезон<select aria-label="Сезон сравнения" value={year} onChange={event=>{setYear(event.target.value);if(shareable)storeYear(event.target.value);setLimit(12)}}>
     <option value="">Все сезоны</option>{years.map(value=><option key={value} value={value}>{value}</option>)}
    </select></label>}
    {ready.length>0&&<div className="usd-compare-overview" role="region" aria-label="Спортивная статистика">
     {ready.map(item=>{const values=comparisonOverview(item.points,season);return <article className="usd-compare-slot" key={item.id}>
      <Link to={athletesPath(item.id)} className="u-text-link">{item.name}</Link>
      <dl>
       <div><dt>Этапы</dt><dd>{values.stages}</dd></div><div><dt>Замеры</dt><dd>{values.measurements}</dd></div>
       <div><dt>Первые места</dt><dd>{values.firsts}</dd></div><div><dt>Подиумы</dt><dd>{values.podiums}</dd></div>
      </dl>
     </article>})}
    </div>}
    <div className="usd-compare-measurements" role="region" aria-label="Лучшие сопоставимые замеры">
     <h4>Лучшие сопоставимые замеры</h4>
     <p>Нужны одинаковые класс, единица и редакция правил. Если редакция не указана, сравниваются замеры только одного сезона, а без сезона — одного этапа.</p>
     {!rows.length?<p>Нет сопоставимых опубликованных результатов.</p>:rows.slice(0,limit).map(row=><article key={row.key} className="usd-compare-block">
      <h5>{row.direction} · {row.className} · {resultUnit(row)}</h5>
      {row.rulesVersion&&<small>{/^[a-zA-Z0-9 .:_-]{1,14}$/.test(row.rulesVersion)?'Редакция '+row.rulesVersion:'Одинаковая редакция правил'}</small>}
      <div className="usd-compare-values">{row.values.map((point,index)=><div key={loaded[index].id}>
       <small>{label(loaded[index].id,index)}</small>
       <strong>{point?publicResultValue(point.value):'Н/д'}</strong>
       {point&&<Link className="u-text-link" to={resultPath(point.stageId)}>{point.stage}</Link>}
      </div>)}</div>
     </article>)}
     {rows.length>limit&&<button type="button" className="u-btn u-quiet" onClick={()=>setLimit(count=>count+12)}>Показать ещё замеры</button>}
    </div>
    {left&&right&&<details className="usd-head-to-head"><summary>Личные встречи · {meetings.length}</summary>
     {ready.length>2&&<div className="ath-filter-row">
      <label>Первый спортсмен<select value={pair[0]} onChange={event=>setPair([event.target.value,pair[1]])}>
       {ready.map(item=><option key={item.id} value={item.id} disabled={item.id===pair[1]}>{item.name}</option>)}</select></label>
      <label>Второй спортсмен<select value={pair[1]} onChange={event=>setPair([pair[0],event.target.value])}>
       {ready.map(item=><option key={item.id} value={item.id} disabled={item.id===pair[0]}>{item.name}</option>)}</select></label>
     </div>}
     {meetings.length?<><ol>{meetings.map(item=><li key={item.key}><Link to={resultPath(item.stageId)} className="u-text-link">{item.left.stage} · {item.left.className}</Link>
      <span>{left.name}: {publicResultValue(item.left.value)} / {right.name}: {publicResultValue(item.right.value)} {resultUnit(item.left)}</span></li>)}</ol>
      <small>Один лучший замер каждого спортсмена на одном этапе. Это не официальный зачёт побед.</small></>:<p>Нет общих выступлений в сопоставимых классах.</p>}
    </details>}
    </>}
   </>}
  </>}
 </section>;
}
