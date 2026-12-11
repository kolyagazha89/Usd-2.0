import {useState, type FormEvent} from 'react';
import {apiPost} from '../api';
import {usePublicResource} from '../public/use-public-resource';

type Filters = {years:number[];classes:{id:string;name:string;direction:{name:string}}[]};
type Edition = {id:string; publishedAt:string|null; closedAt:string|null; season:{year:number}; protocolUrl:string;
 class:{name:string;direction:{name:string}}; entries:{place:number;participant:{firstName:string;lastName:string}|null}[]};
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
 const [open,setOpen]=useState(false),[year,setYear]=useState(''),[classId,setClassId]=useState('');
 const [url,setUrl]=useState(''),[places,setPlaces]=useState(['','','']);
 const [draft,setDraft]=useState<Preview>(),[confirmed,setConfirmed]=useState(false);
 const [history,setHistory]=useState(''),[revoking,setRevoking]=useState(''),[reason,setReason]=useState('');
 const [feedback,setFeedback]=useState<{success:boolean;message:string}>();
 const [busy,setBusy]=useState(false);
 const filters=usePublicResource<Filters>(open?'/sport-achievements/filters':'');
 const editions=usePublicResource<Edition[]>(open&&year&&classId?endpoint+'/editions?'+new URLSearchParams({year,classId}):'');
 const reset=()=>{setDraft(undefined);setConfirmed(false);setFeedback(undefined);};
 async function run(action:()=>Promise<void>){
  setBusy(true);setFeedback(undefined);
  try{await action();}
  catch(error){setFeedback({success:false,message:error instanceof Error?error.message:'Не удалось сохранить классификацию'});}
  finally{setBusy(false);}
 }
 function preview(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  setDraft(undefined);setConfirmed(false);
  void run(async()=>{
   const entries=places.map((participantId,index)=>({participantId:participantId.trim(),place:index+1})).filter(row=>row.participantId);
   setDraft(await apiPost<Preview>(endpoint+'/preview',{year,classId,protocolUrl:url,entries}));
   editions.retry();
  });
 }
 return <section className="panel external-achievements" aria-labelledby="season-classification-title">
  <h2 id="season-classification-title">Итоговые классификации</h2>
  <button type="button" className="secondary-button" aria-expanded={open} onClick={()=>setOpen(!open)}>
   {open?'Скрыть классификации':'Управлять сезонными титулами'}
  </button>
  {open&&<>
   <p>Перенесите места из утверждённого протокола. Перед публикацией проверьте сезон, класс и имена спортсменов.</p>
   {filters.loading&&<p role="status">Загружаем сезоны и классы…</p>}
   {filters.failed&&<button type="button" className="secondary-button" onClick={filters.retry}>Повторить загрузку фильтров</button>}
   <form className="external-achievements__form" onSubmit={preview} aria-busy={busy}>
    <label htmlFor="classification-year">Сезон</label>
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
    {places.map((value,index)=><div key={index}>
     <label htmlFor={'classification-place-'+index}>Идентификатор спортсмена · {index+1}-е место</label>
     <input id={'classification-place-'+index} required={index===0} maxLength={120} disabled={busy} value={value} onChange={event=>{
      setPlaces(previous=>previous.map((old,i)=>i===index?event.target.value:old));reset();
     }}/>
    </div>)}
    <button type="submit" className="secondary-button" disabled={busy}>Проверить классификацию</button>
   </form>
   {draft&&<div>
    <h3>Предпросмотр · {draft.season.year} · {draft.class.direction.name} · {draft.class.name}</h3>
    <ol>{draft.entries.map(row=><li key={row.place}>{participantLabel(row.participant)}</li>)}</ol>
    <a href={draft.protocolUrl}>Открыть итоговый протокол</a>
    {draft.currentId&&<p>Публикация заменит действующую редакцию этого класса. Предыдущая редакция сохранится в истории.</p>}
    <label className="external-achievements__consent">
     <input type="checkbox" checked={confirmed} disabled={busy} onChange={event=>setConfirmed(event.target.checked)}/>
     Подтверждаю места по утверждённому протоколу USD
    </label>
    <button type="button" className="primary-button" disabled={busy||!confirmed} onClick={()=>void run(async()=>{
     await apiPost(endpoint+'/'+encodeURIComponent(draft.id)+'/publish',{confirmed,currentId:draft.currentId});
     reset();editions.retry();setFeedback({success:true,message:'Классификация опубликована.'});
    })}>Опубликовать титулы</button>
   </div>}
   {feedback&&<p role={feedback.success?'status':'alert'}>{feedback.message}</p>}
   {editions.loading&&<p role="status">Загружаем историю публикаций…</p>}
   {editions.failed&&<button type="button" className="secondary-button" onClick={editions.retry}>Повторить загрузку истории публикаций</button>}
   {!!editions.data?.length&&<ul className="external-achievements__entries">{editions.data.map(row=><li key={row.id}>
    <strong>{row.closedAt?'Архивная редакция':row.publishedAt?'Опубликована':'Предпросмотр'}</strong>
    <ol>{row.entries.map(entry=><li key={entry.place}>{participantLabel(entry.participant)}</li>)}</ol>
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
  </>}
 </section>;
}
