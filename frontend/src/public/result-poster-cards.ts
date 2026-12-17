import type {Point} from './athlete-model.ts';
import type {ShareCard} from './poster-layout.ts';
import {publicResultUnit,publicResultValue} from '../public-result-utils.ts';

const dateFormat=new Intl.DateTimeFormat('ru-RU',{year:'numeric',month:'short',day:'numeric',timeZone:'UTC'});
const displayDay=(value:string)=>{
 const prefix=/^\d{4}-\d{2}-\d{2}/u.exec(value)?.[0];
 if(!prefix)return '';
 const date=new Date(prefix+'T00:00:00Z');
 return Number.isNaN(date.valueOf())?'':dateFormat.format(date);
};

/** Input is the consent-checked public passport's verified measurements.
 * Count an official podium once per athlete, class and stage, even with multiple attempts. */
export function resultAndSeasonCards(points:readonly Point[]){
 const unique=[...new Map(points.map(point=>[point.id,point])).values()].sort((a,b)=>
  b.date.localeCompare(a.date)||a.direction.localeCompare(b.direction,'ru')||
  a.className.localeCompare(b.className,'ru')||a.id.localeCompare(b.id),
 );
 const results:ShareCard[]=unique.map(p=>({
  id:'measurement-'+p.id,group:'Результаты',title:'Результат этапа',
  measure:publicResultValue(p.value)+' '+publicResultUnit(p.unit,{name:p.className,direction:{name:p.direction}}),
  detail:[p.direction+' · '+p.className,[p.stage,displayDay(p.date)].filter(Boolean).join(' · '),...(p.place?[p.place+'-е место']:[])],
  resultCarId:p.carId||undefined,resultPhotoOnly:true,
 }));
 const byYear=new Map<number,Point[]>();
 for(const point of unique){
  const year=point.year;
  if(!year||!Number.isInteger(year))continue;
  const rows=byYear.get(year)??[];
  rows.push(point);byYear.set(year,rows);
 }
 const seasons:ShareCard[]=[...byYear].sort(([a],[b])=>b-a).map(([year,rows])=>{
  const bestPlaces=new Map<string,number>();
  for(const p of rows){
   if(!p.place||p.place>3)continue;
   const key=p.stageId+'|'+p.classId;
   bestPlaces.set(key,Math.min(p.place,bestPlaces.get(key)??Infinity));
  }
  const wins=[...bestPlaces.values()].filter(place=>place===1).length;
  const stages=new Set(rows.map(p=>p.stageId)).size;
  return {id:'season-'+year,group:'Итоги сезонов',title:'Итоги сезона '+year,
   seasonStats:{year,stages,results:rows.length,wins,podiums:bestPlaces.size},
   detail:['Этапов: '+stages,'Результатов: '+rows.length,'Побед: '+wins+' · Подиумов: '+bestPlaces.size]};
 });
 return {results,seasons};
}
