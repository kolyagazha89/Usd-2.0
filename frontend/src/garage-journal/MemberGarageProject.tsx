import {GarageLabRequest} from './GarageLab';
import {useEffect,useId,useRef,useState,type FormEvent,type ReactNode} from 'react';
import {ArrowRight,Gauge,LockKeyhole,Plus,Wrench} from 'lucide-react';
import {apiGet,apiPatch,apiPost} from '../api';
import {journalCarPath,journalMessage,type JournalPage,useJournalPage} from './journal-api';
import './garage-project.css';

type Unit='DB'|'MPS';
type Reading={value:number;unit:Unit;frequency:number|null;device:string;conditions:string};
type Choice={id:string;label:string};
type Side='before'|'after';
type Step={
 id:string;version:number;title:string;happenedOn:string;note:string;
 beforeVersionId:string|null;afterVersionId:string|null;beforeVersionLabel:string|null;afterVersionLabel:string|null;
 before:Reading|null;after:Reading|null;delta:{value:number;unit:Unit}|null;
};
type DraftRead={value:string;unit:Unit;frequency:string;device:string;conditions:string};
type Draft={entry?:Step;requestKey:string;title:string;happenedOn:string;note:string;
 beforeVersionId:string;afterVersionId:string;before:DraftRead|null;after:DraftRead|null};
const units={DB:'дБ',MPS:'м/с'} as const;
const decimal=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:3});
const date=new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});
const uid=(value:string)=>encodeURIComponent(value);
const blankReading=():DraftRead=>({value:'',unit:'DB',frequency:'',device:'',conditions:''});
const asDraft=(reading:Reading|null):DraftRead|null=>reading?{
 ...reading,value:String(reading.value).replace('.',','),frequency:reading.frequency===null?'':String(reading.frequency).replace('.',','),
}:null;
const currentDate=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Yekaterinburg'}).format(new Date());

function editor(entry?:Step):Draft{
 return {entry,requestKey:crypto.randomUUID(),title:entry?.title??'',happenedOn:entry?.happenedOn??currentDate(),note:entry?.note??'',
  beforeVersionId:entry?.beforeVersionId??'',afterVersionId:entry?.afterVersionId??'',before:asDraft(entry?.before??null),after:asDraft(entry?.after??null)};
}
function numberInput(value:string,label:string){
 const input=value.trim();
 if(!/^\d+(?:[.,]\d+)?$/.test(input))throw new Error('Проверьте поле «'+label+'».');
 return Number(input.replace(',','.'));
}
function payload(reading:DraftRead|null,title:string){
 if(!reading)return null;
 return {...reading,value:numberInput(reading.value,'Значение '+title),
  frequency:reading.frequency.trim()?numberInput(reading.frequency,'Частота '+title):null};
}

function ReadPreview({caption,label,reading}:{caption:string;label:string|null;reading:Reading|null}){
 return <div className="garage-project-reading">
  <small>{caption}</small>
  <strong>{label??'Версия не выбрана'}</strong>
  {reading?<><b>{decimal.format(reading.value)} <small>{units[reading.unit]}</small></b>
   <span>{[reading.device,reading.frequency!==null?decimal.format(reading.frequency)+' Гц':null].filter(Boolean).join(' · ')}</span>
   {reading.conditions&&<small>{reading.conditions}</small>}</>:<span>Без замера</span>}
 </div>;
}

function ProjectCard({step,onEdit,editing}:{step:Step;onEdit:()=>void;editing:boolean}){
 const compared=step.delta;
 const direction=compared?(compared.value>0?'+':'')+decimal.format(compared.value)+' '+units[compared.unit]:null;
 return <article className="garage-project-card">
  <div className="garage-journal-heading"><div><time dateTime={step.happenedOn}>{date.format(new Date(step.happenedOn))}</time>
   <h3>{step.title}</h3></div><button type="button" className="secondary-button" disabled={editing} onClick={onEdit} aria-label={'Изменить этап: '+step.title}>Изменить</button></div>
  {step.note&&<p className="garage-project-note">{step.note}</p>}
  {(step.beforeVersionLabel||step.afterVersionLabel)&&<div className="garage-project-comparison">
   <ReadPreview caption="До" label={step.beforeVersionLabel} reading={step.before}/>
   <ReadPreview caption="После" label={step.afterVersionLabel} reading={step.after}/>
  </div>}
  {direction&&<p className="garage-project-delta"><Gauge size={18} aria-hidden/>Разница: <strong>{direction}</strong></p>}
  {!direction&&step.before&&step.after&&<p className="muted">Без сравнения: проверьте, совпадают ли единицы, прибор, частота и условия.</p>}
 </article>;
}

