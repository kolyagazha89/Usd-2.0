import {useRef,useState} from 'react';
import {ChevronLeft,CheckCircle2,Trophy} from 'lucide-react';
import {apiPost} from '../api';
import {canSubmitSplPair,filterJudgeRegistrations,judgingEntryClasses,splParticipantKey,submitSplPair,type SplEntry} from './results-operations-model';
import './spl-pair-editor.css';

const empty=():SplEntry=>({registrationId:'',registrationClassId:'',value:''});
type Props={registrations:any[];results:any[];initialId?:string;onClose:()=>void;onSingle?:()=>void;reload:()=>Promise<boolean>};
const person=(r:any)=>[r?.participant?.lastName,r?.participant?.firstName,r?.participant?.middleName].filter(Boolean).join(' ');
const number=(r:any)=>r?.participantNumber??'—';

export default function SplPairEditor({registrations,results,initialId,onClose,onSingle,reload}:Props){
 const [slots,setSlots]=useState<SplEntry[]>(()=>{
  const reg=registrations.find(r=>r.id===initialId),classes=judgingEntryClasses(reg,results,'spl');
  return [{...empty(),registrationId:classes.length?reg.id:'',registrationClassId:classes.length===1?classes[0].id:''},empty()];
 });
 const [terms,setTerms]=useState(['','']);
 const [saved,setSaved]=useState([false,false]);
 const [errors,setErrors]=useState(['','']);
 const [busy,setBusy]=useState(false);
 const [fresh,setFresh]=useState(true);
 const [attempted,setAttempted]=useState(false);
 const guard=useRef(false);
 const pending=slots.map((s,i)=>saved[i]?empty():s);
 const valid=canSubmitSplPair(pending,registrations,results);
 const allDone=saved.some(Boolean)&&slots.every((s,i)=>saved[i]||!s.registrationId);
 const change=(i:number,v:SplEntry)=>{
  setSlots(old=>old.map((s,j)=>i===j?v:s));
  setErrors(old=>old.map((s,j)=>i===j?'':s));
 };
 const refresh=async()=>{
  if(guard.current)return;
  guard.current=true;setBusy(true);
  try{setFresh(await reload())}finally{guard.current=false;setBusy(false)}
 };
 const save=async()=>{
  if(guard.current||!fresh||!valid)return;
  guard.current=true;setBusy(true);setAttempted(true);setErrors(['','']);
  try{
   const outcomes=await submitSplPair(pending,s=>apiPost('/results',{
    registrationId:s.registrationId,registrationClassId:s.registrationClassId,
    value:Number(s.value.replace(',','.')),confirmed:true,
   }));
   setSaved(old=>old.map((s,i)=>s||outcomes.some(o=>o.index===i&&o.ok)));
   setErrors(old=>old.map((s,i)=>{const outcome=outcomes.find(o=>o.index===i);return outcome&&!outcome.ok?outcome.error:s}));
   setFresh(await reload());
  }finally{guard.current=false;setBusy(false)}
 };
 const reset=()=>{setSlots([empty(),empty()]);setTerms(['','']);setSaved([false,false]);setErrors(['','']);setAttempted(false)};
 return <section className="panel resource-editor-page spl-pair-editor" aria-label="Внесение результатов SPL">
  <div className="resource-editor-heading"><div><span className="eyebrow">USD · СУДЕЙСТВО</span><h2>Замер SPL</h2><p>Два участника на одном экране. Можно сохранить и один замер.</p></div>
   <div className="page-actions">{onSingle&&!attempted&&<button type="button" className="secondary-button" disabled={busy} onClick={onSingle}>Другие направления</button>}<button type="button" className="secondary-button" disabled={busy} onClick={onClose}><ChevronLeft size={16}/>К протоколу</button></div>
  </div>
  <div className="spl-pair-grid">{slots.map((slot,i)=>{
   const selected=registrations.find(r=>r.id===slot.registrationId);
   const other=registrations.find(r=>r.id===slots[1-i].registrationId);
   const available=judgingEntryClasses(selected,results,'spl');
   const options=filterJudgeRegistrations(registrations,terms[i],{passedOnly:true})
    .filter(r=>judgingEntryClasses(r,results,'spl').length&&(!other||splParticipantKey(r)!==splParticipantKey(other)));
   const exists=!!slot.registrationClassId&&results.some(r=>(r.registrationId??r.registration?.id)===slot.registrationId&&(r.registrationClassId??r.registrationClass?.id)===slot.registrationClassId);
   return <fieldset key={i} className="spl-pair-lane" disabled={busy||saved[i]}><legend>Участник {i+1}</legend>
    {saved[i]?<div className="notice" role="status"><CheckCircle2 size={18}/>№{number(selected)} · {person(selected)} · {slot.value} дБ — сохранено</div>:<>
    <label>Поиск по номеру или ФИО<input type="search" value={terms[i]} onChange={e=>setTerms(old=>old.map((s,j)=>i===j?e.target.value:s))} placeholder="Номер, ФИО"/></label>
    <label>Участник<select value={slot.registrationId} onChange={e=>{
     const id=e.target.value,classes=judgingEntryClasses(registrations.find(r=>r.id===id),results,'spl');
     change(i,{...empty(),registrationId:id,registrationClassId:classes.length===1?classes[0].id:''});
    }}><option value="">Не выбран</option>
    {selected&&!options.some(r=>r.id===selected.id)&&<option value={selected.id}>№{number(selected)} · {person(selected)}</option>}
    {options.map(r=><option key={r.id} value={r.id}>№{number(r)} · {person(r)}</option>)}</select></label>
    {selected&&<p className="judging-quick-help">{[selected.car?.brand,selected.car?.model,selected.car?.registrationNumber].filter(Boolean).join(' · ')}</p>}
    <label>Класс SPL<select value={slot.registrationClassId} disabled={!selected} onChange={e=>change(i,{...slot,registrationClassId:e.target.value,value:''})}><option value="">Выберите класс</option>{exists&&<option value={slot.registrationClassId}>Результат уже в протоколе</option>}{available.map(c=><option key={c.id} value={c.id}>{c.class.name}</option>)}</select></label>
    <label>Результат, дБ<input className="spl-pair-value" type="text" inputMode="decimal" disabled={!slot.registrationClassId||exists} placeholder="150,0" value={slot.value} onChange={e=>change(i,{...slot,value:e.target.value})}/></label>
    {slot.registrationId&&<button type="button" className="secondary-button compact" onClick={()=>change(i,empty())}>Очистить участника</button>}
    {exists&&<p role="alert">Этот результат уже есть в протоколе. Сверьте его перед новым вводом.</p>}
    {errors[i]&&<p className="judging-data-error" role="alert">{errors[i]}</p>}
    </>}
   </fieldset>;
  })}</div>
  {!fresh&&<p className="judging-data-error" role="alert">Не удалось обновить протокол. Перед повторным внесением обновите данные.</p>}
  <div className="page-actions spl-pair-actions">
   {!fresh&&<button type="button" className="secondary-button" disabled={busy} onClick={()=>void refresh()}>Обновить протокол</button>}
   {allDone?<button type="button" className="primary-button" disabled={busy||!fresh} onClick={reset}>Следующие участники</button>:<button type="button" className="primary-button" disabled={busy||!fresh||!valid} onClick={()=>void save()}><Trophy size={18}/>{busy?'Сохраняем…':pending.filter(s=>s.registrationId).length===2?'Сохранить оба результата':'Сохранить результат'}</button>}
  </div>
 </section>;
}
