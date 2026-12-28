import {useJudgingExit} from '../navigation/judgingExit';
import {useLayoutEffect,useRef,useState} from 'react';
import {ChevronLeft,CheckCircle2,ClipboardCheck,RefreshCw,Trophy} from 'lucide-react';
import {apiPost} from '../api';
import {isMeasurementReceipt,matchSavedMeasurement,needsWriteReadback,measurementPostProcessingWarnings} from './competition-write-recovery';
import {canSubmitSplPair,searchSplParticipants,judgingEntryClasses,automaticJudgingClass,submitSplPair,type SplEntry} from './results-operations-model';
import type {SplInspectionDraft} from './judging-inspection-return';
import './spl-pair-editor.css';

const empty=():SplEntry=>({registrationId:'',registrationClassId:'',value:''});
type Props={onGuardChange?:(locked:boolean)=>void;registrations:any[];results:any[];initialId?:string;initialSlots?:SplEntry[];onInspection?:(registrationId:string,draft:SplInspectionDraft)=>void;onClose:()=>void;onSingle?:()=>void;reload:()=>Promise<any[]|null>;actorId:string};
const person=(r:any)=>[r?.participant?.lastName,r?.participant?.firstName,r?.participant?.middleName].filter(Boolean).join(' ');
const number=(r:any)=>r?.participantNumber??'—';

