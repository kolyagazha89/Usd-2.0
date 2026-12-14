import {useState,type FormEvent} from 'react';
import {apiPatch,apiPost} from '../api';
import {usePublicResource} from '../public/use-public-resource';
import {safeHref} from '../public/premium-model';

type Side='BEFORE'|'AFTER';
type Reading={unit:'DB'|'MPS';value:number;frequency:number|null;device:string;conditions:string};
type Confirmation={id:string;side:Side;reading:Reading;systemLabel:string;state:'PENDING'|'CONFIRMED'|'DECLINED';reviewNote:string|null;
 evidenceUrl:string;contextNote:string};
type QueueRow=Confirmation&{stepVersion:number;step:{title:string;version:number;happenedOn:string;car:{brand:string;model:string}}};
const sideLabel={BEFORE:'Замер до',AFTER:'Замер после'} as const;
const stateLabel={PENDING:'Передан организатору',CONFIRMED:'Подтверждён организатором, вне зачёта',DECLINED:'Не подтверждён'} as const;
const amount=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:3});

export function GarageLabRequest({path,version,before,after}:{path:string;version:number;before:boolean;after:boolean}){
 const [open,setOpen]=useState(false),[side,setSide]=useState<Side>(before?'BEFORE':'AFTER'),
  [url,setUrl]=useState(''),[note,setNote]=useState(''),[agreed,setAgreed]=useState(false);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const resource=usePublicResource<{items:Confirmation[]}>(open?path:'');
 const waiting=resource.data?.items??[];
 const available=(['BEFORE','AFTER'] as const).filter(key=>(key==='BEFORE'?before:after)&&!waiting.some(item=>item.side===key));
 const selected=available.includes(side)?side:available[0];
 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(!selected||!url.trim()||!agreed||busy)return;
  setBusy(true);setError('');setNotice('');
  try{
   await apiPost(path,{version,side:selected,evidenceUrl:url.trim(),note,acknowledged:true});
   setNotice('Замер передан организатору. В зачёт USD он не пойдёт.');setAgreed(false);setNote('');setUrl('');resource.retry();
  }catch(e){setError(e instanceof Error?e.message:'Не удалось отправить замер.')}
  finally{setBusy(false)}
 }
 return <div className="garage-project-lab">
  <button type="button" className="secondary-button" aria-expanded={open} onClick={()=>setOpen(!open)}>{open?'Скрыть проверку замеров':'Подтверждение замеров'}</button>
  {open&&<section aria-label="Подтверждение замеров USD Lab">
   <h4>USD Lab · вне зачёта</h4>
   <p>Личный замер остаётся в проекте. По запросу организатор может подтвердить его, но это не официальный протокол соревнований.</p>
   {resource.loading&&!resource.data&&<p role="status">Загружаем заявки…</p>}
   {resource.failed&&<p role="alert">Заявки недоступны. <button className="secondary-button" onClick={resource.retry}>Повторить</button></p>}
   {notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}
   {waiting.length>0&&<ul className="garage-journal-list">{waiting.map(row=><li key={row.id}><strong>{sideLabel[row.side]} · {stateLabel[row.state]}</strong>
    {row.reviewNote&&<p>{row.reviewNote}</p>}</li>)}</ul>}
   {selected&&resource.data&&<form className="garage-project-form" aria-label="Передать личный замер" onSubmit={event=>void submit(event)}>
    <label>Какой замер<select value={selected} disabled={busy} onChange={event=>setSide(event.target.value as Side)}>
     {available.map(key=><option value={key} key={key}>{sideLabel[key]}</option>)}
    </select></label>
    <label>HTTPS-ссылка на подтверждение<input type="url" required maxLength={500} value={url} onChange={event=>setUrl(event.target.value)} disabled={busy}/></label>
    <label>Что проверять<input maxLength={400} value={note} onChange={event=>setNote(event.target.value)} disabled={busy} placeholder="Необязательно"/></label>
    <label className="garage-lab-consent"><input type="checkbox" checked={agreed} onChange={event=>setAgreed(event.target.checked)} disabled={busy}/>
     Передаю организатору этот замер и ссылку для проверки. Замер не будет публичным.</label>
    <button className="primary-button" type="submit" disabled={busy||!agreed||!url.trim()}>Передать организатору</button>
   </form>}
  </section>}
 </div>;
}

