import {useState,type ReactNode} from 'react';
import {ArrowUpRight,ArrowLeft,CarFront,AudioLines,Trophy,Speaker} from 'lucide-react';
import {Link,Photo,EmptyState} from './PremiumUI';
import {carName,personName} from './premium-model';
import {publicEntityPhotoSource} from './photo-source';
import {getPublicEntityPhotoUrl} from './public-entity-photo-url';
import {currentConfigurationVersion} from '../participant/member-readiness';
import {athleteSummary} from './athlete-model';
import {publicResultUnit,publicResultValue} from '../public-result-utils';
import {SportAwardList,useSportAwards} from './SportAwards';
import {carEntries,publicGarage} from './passport-model';
import './public-passports.css';
const photo=(c:any)=>publicEntityPhotoSource('CAR_PHOTO',c,getPublicEntityPhotoUrl);
const unit=(p:any)=>publicResultUnit(p.unit,{name:p.className,direction:{name:p.direction}});
function CarBest({entries}:{entries:any[]}){
 const best=athleteSummary(entries).bests;
 return best.length?<div className="passport-car-best">{best.map(p=><div key={p.direction+'|'+p.unit}><small>{p.direction}</small><strong>{publicResultValue(p.value)} <small>{unit(p)}</small></strong><span>{p.className}</span></div>)}</div>:null;
}
export function GarageCarDetail({car,person,entries=[],progress,pageTitle=false}:{car:any;person?:any;entries?:any[];progress?:ReactNode;pageTitle?:boolean}){
 const configs=(Array.isArray(car.configurations)?car.configurations:[]).filter((c:any)=>c.isActive!==false);
 const summary=athleteSummary(entries);
 const [limit,setLimit]=useState(16);
 const [showAwards,setShowAwards]=useState(false);
 const awards=useSportAwards(showAwards&&person?.id?
  '/sport-achievements/athlete/'+encodeURIComponent(person.id)+'?carId='+encodeURIComponent(car.id):'');
 return <div className="passport-shell"><section className="p-car-banner passport-hero passport-car-hero"><Photo kind="car" src={photo(car)} alt={carName(car)} className="passport-car-photo" fallback={<CarFront size={96} strokeWidth={1}/>}/><div className="passport-hero-copy"><span className="passport-kicker">USD / Паспорт автомобиля</span>{pageTitle?<h1>{carName(car)}</h1>:<h2>{carName(car)}</h2>}{person&&<p>{personName(person)}</p>}<p>{[car.color,person?.city,person?.team].filter(Boolean).join(' · ')}</p><CarBest entries={entries}/></div></section>
 {summary.performances>0&&<div className="passport-metrics">{[[summary.stages,'Этапов'],[summary.performances,'Выступлений'],[summary.wins,'Побед']].map(([n,label])=><div key={label}><strong>{n}</strong><span>{label}</span></div>)}</div>}
 <section className="passport-panel"><h3><AudioLines size={22}/> Аудиосистемы</h3>{configs.length?configs.map((c:any)=>{const v=currentConfigurationVersion(c);return <article className="passport-system" key={c.id}><header><h4>{c.name||'Аудиосистема'}</h4>{v?.version!=null&&<small>Версия {v.version}</small>}</header>{v?<><div className="passport-equipment">{[['headUnits','Головные устройства'],['audioComponents','Акустика'],['amplifiers','Усилители'],['batteries','Аккумуляторы'],['generators','Генераторы']].filter(([key])=>Array.isArray(v[key])&&v[key].length).map(([key,label])=><div key={key}><h5><Speaker size={16}/> {label}</h5>{v[key].map((e:any,i:number)=><div className="passport-equipment-row" key={e.id??i}><strong>{[e.brand,e.model].filter(Boolean).join(' ')||'Компонент'}</strong><small>{[e.quantity?e.quantity+' шт.':'',e.direction].filter(Boolean).join(' · ')}</small></div>)}</div>)}</div>{v.additionalDescription&&<p>{v.additionalDescription}</p>}</>:<p>Состав системы пока не опубликован.</p>}</article>}):<EmptyState title="Конфигурации пока не опубликованы"/>}</section>
 {progress}{summary.performances>0&&person?.id&&<section className="passport-panel">
  <h3>Достижения автомобиля</h3>
  <button type="button" className="u-btn u-quiet" aria-expanded={showAwards} onClick={()=>setShowAwards(value=>!value)}>
   {showAwards?'Скрыть достижения':'Показать достижения'}
  </button>
  {showAwards&&<SportAwardList awards={awards}/>}
 </section>}{summary.points.length>0&&<section className="passport-panel"><h3><Trophy size={22}/> История замеров</h3>{summary.points.slice(-limit).reverse().map(p=><div className="passport-result-row" key={p.id}><div><Link to={'/results?stageId='+encodeURIComponent(p.stageId)}>{p.stage}</Link><small>{p.direction} · {p.className}</small></div><div><strong>{publicResultValue(p.value)} {unit(p)}</strong><small>{p.place?p.place+' место':'Место не присвоено'}</small></div></div>)}{summary.points.length>limit&&<button type="button" className="u-btn u-quiet" onClick={()=>setLimit(value=>value+16)}>Показать ещё замеры</button>}</section>}</div>;
}
export default function AthleteGarage({person,selected,onSelect,renderProgress}:{person:any;selected:string;onSelect:(id:string)=>void;renderProgress:(entries:any[])=>ReactNode}){
 const cars=publicGarage<any>(person.cars??[]),active=cars.find(c=>c.id===selected),entries=person.registrations??[];
 if(active){const own=carEntries(entries,active.id);return <div className="passport-shell"><button type="button" className="passport-back" onClick={()=>onSelect('')}><ArrowLeft size={17}/> Все автомобили участника</button><GarageCarDetail key={active.id} car={active} person={person} entries={own} progress={renderProgress(own)}/></div>}
 return <section className="passport-shell"><div className="passport-panel"><span className="passport-kicker">USD / Гараж</span><h3>Автомобили участника</h3><p>Опубликованные автомобили, аудиосистемы и спортивная история.</p></div>{cars.length?<div className="passport-garage-grid">{cars.map(c=><button type="button" key={c.id} className="passport-car-card" onClick={()=>onSelect(c.id)}><Photo kind="car" src={photo(c)} alt={carName(c)} className="passport-car-cover" fallback={<CarFront size={72} strokeWidth={1}/>}/><div className="passport-card-copy"><div className="passport-card-title"><h3>{carName(c)}</h3><ArrowUpRight size={20}/></div>{c.color&&<small>{c.color}</small>}<CarBest entries={carEntries(entries,c.id)}/><span>Открыть паспорт автомобиля</span></div></button>)}</div>:<EmptyState title="Гараж пока закрыт">Владелец ещё не опубликовал автомобили.</EmptyState>}</section>;
}
