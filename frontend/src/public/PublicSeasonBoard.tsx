import {useEffect,useState} from 'react';
import {apiGet} from '../api';
import {Link} from './PremiumUI';
import {publicResultValue,publicResultUnit} from '../public-result-utils';
type Group={key:string;className:string;direction:string;unit:string;total:number;rows:{participantId:string;name:string;value:number;stageId:string;stageName:string;place:number}[]};
type Board={year:number|null;years:number[];complete:boolean;stages:number;statistics:{participants:number;cities:number;teams:number;measurements:number};groups:Group[]};
export default function PublicSeasonBoard(){
 const [open,O]=useState(false),[year,Y]=useState(''),[group,G]=useState(''),[data,D]=useState<Board|null>(null),[loading,L]=useState(false),[error,E]=useState(false),[retry,R]=useState(0);
 useEffect(()=>{if(!open)return;let active=true;L(true);E(false);D(null);void apiGet<Board>('/results/season-board'+(year?'?year='+encodeURIComponent(year):'')).then(r=>{if(active)D(r)}).catch(()=>{if(active)E(true)}).finally(()=>{if(active)L(false)});return()=>{active=false}},[open,year,retry]);
 const active=data?.groups.find(g=>g.key===group)??data?.groups[0];
 return <section className="ath-panel usd-sport-insights"><div className="ath-section-title"><h3>Лучшие измерения сезона</h3></div><p>Сравнение в одном классе и единице измерения. Не официальный зачёт по очкам и не реестр рекордов. BassRace не входит в таблицу максимумов.</p><button className="u-btn u-quiet" type="button" aria-expanded={open} onClick={()=>O(v=>!v)}>{open?'Скрыть таблицу':'Открыть таблицу сезона'}</button>{open&&<>
 {loading&&<p role="status">Загружаем сезон…</p>}{error&&<p role="alert">Таблица недоступна. <button type="button" onClick={()=>R(v=>v+1)}>Повторить</button></p>}
 {data&&<><label>Сезон<select value={String(data.year??'')} onChange={e=>{Y(e.target.value);G('')}}>{data.years.length?data.years.map(y=><option key={y}>{y}</option>):<option value="">Нет опубликованных сезонов</option>}</select></label>
 {!data.complete?<p>Сезон превышает допустимый объём расчёта. Неполный рейтинг не публикуется.</p>:<><div className="ath-metrics">{[[data.stages,'Опубликованных этапов'],[data.statistics.participants,'Публичных участников'],[data.statistics.cities,'Городов в профилях'],[data.statistics.teams,'Команд в профилях'],[data.statistics.measurements,'Публичных измерений']].map(([value,label])=><div className="ath-metric" key={label}><strong>{value}</strong><span>{label}</span></div>)}</div>
 {active?<><label>Класс<select value={active.key} onChange={e=>G(e.target.value)}>{data.groups.map(g=><option value={g.key} key={g.key}>{g.direction} · {g.className} · {publicResultUnit(g.unit)}</option>)}</select></label><p>Лучшие 30 из {active.total} участников с разрешёнными к публикации результатами. При равном измерении места совпадают.</p><ol className="usd-season-board">{active.rows.map(row=><li key={row.participantId}><span>{row.place}</span><div><Link to={'/participants/'+encodeURIComponent(row.participantId)}>{row.name}</Link><small>{row.stageName}</small></div><strong>{publicResultValue(row.value)} {publicResultUnit(active.unit)}</strong></li>)}</ol></>:<p>Нет доступных для сравнения результатов.</p>}</>}</>}
 </>}</section>;
}