export function GarageLabDesk(){
 const [page,setPage]=useState(0),[choice,setChoice]=useState<{id:string;state:'CONFIRMED'|'DECLINED'}|null>(null);
 const [note,setNote]=useState(''),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState('');
 const path='/garage-journal/admin/lab';
 const resource=usePublicResource<{items:QueueRow[];hasMore:boolean}>(path+'?page='+page);
 async function decide(event:FormEvent<HTMLFormElement>,id:string){
  event.preventDefault();
  if(!choice||choice.id!==id||busy||!note.trim())return;
  setBusy(true);setNotice('');setError('');
  try{
   await apiPatch(path+'/'+encodeURIComponent(id),{state:choice.state,note});
   setNotice(choice.state==='CONFIRMED'?'Замер подтверждён вне зачёта.':'Решение сохранено.');setChoice(null);setNote('');resource.retry();
  }catch(e){setError(e instanceof Error?e.message:'Не удалось принять решение.');resource.retry()}
  finally{setBusy(false)}
 }
 return <section aria-label="Проверка замеров USD Lab">
  <h2>USD Lab · личные замеры</h2><p>Подтверждение не меняет регламенты, допуск, LIVE, протоколы или рекорды.</p>
  {resource.loading&&!resource.data&&<p role="status">Загружаем замеры…</p>}
  {resource.failed&&<p role="alert">Замеры недоступны. <button className="secondary-button" onClick={resource.retry}>Повторить</button></p>}
  {notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}
  {resource.data?.items.length===0&&<p>Новых заявок нет.</p>}
  <ul className="garage-journal-list">{resource.data?.items.map(row=>{
   const href=safeHref(row.evidenceUrl),stale=row.stepVersion!==row.step.version;
   return <li key={row.id}><h3>{row.step.car.brand} {row.step.car.model} · {row.step.title}</h3>
    <p>{sideLabel[row.side]} · {row.systemLabel} · {row.step.happenedOn}</p>
    <p>{amount.format(row.reading.value)} {row.reading.unit==='DB'?'дБ':'м/с'}{row.reading.frequency?' · '+row.reading.frequency+' Гц':''} · {row.reading.device}</p>
    <p>{row.reading.conditions}{row.contextNote?' · '+row.contextNote:''}</p>
    {href&&<a href={href} target="_blank" rel="noopener noreferrer" className="secondary-button">Открыть подтверждение</a>}
    {stale&&<p>Этап изменён после отправки. Эту версию нельзя подтвердить.</p>}
    <div className="garage-journal-actions">
     {!stale&&<button type="button" className="primary-button" disabled={busy} onClick={()=>{setChoice({id:row.id,state:'CONFIRMED'});setNote('')}}>Подтвердить вне зачёта</button>}
     <button type="button" className="secondary-button" disabled={busy} onClick={()=>{setChoice({id:row.id,state:'DECLINED'});setNote('')}}>Не подтверждать</button>
    </div>
    {choice?.id===row.id&&<form className="garage-journal-form" onSubmit={event=>void decide(event,row.id)}>
     <label>Основание решения<textarea rows={2} maxLength={400} required value={note} disabled={busy} onChange={event=>setNote(event.target.value)}/></label>
     <button className="primary-button" type="submit" disabled={busy||!note.trim()}>Сохранить решение</button>
     <button className="secondary-button" type="button" disabled={busy} onClick={()=>setChoice(null)}>Отмена</button>
    </form>}
   </li>;
  })}</ul>
  {(page>0||resource.data?.hasMore)&&<nav className="garage-journal-actions" aria-label="Страницы проверки замеров">
   <button className="secondary-button" disabled={!page||busy} onClick={()=>setPage(value=>value-1)}>Назад</button>
   <button className="secondary-button" disabled={!resource.data?.hasMore||busy} onClick={()=>setPage(value=>value+1)}>Дальше</button>
  </nav>}
 </section>;
}
