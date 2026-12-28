import type {ActiveDisqualification} from './disqualification-policy';
import {useState} from 'react';
import {TrendingUp} from 'lucide-react';
import MemberSportProgress from './MemberSportProgress';
import {ConfigurationTimeline} from '../public/SportInsights';
import {athleteSummary} from '../public/athlete-model';
import {publicResultUnit,publicResultValue} from '../public-result-utils';
import {memberSportEntries} from './member-sport-model';
import {memberEntriesForCar} from './interface-filters';
import './interface-refresh.css';

export default function MemberCarSport({carId,registrations,disqualifications}:{carId:string;registrations:any[];disqualifications?:ActiveDisqualification[]}){
 const [expanded,setExpanded]=useState(false);
 const entries=memberSportEntries(memberEntriesForCar(registrations,carId),disqualifications),stats=athleteSummary(entries);
 return <section className="member-car-sport" aria-label="Спортивная история автомобиля" onClick={event=>event.stopPropagation()}>
  <div className="member-car-metrics"><span><strong>{stats.stages}</strong> этапов</span><span><strong>{stats.performances}</strong> замеров</span><span><strong>{stats.podiums}</strong> подиумов</span></div>
  {stats.bests.length>0&&<div className="member-car-bests">{stats.bests.map(point=><div key={point.direction+'|'+point.unit}><small>{point.direction}</small><strong>{publicResultValue(point.value)} {publicResultUnit(point.unit,{name:point.className,direction:{name:point.direction}})}</strong></div>)}</div>}
  {stats.performances>0?<><button type="button" className="secondary-button compact member-car-progress-toggle" aria-expanded={expanded} onClick={()=>setExpanded(value=>!value)}><TrendingUp size={16}/>{expanded?'Свернуть историю':'Динамика и история замеров'}</button>{expanded&&<div className="ath-shell"><MemberSportProgress entries={entries}/><ConfigurationTimeline entries={entries}/><details className="member-car-history"><summary>Опубликованные замеры ({stats.performances})</summary><ul>{stats.points.slice().reverse().map(point=><li key={point.id}><div><strong>{point.stage}</strong><small>{point.className} · {point.date.slice(0,10)}{point.place!==null?' · '+point.place+' место':''}</small></div><b>{publicResultValue(point.value)} {publicResultUnit(point.unit,{name:point.className,direction:{name:point.direction}})}</b></li>)}</ul></details></div>}</>:<small>Опубликованных результатов пока нет</small>}
 </section>;
}