function ReadFields({side,caption,draft,change,options,optionState,copy}:{side:Side;caption:string;draft:Draft;change:(next:Draft)=>void;
 options:Choice[];optionState:ReactNode;copy?:()=>void}){
 const reading=draft[side],versionKey=side==='before'?'beforeVersionId':'afterVersionId';
 const oldLabel=side==='before'?draft.entry?.beforeVersionLabel:draft.entry?.afterVersionLabel;
 const id=draft[versionKey];
 const apply=(fields:Partial<DraftRead>)=>{if(reading)change({...draft,[side]:{...reading,...fields}})};
 return <fieldset className="garage-project-fields">
  <legend>{caption}</legend>
  <label>Версия системы<select aria-label={'Версия системы '+caption.toLowerCase()} value={id}
   required={Boolean(reading)} onChange={event=>change({...draft,[versionKey]:event.target.value})}>
   <option value="">Не выбрана</option>
   {id&&!options.some(item=>item.id===id)&&<option value={id}>{oldLabel??'Сохранённая версия'}</option>}
   {options.map(item=><option key={item.id} value={item.id}>{item.label}</option>)}
  </select></label>
  {optionState}
  {!reading?<button type="button" className="secondary-button" onClick={()=>change({...draft,[side]:blankReading()})}>
   <Plus size={16} aria-hidden/> Добавить замер {caption.toLowerCase()}
  </button>:<>
   {copy&&<button type="button" className="secondary-button" onClick={copy}>Повторить условия «до»</button>}
   <div className="garage-project-input-pair">
    <label>Значение {caption.toLowerCase()}<input inputMode="decimal" required value={reading.value} maxLength={9}
     placeholder="150,25" onChange={event=>apply({value:event.target.value})}/></label>
    <label>Единица<select aria-label={'Единица '+caption.toLowerCase()} value={reading.unit}
     onChange={event=>apply({unit:event.target.value as Unit})}><option value="DB">дБ</option><option value="MPS">м/с</option></select></label>
   </div>
   <label>Прибор<input aria-label={'Прибор '+caption.toLowerCase()} required value={reading.device} maxLength={80}
    placeholder="Например, Term-LAB" onChange={event=>apply({device:event.target.value})}/></label>
   <label>Частота, Гц<input aria-label={'Частота '+caption.toLowerCase()} inputMode="decimal" value={reading.frequency}
    maxLength={9} placeholder="Необязательно" onChange={event=>apply({frequency:event.target.value})}/></label>
   <label>Условия<input aria-label={'Условия '+caption.toLowerCase()} value={reading.conditions} maxLength={240}
    placeholder="Положение датчика, двери, режим" onChange={event=>apply({conditions:event.target.value})}/></label>
   <button type="button" className="secondary-button" onClick={()=>change({...draft,[side]:null})}>Убрать замер {caption.toLowerCase()}</button>
  </>}
 </fieldset>;
}

