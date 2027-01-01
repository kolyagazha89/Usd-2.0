import {isPublicBassRaceClass} from '../public-result-utils.ts';
type AthleteCar={id?:string;brand?:string;model?:string;photoUrl?:string|null};
type Athlete={id?:string;firstName?:string;lastName?:string;middleName?:string;city?:string|null;team?:string|null;cars?:AthleteCar[]};
type Filters={query?:string;city?:string;team?:string;sort?:'name'|'city'|'cars'};
type ClassInfo={id?:string;name?:string;code?:string;unit?:string;direction?:{name?:string}};
export type SportEntry={id?:string;rulesVersion?:string|null;configurationVersion?:{id?:string;version?:number;configurationId?:string}|null;configurationSnapshot?:{configurationPending?:boolean;configurationId?:string;version?:number};stage?:{id?:string;date?:string;name?:string;season?:{year?:number}};car?:AthleteCar|null;classes?:{class?:ClassInfo}[];results?:{id?:string;value?:string|number|null;place?:number|null;unit?:string;registrationClass?:{class?:ClassInfo}}[]};
export type Point={registrationId?:string;id:string;stageId:string;date:string;stage:string;year:number|undefined;carId:string;car:string;classId:string;className:string;classCode?:string;direction:string;unit:string;value:number;place:number|null;configurationVersion?:number;rulesVersion?:string|null};
const norm=(s:unknown)=>String(s??'').trim().toLocaleLowerCase('ru').replace(/ё/g,'е');
export const isBassRacePoint=(p:Pick<Point,'className'|'classCode'|'direction'>)=>isPublicBassRaceClass({name:p.className,code:p.classCode,direction:{name:p.direction}});
const name=(p:Athlete)=>[p.lastName,p.firstName,p.middleName].filter(Boolean).join(' ');
export function filterAthletes<T extends Athlete>(people:T[],filters:Filters):T[]{
 const query=norm(filters.query).split(/\s+/).filter(Boolean);
 const result=people.filter(p=>{
  const hay=norm([name(p),p.city,p.team,...(p.cars??[]).map(c=>[c.brand,c.model].filter(Boolean).join(' '))].filter(Boolean).join(' '));
  return (!filters.city||p.city===filters.city)&&(!filters.team||p.team===filters.team)&&query.every(q=>hay.includes(q));
 });
 if(filters.sort==='name')result.sort((a,b)=>name(a).localeCompare(name(b),'ru'));
 if(filters.sort==='city')result.sort((a,b)=>(a.city||'\uffff').localeCompare(b.city||'\uffff','ru')||name(a).localeCompare(name(b),'ru'));
 if(filters.sort==='cars')result.sort((a,b)=>(b.cars?.length??0)-(a.cars?.length??0)||name(a).localeCompare(name(b),'ru'));
 return result;
}
export function athletePoints(entries:SportEntry[]):Point[]{
 const seen=new Set<string>(),points:Point[]=[];
 for(const entry of entries){
  if(!entry.stage?.id)continue;
  const classes=new Map((entry.classes??[]).flatMap(row=>row.class?.id?[[row.class.id,row.class] as const]:[]));
  for(const row of entry.results??[]){
   const cls=row.registrationClass?.class,listed=cls?.id?classes.get(cls.id):undefined,code=cls?.code??listed?.code;
   const unit=row.unit||cls?.unit||'',direction=isPublicBassRaceClass({...cls,code})||isPublicBassRaceClass(listed)?'BassRace':cls?.direction?.name||'';
   if(!row.id||seen.has(row.id)||row.value==null||String(row.value).trim()===''||!cls?.id||!direction||!unit)continue;
   const value=Number(row.value);if(!Number.isFinite(value)||value<0)continue;
   seen.add(row.id);
   points.push({registrationId:entry.id,id:row.id,stageId:entry.stage.id,date:entry.stage.date??'',stage:entry.stage.name??'Этап USD',year:entry.stage.season?.year,carId:entry.car?.id??'',car:[entry.car?.brand,entry.car?.model].filter(Boolean).join(' '),classId:cls.id,className:cls.name??'Класс USD',...(code?{classCode:code}:{}),direction,unit,value,rulesVersion:entry.rulesVersion,configurationVersion:entry.configurationSnapshot?.configurationPending?undefined:entry.configurationVersion?.version??entry.configurationSnapshot?.version,place:Number.isInteger(row.place)&&Number(row.place)>0?Number(row.place):null});
  }
 }
 return points.sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id));
}
export function athleteSummary(entries:SportEntry[]){
 const points=athletePoints(entries),bests=new Map<string,Point>();
 for(const p of points){
  if(isBassRacePoint(p))continue;
  const key=p.direction+'|'+p.unit,previous=bests.get(key);
  if(!previous||p.value>previous.value)bests.set(key,p);
 }
 return {stages:new Set(points.map(p=>p.stageId)).size,performances:points.length,wins:points.filter(p=>p.place===1).length,podiums:points.filter(p=>p.place!==null&&p.place<=3).length,bests:[...bests.values()],points};
}
export function athleteSeries(entries:SportEntry[]){
 const groups=new Map<string,{key:string;classId:string;className:string;direction:string;unit:string;points:Point[]}>();
 for(const p of athletePoints(entries)){
  if(isBassRacePoint(p))continue;
  const key=p.classId+'|'+p.unit+(p.rulesVersion?'|'+p.rulesVersion:'');
  if(!groups.has(key))groups.set(key,{key,classId:p.classId,className:p.className,direction:p.direction,unit:p.unit,points:[]});
  groups.get(key)!.points.push(p);
 }
 return [...groups.values()];
}

export function athleteDirectoryLabel(hasUsdAppearances:boolean|null|undefined){
 return hasUsdAppearances===true?'Выступает в USD':hasUsdAppearances===false?'Любитель автозвука':'Участник USD';
}
