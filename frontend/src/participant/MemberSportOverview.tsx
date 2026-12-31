import AthleteCountryBadge from '../public/AthleteCountryBadge';
import type {ActiveDisqualification} from './disqualification-policy';
import MemberSportExport from './MemberSportExport';
import {Flag,Medal,Trophy,TrendingUp,Users} from 'lucide-react';
import {athleteSummary} from '../public/athlete-model';
import MemberSportProgress from './MemberSportProgress';
import {SeasonPerformance} from '../public/SportInsights';
import {publicResultUnit,publicResultValue} from '../public-result-utils';
import {memberSportEntries} from './member-sport-model';
import '../public/athlete-passport.css';
import './member-sport.css';

export default function MemberSportOverview({registrations,onHistory,disqualifications,representedCountry}:{registrations:any[];onHistory:()=>void;disqualifications?:ActiveDisqualification[];representedCountry?:unknown}){
 const entries=memberSportEntries(registrations,disqualifications),summary=athleteSummary(entries);
 const awards=[
  {label:'Дебют',detail:'Первый этап с результатом',earned:summary.stages>0,Icon:Flag},
  {label:'Победитель',detail:'Первое место в классе',earned:summary.wins>0,Icon:Trophy},
  {label:'На подиуме',detail:'Место в тройке',earned:summary.podiums>0,Icon:Medal},
  {label:'Ветеран USD',detail:'25 этапов с результатами',earned:summary.stages>=25,Icon:Users},
  {label:'Клуб 150+',detail:'150 дБ в SPL',earned:summary.points.some(p=>p.direction.trim().toUpperCase()==='SPL'&&p.unit==='DB'&&p.value>=150&&!/bass[ -]?race/i.test(p.className)),Icon:TrendingUp}
 ].filter(a=>a.earned);
 return <section className="ath-shell member-sport-overview" aria-label="Личная спортивная статистика">
  <header className="member-sport-heading"><div><span className="eyebrow">СПОРТИВНЫЙ ПАСПОРТ USD</span><h2>Мои выступления</h2><AthleteCountryBadge value={representedCountry} personal/><p>Динамика, достижения и история по опубликованным результатам. Даже если профиль или автомобиль скрыты.</p></div><button type="button" className="secondary-button compact" onClick={onHistory}>История участия</button></header>
  <div className="ath-panel member-sport-metrics"><div className="ath-metrics ath-profile-metrics">{[[summary.stages,'Этапов с результатом'],[summary.performances,'Выступлений'],[summary.wins,'Побед'],[summary.podiums,'Подиумов']].map(([value,label])=><div key={label} className="ath-metric"><strong>{Number(value).toLocaleString('ru-RU')}</strong><span>{label}</span></div>)}</div></div>
  {summary.bests.length>0&&<section className="ath-panel"><div className="ath-section-title"><Trophy size={22}/><h3>Личные лучшие измерения</h3></div><div className="ath-best-grid">{summary.bests.map(p=><div className="ath-best" key={p.direction+'|'+p.unit}><span>{p.direction}</span><strong>{publicResultValue(p.value)} <small>{publicResultUnit(p.unit,{name:p.className,direction:{name:p.direction}})}</small></strong><span>{p.className} · {p.stage}</span>{p.car&&<span>{p.car}</span>}</div>)}</div><small>Это ваши личные результаты, а не официальные рекорды чемпионата. BassRace не участвует в сравнении максимальных измерений.</small></section>}
  <MemberSportProgress entries={entries}/><SeasonPerformance points={summary.points}/><MemberSportExport points={summary.points}/>
  {awards.length>0&&<section className="ath-panel"><div className="ath-section-title"><Medal size={22}/><h3>Мои достижения</h3></div><div className="ath-awards">{awards.map(a=><div key={a.label}><a.Icon size={25}/><strong>{a.label}</strong><span>{a.detail}</span></div>)}</div><small>Автоматические спортивные достижения по опубликованным измерениям, не официальные титулы.</small></section>}
  {!summary.performances&&<section className="ath-panel member-sport-empty"><div className="ath-section-title"><TrendingUp size={22}/><h3>Первое выступление впереди</h3></div><p>После публикации первого результата здесь появятся личные лучшие измерения, график и достижения.</p></section>}
 </section>;
}
