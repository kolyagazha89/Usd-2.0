import {athleteSeries,type Point,type SportEntry} from '../public/athlete-model.ts';
import {publicResultUnit,publicResultValue} from '../public-result-utils.ts';

export type MemberProgressSeries={key:string;classId:string;className:string;direction:string;unit:string;rulesVersion:string|null;points:Point[]};
export const pointUnit=(p:Pick<Point,'unit'|'direction'|'className'>)=>publicResultUnit(p.unit,{name:p.className,direction:{name:p.direction}});
export const measuredValue=(p:Point)=>publicResultValue(p.value)+' '+pointUnit(p);
/** Start from the established eligible sport series (excludes BassRace), then
 * also partition by exact direction and rules. Never mix heterogeneous axes. */
export function memberProgressSeries(entries:SportEntry[]):MemberProgressSeries[]{
 const groups=new Map<string,MemberProgressSeries>();
 for(const series of athleteSeries(entries))for(const p of series.points){
  const rulesVersion=p.rulesVersion??null,key=JSON.stringify([p.classId,p.direction,p.unit,rulesVersion]);
  let group=groups.get(key);if(!group){group={key,classId:p.classId,className:p.className,direction:p.direction,unit:p.unit,rulesVersion,points:[]};groups.set(key,group)}group.points.push(p);
 }
 return [...groups.values()].map(group=>({...group,points:group.points.slice().sort((a,b)=>(progressDay(a.date)??'').localeCompare(progressDay(b.date)??'')||a.id.localeCompare(b.id))}));
}
export function progressDay(value:string){
 const m=value.match(/^(\d{4})-(\d{2})-(\d{2})(?:T|$)/);if(!m)return null;
 const date=new Date(Date.UTC(+m[1],+m[2]-1,+m[3]));
 return date.getUTCFullYear()===+m[1]&&date.getUTCMonth()===+m[2]-1&&date.getUTCDate()===+m[3]?`${m[1]}-${m[2]}-${m[3]}`:null;
}
export function progressDate(value:string,short=false){const day=progressDay(value);return day?day.slice(8,10)+'.'+day.slice(5,7)+'.'+(short?day.slice(2,4):day.slice(0,4)):'Дата не указана';}
export function progressSummary(points:Point[]){
 const latest=points.at(-1),previous=points.at(-2),best=points.reduce<Point|undefined>((current,p)=>!current||p.value>=current.value?p:current,undefined);
 const latestDay=latest&&progressDay(latest.date),previousDay=previous&&progressDay(previous.date);
 // The public payload supplies the stage date, not the timestamp of a run.
 // Do not infer the order of two runs held on the same/unknown date.
 const unknownDates=points.some(p=>!progressDay(p.date)),previousDateTied=!!previousDay&&points.filter(p=>progressDay(p.date)===previousDay).length>1;
 const delta=latest&&previous&&latestDay&&previousDay&&latestDay>previousDay&&!unknownDates&&!previousDateTied?latest.value-previous.value:null;
 return {latest,previous,best,delta,ambiguousOrder:!!previous&&delta===null,latestDayKnown:!!latestDay,latestDateTied:!!latestDay&&latestDay===previousDay,unknownDates};
}
export function progressDelta(value:number){const rounded=Math.round(value*1000)/1000;return (rounded>0?'+':'')+publicResultValue(Object.is(rounded,-0)?0:rounded);}
export function progressSeriesLabel(series:MemberProgressSeries,all:MemberProgressSeries[]){
 const base=series.direction+' · '+series.className+' · '+pointUnit(series);
 const duplicates=all.filter(other=>other.direction===series.direction&&other.className===series.className&&pointUnit(other)===pointUnit(series)).length>1;
 return base+(series.rulesVersion?' · регл. '+series.rulesVersion:duplicates?' · редакция не указана':'');
}
/** Human-readable ticks, never duplicate labels at the site's 0.001 precision.
 * Domain belongs to the whole filtered series so changing a page never rescales it. */
export function progressAxis(values:number[]){
 const finite=values.filter(v=>Number.isFinite(v)&&v>=0);if(!finite.length)return {min:0,max:1,ticks:[0,.25,.5,.75,1]};
 let lo=finite.reduce((a,b)=>Math.min(a,b)),hi=finite.reduce((a,b)=>Math.max(a,b));
 if(lo===hi){const pad=Math.max(.002,Math.min(1,hi*.005));lo=Math.max(0,lo-pad);hi+=pad;}
 const raw=Math.max(.001,(hi-lo)/4),power=10**Math.floor(Math.log10(raw)),ratio=raw/power;
 const step=Math.max(.001,([1,2,2.5,5,10].find(n=>n>=ratio)??10)*power);
 let low=Math.max(0,Math.floor(lo/step+1e-10)*step),high=Math.ceil(hi/step-1e-10)*step;
 if(high<=low)high=low+step;
 const count=Math.max(1,Math.min(12,Math.round((high-low)/step))),ticks=Array.from({length:count+1},(_,i)=>Number((low+i*step).toFixed(12)));
 // Guard against rounding below the true point extrema; coordinates remain exact.
 const min=finite.reduce((value,v)=>Math.min(value,v),ticks[0]),max=finite.reduce((value,v)=>Math.max(value,v),ticks.at(-1)!);
 return {min,max,ticks};
}
/** Join only dates whose chronological order is supported by the payload.
 * All markers remain visible; ambiguous/undated points never get an invented line. */
export function progressLineSegments(visible:Point[],all:Point[]){
 const counts=new Map<string,number>();for(const p of all){const day=progressDay(p.date);if(day)counts.set(day,(counts.get(day)??0)+1)}
 const segments:Point[][]=[];let current:Point[]=[];
 for(let i=1;i<visible.length;i++){const a=visible[i-1],b=visible[i],aDay=progressDay(a.date),bDay=progressDay(b.date);
  if(aDay&&bDay&&aDay<bDay&&counts.get(aDay)===1&&counts.get(bDay)===1){if(!current.length)current=[a];current.push(b)}
  else if(current.length){segments.push(current);current=[]}
 }
 if(current.length)segments.push(current);return segments;
}
export function progressWindow(points:Point[],width:number,olderPages:number,gutter=84){
 const capacity=Math.max(2,Math.min(12,Math.floor((Math.max(260,width)-gutter)/62)+1));
 const maxPage=Math.max(0,Math.ceil(points.length/capacity)-1),page=Math.max(0,Math.min(maxPage,olderPages));
 const end=points.length-page*capacity,start=Math.max(0,end-capacity);
 return {points:points.slice(start,end),start,end,page,maxPage,capacity};
}
