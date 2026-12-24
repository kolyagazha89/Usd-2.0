import {useEffect,useRef,useState, type FormEvent} from 'react';
import SportFormSteps from '../achievements/SportFormSteps';
import AthletePicker,{type ClassificationAthlete} from './ClassificationAthletePicker';
import {apiPost} from '../api';
import {usePublicResource} from '../public/use-public-resource';

type Filters = {years:number[];classes:{id:string;name:string;direction:{name:string}}[]};
type Edition = {id:string; publishedAt:string|null; closedAt:string|null; season:{year:number}; protocolUrl:string;
 class:{name:string;direction:{name:string}}; entries:{place:number;participant:ClassificationAthlete|null}[]};
type Preview = Edition & {currentId:string|null};
type History = {id:string;action:string;createdAt:string;metadata:{reason?:string}|null;user:{name:string|null;email:string}|null};
const endpoint='/sport-achievements/classifications';
const participantLabel=(participant:Edition['entries'][number]['participant'])=>participant?participant.lastName+' '+participant.firstName:'Профиль удалён';
const historyLabels: Record<string,string> = {
 SEASON_CLASSIFICATION_PREVIEWED:'Предпросмотр создан',
 SEASON_CLASSIFICATION_PUBLISHED:'Опубликовано',
 SEASON_CLASSIFICATION_SUPERSEDED:'Заменено новой редакцией',
 SEASON_CLASSIFICATION_WITHDRAWN:'Публикация отозвана',
};

function ClassificationHistory({id}:{id:string}){
 const history=usePublicResource<History[]>(endpoint+'/'+encodeURIComponent(id)+'/history');
 return <>
  {history.loading&&<p role="status">Загружаем журнал…</p>}
  {history.failed&&<button className="secondary-button" type="button" onClick={history.retry}>Повторить загрузку журнала</button>}
  {!!history.data?.length&&<ol>{history.data.map(row=><li key={row.id}>
   {historyLabels[row.action]??row.action} · <time dateTime={row.createdAt}>{new Date(row.createdAt).toLocaleString('ru-RU')}</time>
   {row.user&&' · '+(row.user.name||row.user.email)}
   {row.metadata?.reason&&<p>{row.metadata.reason}</p>}
  </li>)}</ol>}
 </>;
}