export default function MemberGarageProject({carId,go}:{carId:string;go:(path:string)=>void}){
 const [page,setPage]=useState(0),[draft,setDraft]=useState<Draft|null>(null);
 const base=journalCarPath(carId)+'/project',titleId=useId(),editorId=useId();
 const {data,error,refresh}=useJournalPage<Step>(base+'?page='+page);
 const [choices,setChoices]=useState<Choice[]|null>(null),[choicesError,setChoicesError]=useState(false),[retryOptions,setRetryOptions]=useState(0);
 const [choicesPage,setChoicesPage]=useState(0),[moreChoices,setMoreChoices]=useState(false),[loadingChoices,setLoadingChoices]=useState(false);
 const open=(entry?:Step)=>{setFailure('');setFeedback('');setChoices(null);setChoicesPage(0);setDraft(editor(entry))};
 const [busy,setBusy]=useState(false),[feedback,setFeedback]=useState(''),[failure,setFailure]=useState('');
 const formTitle=useRef<HTMLHeadingElement>(null),addButton=useRef<HTMLButtonElement>(null),problem=useRef<HTMLParagraphElement>(null);
 const editing=Boolean(draft);
 useEffect(()=>{
  if(!editing)return;
  let live=true;
  setChoicesError(false);setLoadingChoices(true);
  apiGet<JournalPage<Choice>>(base+'/versions?page='+choicesPage).then(result=>{
   if(!live)return;
   setChoices(current=>{
    if(!choicesPage)return result.items;
    const merged=new Map((current??[]).map(item=>[item.id,item]));
    for(const item of result.items)merged.set(item.id,item);
    return [...merged.values()];
   });
   setMoreChoices(result.hasMore);
  },()=>{if(live)setChoicesError(true)}).finally(()=>{if(live)setLoadingChoices(false)});
  return()=>{live=false};
 },[base,editing,choicesPage,retryOptions]);
 useEffect(()=>{if(editing)formTitle.current?.focus()},[editing]);
 useEffect(()=>{if(failure)problem.current?.focus()},[failure]);

 async function save(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(!draft||busy)return;
  setBusy(true);setFailure('');setFeedback('');
  try{
   const body={title:draft.title,happenedOn:draft.happenedOn,note:draft.note,
    beforeVersionId:draft.beforeVersionId||null,afterVersionId:draft.afterVersionId||null,
    before:payload(draft.before,'до'),after:payload(draft.after,'после')};
   if(draft.entry)await apiPatch<Step>(base+'/'+uid(draft.entry.id),{...body,version:draft.entry.version});
   else await apiPost<Step>(base,{...body,requestKey:draft.requestKey});
   setDraft(null);setPage(0);setFeedback('Этап проекта сохранён.');refresh();requestAnimationFrame(()=>addButton.current?.focus());
  }catch(e){setFailure(journalMessage(e,'Не удалось сохранить этап. Заполненные поля не сброшены.'))}
  finally{setBusy(false)}
 }
 if(!data&&!error)return null;
 if(!data&&error)return <section className="participant-section garage-project"><h2>Проект машины</h2>
  <p role="alert">Не удалось загрузить этапы.</p><button className="secondary-button" onClick={refresh}>Повторить</button></section>;
 if(!data?.enabled)return null;

 const optionState=choicesError?<button type="button" className="secondary-button" onClick={()=>setRetryOptions(n=>n+1)}>Повторить загрузку версий</button>:choices===null?
  <small role="status">Загружаем версии…</small>:choices.length===0?
  <button type="button" className="secondary-button" onClick={()=>go('/participant/configurations?carId='+uid(carId))}>Добавить оборудование <ArrowRight size={16} aria-hidden/></button>:null;
 return <section className="participant-section garage-project" aria-labelledby={titleId}>
  <header className="garage-journal-heading">
   <div><span className="eyebrow">USD GARAGE</span><h2 id={titleId}>Проект машины</h2>
    <p>Этапы сборки, версии системы и личные замеры до и после.</p></div>
   <button ref={addButton} type="button" className="primary-button" disabled={editing} onClick={()=>open()}>
    <Plus size={18} aria-hidden/> Новый этап
   </button>
  </header>
  <p className="garage-project-private"><LockKeyhole size={16} aria-hidden/> Замеры приватны и не идут в зачёт или рекорды. Организатор увидит только замер, который вы передадите на проверку.</p>
  {feedback&&<p role="status">{feedback}</p>}
  {failure&&<p tabIndex={-1} ref={problem} role="alert" className="garage-journal-warning">{failure}</p>}
  {draft&&<form className="garage-project-form" onSubmit={event=>void save(event)} aria-labelledby={editorId}>
   <h3 ref={formTitle} tabIndex={-1} id={editorId}>{draft.entry?'Изменить этап':'Новый этап сборки'}</h3>
   <fieldset disabled={busy} className="garage-project-form-controls">
    <div className="garage-project-input-pair">
     <label>Название этапа<input required value={draft.title} maxLength={120} placeholder="Например, поставили новый короб"
      onChange={event=>setDraft({...draft,title:event.target.value})}/></label>
     <label>Дата этапа<input type="date" required value={draft.happenedOn} min="2000-01-01" max="2099-12-31"
      onChange={event=>setDraft({...draft,happenedOn:event.target.value})}/></label>
    </div>
    <label>Что изменили<textarea rows={3} value={draft.note} maxLength={1200} placeholder="Необязательно"
     onChange={event=>setDraft({...draft,note:event.target.value})}/></label>
    <div className="garage-project-comparison">
     <ReadFields side="before" caption="До" draft={draft} change={setDraft} options={choices??[]} optionState={optionState}/>
     <ReadFields side="after" caption="После" draft={draft} change={setDraft} options={choices??[]} optionState={null}
      copy={draft.before&&draft.after?()=>{if(draft.before&&draft.after)setDraft({...draft,after:{...draft.before,value:draft.after.value}})}:undefined}/>
    </div>
    {moreChoices&&!choicesError&&<button type="button" className="secondary-button" disabled={loadingChoices}
     onClick={()=>setChoicesPage(n=>n+1)}>{loadingChoices?'Загружаем…':'Загрузить ещё версии'}</button>}
    <div className="garage-journal-actions"><button type="submit" className="primary-button">{busy?'Сохраняем…':'Сохранить этап'}</button>
     <button type="button" className="secondary-button" onClick={()=>{setDraft(null);setFailure('');requestAnimationFrame(()=>addButton.current?.focus())}}>Отмена</button></div>
   </fieldset>
  </form>}
  {!data.items.length&&!draft&&<div className="garage-project-empty"><Wrench size={24} aria-hidden/><p>Начните с первой доработки. Замеры можно добавить позже.</p></div>}
  <div className="garage-project-list">{data.items.map(step=><div key={step.id}><ProjectCard step={step} editing={editing} onEdit={()=>{if(!busy)open(step)}}/>
   {!editing&&(step.before||step.after)&&<GarageLabRequest path={base+'/'+uid(step.id)+'/lab'} version={step.version} before={Boolean(step.before)} after={Boolean(step.after)}
    key={step.version}/>}</div>)}</div>
  {(page>0||data.hasMore)&&<nav className="garage-journal-actions" aria-label="Страницы проекта">
   <button type="button" className="secondary-button" disabled={!page||editing} onClick={()=>setPage(page-1)}>Назад</button>
   <button type="button" className="secondary-button" disabled={!data.hasMore||editing} onClick={()=>setPage(page+1)}>Дальше</button>
  </nav>}
 </section>;
}
