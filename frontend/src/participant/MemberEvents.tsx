import {useState} from 'react';
import {useViewState} from '../admin/view-state';
import MemberPushHistory from './MemberPushHistory';
import {AlertTriangle,ArrowUpRight,CheckCircle2,Trophy} from 'lucide-react';
import {memberEvents} from './member-events-model';
import {stageDate} from '../public/premium-model';

export default function MemberEvents({registrations,go,userId}:{registrations:any[];go:(path:string)=>void;userId:string}){
 const [expanded,setExpanded]=useState(false),events=memberEvents(registrations);
 const [seen,setSeen]=useViewState<string[]>('member-events:'+userId,[]),[onlyUnread,U]=useState(false);
 const signature=(event:typeof events[number])=>[event.id,event.title,event.date].join('|');
 const unread=events.filter(e=>!seen.includes(signature(e))),visible=onlyUnread?unread:events;
 const mark=(event:typeof events[number])=>setSeen(old=>[...new Set([...old,signature(event)])].slice(-500));
 return <><section className="participant-section member-events" aria-label="События по моим заявкам"><div className="participant-section-head"><div><span className="eyebrow">ВАШИ СОБЫТИЯ</span><h2>Что нового</h2><p>Текущие статусы заявок, опубликованные результаты и действия перед следующим стартом.</p></div></div>
 <div className="member-events-actions"><button type="button" className="secondary-button compact" aria-pressed={onlyUnread} onClick={()=>{U(v=>!v);setExpanded(false)}}>{onlyUnread?'Все события':'Новые ('+unread.length+')'}</button>{unread.length>0&&<button type="button" className="secondary-button compact" onClick={()=>setSeen(old=>[...new Set([...old,...events.map(signature)])].slice(-500))}>Отметить прочитанными</button>}</div>
 {!visible.length?<p>{onlyUnread?'Новых событий нет.':'Пока нет событий по вашим заявкам. После инспекции и публикации результатов они появятся здесь.'}</p>:<div className="member-event-list">{(expanded?visible:visible.slice(0,5)).map(event=>{const Icon=event.kind==='equipment'?AlertTriangle:event.kind==='result'?Trophy:CheckCircle2;return <article key={event.id} data-kind={event.kind}><Icon size={20} aria-hidden="true"/><div><strong>{event.title}{!seen.includes(signature(event))?' · Новое':''}</strong><small>{event.description}</small>{event.date&&<small>{stageDate(event.date)}</small>}</div><button type="button" className="secondary-button compact" onClick={()=>{mark(event);go('/participant/registration?registrationId='+encodeURIComponent(event.registrationId))}}>{event.kind==='equipment'?'Заполнить':'Открыть'}<ArrowUpRight size={15}/></button></article>})}</div>}
 {visible.length>5&&<button type="button" className="secondary-button compact" onClick={()=>setExpanded(value=>!value)}>{expanded?'Свернуть':'Все события ('+visible.length+')'}</button>}
 <small>Сводка текущих данных; прочтение сохраняется в этой вкладке браузера. Это не журнал доставки push или писем.</small>
 </section><MemberPushHistory userId={userId}/></>;
}
