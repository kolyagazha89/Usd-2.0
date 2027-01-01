import {isBassRaceStageOption,nextRegistrationClassIds,type StageClassChoice,registrationDirectionKey} from './registration-classes.ts';
export type RegistrationDraft={carId:string;configurationId:string;classIds:string[];savedAt:number};
const lifetime=24*60*60*1000;
const key=(userId:string,stageId:string)=>'usd:registration-draft:'+encodeURIComponent(userId)+':'+encodeURIComponent(stageId);
export function parseRegistrationDraft(raw:string|null,now=Date.now()):RegistrationDraft|null{
 try{const x=JSON.parse(raw??'null');if(!x||typeof x.carId!=='string'||!x.carId||typeof x.configurationId!=='string'||!Number.isFinite(x.savedAt)||x.savedAt>now||now-x.savedAt>lifetime||!Array.isArray(x.classIds)||x.classIds.length>100||!x.classIds.every((id:unknown)=>typeof id==='string'&&id.length>0&&id.length<=200))return null;
 return {carId:x.carId,configurationId:x.configurationId,classIds:[...new Set<string>(x.classIds)],savedAt:x.savedAt}}catch{return null}
}
export function readRegistrationDraft(userId:string,stageId:string):RegistrationDraft|null{try{return parseRegistrationDraft(sessionStorage.getItem(key(userId,stageId)))}catch{return null}}
export function saveRegistrationDraft(userId:string,stageId:string,value:Omit<RegistrationDraft,'savedAt'>){try{sessionStorage.setItem(key(userId,stageId),JSON.stringify({carId:value.carId,configurationId:value.configurationId,classIds:value.classIds,savedAt:Date.now()}))}catch{}}
export function clearRegistrationDraft(userId:string,stageId:string){try{sessionStorage.removeItem(key(userId,stageId))}catch{}}
export function restoreDraftClasses(ids:string[],classes:(StageClassChoice&{isActive?:boolean})[],allowed:(item:StageClassChoice)=>boolean):string[]{
 const current=classes.filter(c=>c.isActive!==false);
 const lookup=new Map(current.map(c=>[c.classId??c.class?.id??c.id,c]));
 const directions=new Set<string>();let selected:string[]=[];
 for(const id of ids){const c=lookup.get(id);if(!c||!allowed(c))continue;
 const dir=registrationDirectionKey(c);
 if(!isBassRaceStageOption(c)&&directions.has(dir))continue;
 const next=nextRegistrationClassIds(selected,id,true,current);
 if(next.length>selected.length&&!isBassRaceStageOption(c))directions.add(dir);
 selected=next;
 }return selected;
}
