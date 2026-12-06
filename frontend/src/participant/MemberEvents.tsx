import {useState} from 'react';
import {AlertTriangle,ArrowUpRight,CheckCircle2,Trophy} from 'lucide-react';
import {memberEvents} from './member-events-model';
import {stageDate} from '../public/premium-model';

export default function MemberEvents({registrations,go}:{registrations:any[];go:(path:string)=>void}){
 const [expanded,setExpanded]=useState(false),events=memberEvents(registrations);
 return <section className="participant-section member-events" aria-label="События по моим заявкам"><div className="participant-section-head"><div><span className="eyebrow">ВАШИ СОБЫТИЯ</span><h2>Что нового</h2><p>Текущие статусы заявок, опубликованные результаты и действия перед следующим стартом.</p></div></div>
 {!events.length?<p>Пока нет событий по вашим заявкам. После инспекции и публикации результатов они появятся здесь.</p>:<div className="member-event-list">{(expanded?events:events.slice(0,5)).map(event=>{const Icon=event.kind==='equipment'?AlertTriangle:event.kind==='result'?Trophy:CheckCircle2;return <article key={event.id} data-kind={event.kind}><Icon size={20} aria-hidden="true"/><div><strong>{event.title}</strong><small>{event.description}</small>{event.date&&<small>{stageDate(event.date)}</small>}</div><button type="button" className="secondary-button compact" onClick={()=>go('/participant/registration?registrationId='+encodeURIComponent(event.registrationId))}>{event.kind==='equipment'?'Заполнить':'Открыть'}<ArrowUpRight size={15}/></button></article>})}</div>}
 {events.length>5&&<button type="button" className="secondary-button compact" onClick={()=>setExpanded(value=>!value)}>{expanded?'Свернуть':'Все события ('+events.length+')'}</button>}
 <small>Сводка текущих данных, а не журнал доставки push или писем.</small>
 </section>;
}