export default function SeasonClassificationPanel(){
 const [step,setStep]=useState(0),[year,setYear]=useState(''),[classId,setClassId]=useState('');
 const stepRef=useRef<HTMLHeadingElement>(null);
 useEffect(()=>{if(step>0)stepRef.current?.focus();},[step]);
 const [url,setUrl]=useState(''),[places,setPlaces]=useState<Array<ClassificationAthlete|null>>([null,null,null]);
 const [draft,setDraft]=useState<Preview>(),[confirmed,setConfirmed]=useState(false);
 const [history,setHistory]=useState(''),[revoking,setRevoking]=useState(''),[reason,setReason]=useState('');
 const [feedback,setFeedback]=useState<{success:boolean;message:string}>();
 const [busy,setBusy]=useState(false);
 const filters=usePublicResource<Filters>('/sport-achievements/filters');
 const editions=usePublicResource<Edition[]>(year&&classId?endpoint+'/editions?'+new URLSearchParams({year,classId}):'');
 const reset=()=>{setDraft(undefined);setConfirmed(false);setFeedback(undefined);};
 async function run(action:()=>Promise<void>){
  setBusy(true);setFeedback(undefined);
  try{await action();}
  catch(error){setFeedback({success:false,message:error instanceof Error?error.message:'Не удалось сохранить классификацию'});}
  finally{setBusy(false);}
 }
 function preview(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(step===0){setFeedback(undefined);setStep(1);return;}
  if(!places[0]){setFeedback({success:false,message:'Выберите спортсмена, занявшего первое место.'});return;}
  const entries=places.flatMap((person,index)=>person?[{participantId:person.id,place:index+1}]:[]);
  if(entries.some((entry,index)=>entry.place!==index+1)){
   setFeedback({success:false,message:'Заполните места по порядку, без пропусков.'});return;
  }
  void run(async()=>{
   const existing=editions.data?.find(row=>!row.publishedAt&&!row.closedAt&&row.protocolUrl===url.trim()&&
    row.entries.length===entries.length&&row.entries.every((entry,index)=>entry.place===entries[index].place&&entry.participant?.id===entries[index].participantId));
   setDraft(existing?{...existing,currentId:editions.data?.find(row=>row.publishedAt&&!row.closedAt)?.id??null}
    :await apiPost<Preview>(endpoint+'/preview',{year,classId,protocolUrl:url.trim(),entries}));
   setConfirmed(false);setStep(2);editions.retry();
  });
 }
 return <section className="panel external-achievements" aria-labelledby="season-classification-title">
  <h2 id="season-classification-title">Итоговые классификации</h2>
   <p>Выберите зачёт, перенесите подиум из итогового протокола и проверьте черновик. До публикации титулы не появятся в Зале славы.</p>
   {filters.loading&&<p role="status">Загружаем сезоны и классы…</p>}
   {filters.failed&&<button type="button" className="secondary-button" onClick={filters.retry}>Повторить загрузку фильтров</button>}
   <SportFormSteps steps={['Зачёт и протокол','Подиум','Публикация']} current={step}/>
   {step<2&&<form className="external-achievements__form usd-sport-form" onSubmit={preview} aria-busy={busy}>
    <h3 ref={stepRef} tabIndex={-1}>{step===0?'Зачёт и протокол':'Спортсмены на подиуме'}</h3>
    {step===0?<><label htmlFor="classification-year">Сезон</label>
    <select id="classification-year" required disabled={busy} value={year} onChange={event=>{setYear(event.target.value);reset();}}>
     <option value="">Выберите сезон</option>
     {filters.data?.years?.map(value=><option key={value}>{value}</option>)}
    </select>
    <label htmlFor="classification-class">Класс</label>
    <select id="classification-class" required disabled={busy} value={classId} onChange={event=>{setClassId(event.target.value);reset();}}>
     <option value="">Выберите класс</option>
     {filters.data?.classes?.map(value=><option key={value.id} value={value.id}>{value.direction.name} · {value.name}</option>)}
    </select>
    <label htmlFor="classification-source">Ссылка на утверждённый итоговый протокол</label>
    <input id="classification-source" type="url" required disabled={busy} maxLength={500} value={url}
     onChange={event=>{setUrl(event.target.value);reset();}}/>
    </>:<><p>Первое место обязательно. Второе и третье добавьте, если они есть в протоколе.</p>
    {places.map((person,index)=>(index===0||places[index-1]||person)&&<AthletePicker key={index} index={index} selected={person}
     busy={busy} unavailable={places.flatMap((other,rank)=>other&&rank!==index?[other.id]:[])}
     onChange={value=>{setPlaces(previous=>previous.map((old,rank)=>rank===index?value:old));reset();}}/>)}
    </>}
    <div className="external-achievements__actions">
     {step===1&&<button type="button" disabled={busy} className="secondary-button" onClick={()=>setStep(0)}>Назад</button>}
     <button type="submit" className="primary-button" disabled={busy}>{step===0?'Далее':'Сохранить черновик и проверить'}</button>
    </div>
   </form>}
   {step===2&&draft&&<div className="external-achievements__form usd-sport-form">
    <h3 ref={stepRef} tabIndex={-1}>Предпросмотр · {draft.season.year} · {draft.class.direction.name} · {draft.class.name}</h3>
    <ol>{draft.entries.map(row=><li key={row.place}>{participantLabel(row.participant)}</li>)}</ol>
    <a href={draft.protocolUrl}>Открыть итоговый протокол</a>
    {draft.currentId&&<p>Публикация заменит действующую редакцию этого класса. Предыдущая редакция сохранится в истории.</p>}
    <label className="external-achievements__consent">
     <input type="checkbox" checked={confirmed} disabled={busy} onChange={event=>setConfirmed(event.target.checked)}/>
     Подтверждаю места по утверждённому протоколу USD
    </label>
    <div className="external-achievements__actions"><button type="button" className="secondary-button" disabled={busy} onClick={()=>{setConfirmed(false);setStep(1);}}>Назад</button>
    <button type="button" className="primary-button" disabled={busy||!confirmed} onClick={()=>void run(async()=>{
     await apiPost(endpoint+'/'+encodeURIComponent(draft.id)+'/publish',{confirmed,currentId:draft.currentId});
     reset();setStep(0);editions.retry();setFeedback({success:true,message:'Классификация опубликована.'});
    })}>Опубликовать титулы</button></div>
   </div>}
   {feedback&&<p role={feedback.success?'status':'alert'}>{feedback.message}</p>}
   {feedback?.success&&<a href="/hall-of-fame?view=titles">Открыть Зал славы</a>}
   {editions.loading&&<p role="status">Загружаем историю публикаций…</p>}
   {editions.failed&&<button type="button" className="secondary-button" onClick={editions.retry}>Повторить загрузку истории публикаций</button>}
   {!!editions.data?.length&&<ul className="external-achievements__entries">{editions.data.map(row=><li key={row.id}>
    <strong>{row.closedAt?'Архивная редакция':row.publishedAt?'Опубликована':'Черновик'}</strong>
    <ol>{row.entries.map(entry=><li key={entry.place}>{participantLabel(entry.participant)}</li>)}</ol>
    {!row.publishedAt&&!row.closedAt&&<button type="button" className="secondary-button" disabled={busy} onClick={()=>{
     setUrl(row.protocolUrl);setPlaces([1,2,3].map(place=>row.entries.find(entry=>entry.place===place)?.participant??null));
     setDraft({...row,currentId:editions.data?.find(value=>value.publishedAt&&!value.closedAt)?.id??null});
     setConfirmed(false);setFeedback(undefined);setStep(2);
    }}>Продолжить черновик</button>}
    <button type="button" className="secondary-button" aria-expanded={history===row.id}
     onClick={()=>setHistory(history===row.id?'':row.id)}>Журнал классификации</button>
    {history===row.id&&<ClassificationHistory id={row.id}/>}
    {row.publishedAt&&!row.closedAt&&<button type="button" className="secondary-button" disabled={busy}
     onClick={()=>{setReason('');setRevoking(row.id);}}>Снять публикацию</button>}
    {row.id===revoking&&<form className="external-achievements__form" onSubmit={event=>{
     event.preventDefault();
     void run(async()=>{await apiPost(endpoint+'/'+encodeURIComponent(row.id)+'/withdraw',{reason});setRevoking('');editions.retry();
      setFeedback({success:true,message:'Публикация снята.'});});
    }}>
     <label htmlFor="classification-withdrawal">Причина снятия публикации</label>
     <textarea id="classification-withdrawal" required maxLength={500} value={reason} onChange={event=>setReason(event.target.value)}/>
     <button type="submit" className="secondary-button" disabled={busy||!reason.trim()}>Подтвердить снятие</button>
     <button type="button" className="secondary-button" onClick={()=>setRevoking('')}>Отмена</button>
    </form>}
   </li>)}</ul>}
 </section>;
}
