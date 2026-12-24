import {registrationNumbers} from './registration-pass-utils';
import {memberSportEntries} from './member-sport-model';
import {athleteSummary} from '../public/athlete-model';
import {publicResultUnit,publicResultValue} from '../public-result-utils';
import './interface-refresh.css';

export default function MemberRegistrationSummary({registration}:{registration:any}){
 const cancelled=registration.status==='CANCELLED',numbers=registrationNumbers(registration),summary=athleteSummary(memberSportEntries([registration]));
 const showNumbers=!cancelled&&numbers.length>0&&!(registration.classes??[]).length;
 if(!showNumbers&&!summary.points.length)return null;
 return <div className="member-registration-summary">
  {showNumbers&&<div className="member-entry-numbers"><small>Номера участника</small><div>{numbers.map(n=><strong key={n}>{String(n).padStart(3,'0')}</strong>)}</div></div>}
  {summary.points.length>0&&<div className="member-entry-measurements"><small>Опубликованные результаты</small>{summary.points.map(point=><div key={point.id}><span>{point.className}{point.place!==null?' · '+point.place+' место':''}</span><b>{publicResultValue(point.value)} {publicResultUnit(point.unit,{name:point.className,direction:{name:point.direction}})}</b></div>)}</div>}
 </div>;
}
