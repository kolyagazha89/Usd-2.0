import {SportBadge,type SportAwardKind} from './public/SportBadge';
import {ArrowUpRight} from 'lucide-react';
import {AdminEntityLink} from './admin/AdminEntityLink';
import {officialPlace, scoreUnit, protocolNumber} from './public/scoreboard-model';
import {Link as PublicLink} from './public/PremiumUI';
import {publicResultUnit, publicResultValue} from './public-result-utils';
import {getPublicEntityPhotoUrl} from './api';
import {displayCarName, displayPersonName} from './app-display';
export function PublicResultCards({rows,variant,go,gapFor,badges}:{rows:any[];variant:'live'|'latest'|'stage';go?:(path:string)=>void;gapFor?:(row:any)=>number|null;badges?:Map<string,SportAwardKind>}){
 return <div className={`public-result-grid public-result-grid-${variant}`}>{rows.map((r:any,i:number)=>{
  const participant=r.participant||r.registration?.participant;
  const name=[participant?.lastName,participant?.firstName,participant?.middleName].filter(Boolean).join(' ')||'Участник USD';
  const resultCar=r.registration?.car??r.car;
  const car=[resultCar?.brand,resultCar?.model].filter(Boolean).join(' ')||'Автомобиль не указан';
  const classItem=r.registrationClass?.class||r.class;
  const className=classItem?.name||'Класс не указан';
  const value=publicResultValue(r.value??r.score??r.result?.value??(typeof r.result==='string'||typeof r.result==='number'?r.result:null));
  const place=gapFor?officialPlace(r):r.place??r.position??null;
  const placeLabel=place!==null&&place!==undefined&&Number.isFinite(Number(place))?String(place).padStart(2,'0'):'—';
  const stageName=r.registration?.stage?.name||r.stage?.name||'';
  const stageDate=r.registration?.stage?.date||r.stage?.date;
  const stageId=r.registration?.stage?.id||r.stage?.id||r.stageId||r.registration?.stageId;
  const number=gapFor?protocolNumber(r):null;
  const context=[number?'№ '+String(number).padStart(3,'0'):null,stageName,stageDate?new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'short',year:'numeric'}).format(new Date(stageDate)):null].filter(Boolean).join(' · ');
  const target=stageId?'/results?stageId='+encodeURIComponent(String(stageId)):'/results';
  const interactive=Boolean(go&&variant!=='stage');
  const gap=gapFor?.(r)??null;
  const badge=badges?.get(r.id);
  const unit=gapFor?scoreUnit(r):publicResultUnit(r.unit||classItem?.unit,classItem);
  return <article className={"public-result-card"+(interactive?' is-interactive':'')} key={r.id||i} role={interactive?'link':undefined} tabIndex={interactive?0:undefined} aria-label={interactive?`Результат: ${className}, место ${placeLabel}. Открыть результаты этапа.`:undefined} onClick={interactive?()=>go?.(target):undefined} onKeyDown={interactive?(e)=>{if(e.target===e.currentTarget&&(e.key==='Enter'||e.key===' ')){e.preventDefault();go?.(target)}}:undefined}>
   <div className="public-result-card-top"><span className="public-result-place">{placeLabel}<small>МЕСТО</small></span><span className="public-result-class">{className}</span></div>
   <div className="public-result-measure"><strong>{value}</strong><span>{unit}</span>{gap!==null&&<small className="public-result-gap">{place===1&&gap===0?'Лидер':(gap===0?'':'−')+publicResultValue(gap)+' '+unit}</small>}</div>
   {badge&&<SportBadge kind={badge}/>}
   <div className="public-result-card-bottom"><div className="public-result-person">{variant==='stage'&&location.pathname.startsWith('/admin')?<AdminEntityLink kind="participant" id={participant?.id}><strong>{name}</strong></AdminEntityLink>:participant?.id&&participant.publicProfileAvailable===true?<PublicLink to={'/participants/'+encodeURIComponent(participant.id)} onClick={(e:React.MouseEvent<HTMLAnchorElement>)=>e.stopPropagation()} className="public-result-profile-link"><strong>{name}</strong></PublicLink>:<strong>{name}</strong>}<span>{variant==='stage'&&location.pathname.startsWith('/admin')?<AdminEntityLink kind="car" id={resultCar?.id??r.registration?.carId}>{car}</AdminEntityLink>:gapFor&&resultCar?.publicProfileAvailable===true&&resultCar?.id?<PublicLink className="score-car-link" to={'/cars/'+encodeURIComponent(resultCar.id)}>{car}</PublicLink>:car}</span>{context&&<span className="public-result-context">{context}</span>}</div>{interactive&&<ArrowUpRight className="public-result-arrow" aria-hidden size={16}/>}</div>
  </article>
 })}</div>;
}
export function PublicRecordCards({rows,go,badges}:{rows:any[];go:(path:string)=>void;badges?:Map<string,SportAwardKind>}){
 return <div className="public-record-grid">{rows.map((r:any,i:number)=>{
  const value=publicResultValue(r.value??r.result?.value);
  const participant=r.participant||r.result?.registration?.participant;
  const name=[participant?.lastName,participant?.firstName,participant?.middleName].filter(Boolean).join(' ')||'Участник USD';
  const car=[r.car?.brand,r.car?.model].filter(Boolean).join(' ')||[r.result?.registration?.car?.brand,r.result?.registration?.car?.model].filter(Boolean).join(' ')||'Автомобиль не указан';
  const photoUrl=participant?.id&&participant?.publicProfileAvailable===true&&participant?.photoUrl?getPublicEntityPhotoUrl('PARTICIPANT_PHOTO',participant.id):'';
  const badge=badges?.get(r.id);
  return <article className="public-record-card" key={r.id||i}>
   <div className="public-record-overline">{badge?<SportBadge kind={badge}/>:<span>USD / Рекорд</span>}</div>
   <div className="public-record-value">{value}<small>{publicResultUnit(r.unit||r.result?.unit||r.class?.unit,r.class||r.result?.registrationClass?.class)}</small></div>
   <div className="public-record-class">{r.class?.name||r.className||'Спортивный класс'}</div>
   <div className="public-record-divider"/>
   <div className="public-record-person-row">{photoUrl?<img className="public-record-avatar" src={photoUrl} alt={name} loading="lazy"/>:<span className="public-record-avatar public-record-avatar-placeholder">{String(name||'USD').slice(0,1).toUpperCase()}</span>}{participant?.id&&participant.publicProfileAvailable===true?<PublicLink to={'/participants/'+encodeURIComponent(participant.id)} className="public-record-person public-record-profile-link"><strong>{name}</strong></PublicLink>:<strong className="public-record-person">{name}</strong>}</div><span className="public-record-car">{car}</span>
   <span className="public-record-stage">{r.stage?.name||r.result?.registration?.stage?.name||'История USD'}</span>
  </article>
 })}</div>;
}