export default function SplPairEditor({onGuardChange,registrations,results,initialId,initialSlots,onInspection,onClose,onSingle,reload,actorId}:Props){
 const [slots,setSlots]=useState<SplEntry[]>(()=>{
  if(initialSlots?.length===2)return initialSlots.map(s=>({...s}));
  const reg=registrations.find(r=>r.id===initialId),classes=judgingEntryClasses(reg,results,'spl');
  return [{...empty(),registrationId:classes.length?reg.id:'',registrationClassId:automaticJudgingClass(classes)},empty()];
 });
 const [terms,setTerms]=useState(['','']);
 const [saved,setSaved]=useState([false,false]);
 const [errors,setErrors]=useState(['','']);
 const [busy,setBusy]=useState(false);
 const [fresh,setFresh]=useState(true);
 const [notice,setNotice]=useState('');
 const [processingWarnings,setProcessingWarnings]=useState<string[]>([]);
 const guard=useRef(false);
 const unresolved=useRef(new Map<number,SplEntry>());
 const needsCheck=!fresh&&unresolved.current.size>0;
 const locked=busy||needsCheck;
 const checkButton=useJudgingExit(locked,busy);
 useLayoutEffect(()=>{
  onGuardChange?.(locked);
  return ()=>onGuardChange?.(false);
 },[locked,onGuardChange]);
 const pending=slots.map((s,i)=>saved[i]?empty():s);
 const valid=canSubmitSplPair(pending,registrations,results);
 const allDone=saved.some(Boolean)&&slots.every((s,i)=>saved[i]||!s.registrationId);
 const change=(i:number,v:SplEntry)=>{
  setSlots(old=>old.map((s,j)=>i===j?v:s));
  setErrors(old=>old.map((s,j)=>i===j?'':s));
 };
 const reconcile=async(confirmed: Set<number>)=>{
  const rows=await reload();
  if(!rows){setFresh(false);return}
  let foundAfterReadback=false;
  for(const [index,attempt] of unresolved.current){
   const state=matchSavedMeasurement(rows,attempt,actorId);
   if(state==='unknown')continue;
   unresolved.current.delete(index);
   if(state==='confirmed'){
    confirmed.add(index);foundAfterReadback=true;
    setErrors(old=>old.map((message,i)=>i===index?'':message));
   }else if(state==='missing'){
    setErrors(old=>old.map((message,i)=>i===index?'В протоколе нет этого замера. Проверьте значение и сохраните вручную.':message));
   }else if(state==='different'){
    setErrors(old=>old.map((message,i)=>i===index?'В протоколе другая запись. Ничего не перезаписано.':message));
   }
  }
  setFresh(unresolved.current.size===0);
  setSaved(old=>old.map((done,index)=>done||confirmed.has(index)));
  const complete=slots.every((slot,index)=>!slot.registrationId||saved[index]||confirmed.has(index));
  if(complete&&slots.some(slot=>slot.registrationId)){
   const pair=slots.filter(slot=>slot.registrationId).length===2;
   setNotice(foundAfterReadback?'Протокол подтвердил все введённые замеры. Можно выбрать следующих участников.':
    pair?'Оба результата сохранены. Выберите следующих участников.':'Результат сохранён. Выберите следующих участников.');
   reset();
  }
 };
 const refresh=async()=>{
  if(guard.current)return;
  guard.current=true;setBusy(true);
  try{await reconcile(new Set())}finally{guard.current=false;setBusy(false)}
 };
 const save=async()=>{
  if(guard.current||!fresh||!valid||unresolved.current.size)return;
  guard.current=true;setBusy(true);setNotice('');setErrors(['','']);
  const warnings=new Set<string>();
  try{
   const outcomes=await submitSplPair(pending, async slot=>{
    try{
     const receipt=await apiPost('/results',{
      registrationId:slot.registrationId,registrationClassId:slot.registrationClassId,
      value:Number(slot.value.replace(',','.')),confirmed:true,
     });
     if(!isMeasurementReceipt(receipt,slot,actorId))throw new Error('Сервер не подтвердил точную запись замера');
     for(const warning of measurementPostProcessingWarnings(receipt))warnings.add(warning);
    }catch(error){
     const index=pending.indexOf(slot);
     if(index>=0&&needsWriteReadback(error))unresolved.current.set(index,{...slot});
     throw error;
    }
   });
   if(warnings.size)setProcessingWarnings(previous=>[...new Set([...previous,...warnings])]);
   const confirmed=new Set(outcomes.filter(item=>item.ok).map(item=>item.index));
   setSaved(old=>old.map((done,index)=>done||confirmed.has(index)));
   setErrors(old=>old.map((message,index)=>{const outcome=outcomes.find(item=>item.index===index);return outcome&&!outcome.ok?outcome.error:message}));
   await reconcile(confirmed);
  }finally{guard.current=false;setBusy(false)}
 };
 const reset=()=>{unresolved.current.clear();setSlots([empty(),empty()]);setTerms(['','']);setSaved([false,false]);setErrors(['',''])};
 return <section className="panel resource-editor-page spl-pair-editor" aria-label="Внесение результатов SPL">
  <div className="resource-editor-heading"><div><span className="eyebrow">USD · СУДЕЙСТВО</span><h2>Замер SPL</h2><p>Два независимых замера. Можно сохранить и один.</p></div>
   <div className="page-actions">{onSingle&&<button type="button" className="secondary-button" disabled={locked} onClick={onSingle}>Сменить направление</button>}<button type="button" className="secondary-button" ref={checkButton} disabled={busy} onClick={needsCheck?()=>void refresh():onClose}>
    {needsCheck?<><RefreshCw size={16}/>Сверить протокол</>:<><ChevronLeft size={16}/>К протоколу</>}
   </button></div>
  </div>
  {needsCheck&&<p className="judging-data-error" role="alert">Не удалось сверить протокол. Значения остались в форме. Сверка не отправит замеры повторно.</p>}
  {notice&&!processingWarnings.length&&<p className="notice" role="status">{notice}</p>}
  {processingWarnings.length>0&&<div className="notice spl-processing-notice" role="status"><div><strong>Замер записан. Пересчёт ещё не завершён.</strong><p>{processingWarnings.join(' ')}</p>{notice&&<p>{notice}</p>}</div><button type="button" className="secondary-button compact" onClick={()=>setProcessingWarnings([])}>Понятно</button></div>}
  <div className="spl-pair-grid">{slots.map((slot,i)=>{
   const selected=registrations.find(r=>r.id===slot.registrationId);
   const other=registrations.find(r=>r.id===slots[1-i].registrationId);
   const available=judgingEntryClasses(selected,results,'spl');
   const options=searchSplParticipants(registrations,results,terms[i],other);
   const exists=!!slot.registrationClassId&&results.some(r=>(r.registrationId??r.registration?.id)===slot.registrationId&&(r.registrationClassId??r.registrationClass?.id)===slot.registrationClassId);
   return <fieldset key={i} className="spl-pair-lane" disabled={busy||saved[i]||(!fresh&&unresolved.current.has(i))}><legend>Участник {i+1}</legend>
    {saved[i]?<div className="notice" role="status"><CheckCircle2 size={18}/>№{number(selected)} · {person(selected)} · {slot.value} дБ — сохранено</div>:<>
    {selected?<div className="spl-selected-participant">
     <div><strong>№{number(selected)} · {person(selected)}</strong><small>{[selected.car?.brand,selected.car?.model,selected.car?.registrationNumber].filter(Boolean).join(' · ')}</small></div>
     <div className="page-actions spl-selected-actions">{onInspection&&<button type="button" className="secondary-button compact" disabled={!fresh} onClick={()=>onInspection(selected.id,{slots:pending,editedIndex:i})}><ClipboardCheck size={16}/>К инспекции</button>}<button type="button" className="secondary-button compact" onClick={()=>{change(i,empty());setTerms(old=>old.map((s,j)=>i===j?'':s))}}>Сменить участника</button></div>
    </div>:<>
     <label>Поиск по номеру или ФИО<input type="search" value={terms[i]} onChange={e=>{const term=e.target.value;setTerms(old=>old.map((s,j)=>i===j?term:s))}} placeholder="Номер, ФИО"/></label>
     <div className="spl-search-results" role="group" aria-label="Найденные участники">
      {options.slice(0,8).map(r=><button type="button" className="spl-search-option" key={r.id} onClick={()=>{
       const classes=judgingEntryClasses(r,results,'spl');
       change(i,{...empty(),registrationId:r.id,registrationClassId:automaticJudgingClass(classes)});
      }}><span className="spl-search-number">№{number(r)}</span><span className="spl-search-person"><strong>{person(r)}</strong><small>{[r.car?.brand,r.car?.model,r.car?.registrationNumber].filter(Boolean).join(' · ')}</small></span></button>)}
      {!options.length&&<p role="status">Участники не найдены. Проверьте номер, допуск и наличие свободного класса SPL.</p>}
      {options.length>8&&<p>Показано 8 из {options.length}. Уточните номер или ФИО.</p>}
     </div>
    </>}
    {selected&&available.length===1&&<div className="spl-auto-class"><small>Класс SPL</small><strong>{available[0].class.name}</strong></div>}
    {selected&&available.length>1&&<label>Класс SPL<select value={slot.registrationClassId} onChange={e=>change(i,{...slot,registrationClassId:e.target.value,value:''})}><option value="">Выберите класс</option>{available.map(c=><option key={c.id} value={c.id}>{c.class.name}</option>)}</select></label>}
    <label>Результат, дБ<input className="spl-pair-value" type="text" inputMode="decimal" disabled={!slot.registrationClassId||exists} placeholder="150,0" value={slot.value} onChange={e=>change(i,{...slot,value:e.target.value})}/></label>
    {exists&&<p role="alert">Этот результат уже есть в протоколе. Сверьте его перед новым вводом.</p>}
    {errors[i]&&!unresolved.current.has(i)&&<p className="judging-data-error" role="alert">{errors[i]}</p>}
    </>}
   </fieldset>;
  })}</div>
  {!fresh&&!needsCheck&&<p className="judging-data-error" role="alert">Не удалось сверить протокол. Значения остались в форме. Обновите протокол: замеры повторно не отправятся.</p>}
  <div className="page-actions spl-pair-actions">
   {!fresh&&<button type="button" className="secondary-button" disabled={busy} onClick={()=>void refresh()}>Обновить протокол</button>}
   {allDone?<button type="button" className="primary-button" disabled={busy||!fresh} onClick={reset}>Следующие участники</button>:<button type="button" className="primary-button" disabled={busy||!fresh||!valid} onClick={()=>void save()}><Trophy size={18}/>{busy?'Сохраняем…':pending.filter(s=>s.registrationId).length===2?'Сохранить оба результата':'Сохранить результат'}</button>}
  </div>
 </section>;
}
