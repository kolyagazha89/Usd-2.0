import {isBassRaceStageOption,nextRegistrationClassIds,type StageClassChoice} from '../participant/registration-classes.ts';
/** Progress for a walk-in registration without interpreting BassRace extra numbers as a sixth primary class. */
export type WalkInFormState={
 participantId:string;carId:string;classIds:readonly string[];primaryClassCount:number;
 equipmentConflict?:boolean;legalReady:boolean;privacyConsent:boolean;termsAccepted:boolean;rulesAccepted:boolean;protocolConsent:boolean;
};
export function walkInStepProgress(state:WalkInFormState):[boolean,boolean,boolean]{
 return [
  Boolean(state.participantId.trim()&&state.carId.trim()),
  !state.equipmentConflict&&state.classIds.length>0&&state.classIds.length<=100&&state.primaryClassCount<=5,
  state.legalReady&&state.privacyConsent&&state.termsAccepted&&state.rulesAccepted&&state.protocolConsent,
 ];
}
export function walkInNextStep(current:number,ready:readonly boolean[]):0|1|2{
 const step=Math.max(0,Math.min(2,Math.trunc(current)));
 return (step<2&&ready[step]?step+1:step) as 0|1|2;
}


type WalkInConfiguration={name:string;versions?:{id:string;version:number;additionalDescription?:string|null;registrationEquipmentZones?:string[]}[]};

export function walkInConfigurationOptions(configurations:readonly WalkInConfiguration[]){
 return configurations.flatMap(configuration=>(configuration.versions??[])
  .filter(version=>version.additionalDescription!=='USD_ON_SITE_DRAFT_PENDING')
  .map(version=>({id:version.id,label:configuration.name+' · v'+version.version})));
}

type EquipmentReadiness={state:'ready'|'missing'|'unknown'|'unrestricted';label:string};
export function walkInEquipmentReadiness(configurations:readonly WalkInConfiguration[],versionId:string,zone:unknown):EquipmentReadiness{
 if(!versionId||!['SUB','FRONT','REAR'].includes(String(zone)))return {state:zone===null?'unrestricted':'unknown',label:''};
 const version=configurations.flatMap(config=>config.versions??[]).find(v=>v.id===versionId&&v.additionalDescription!=='USD_ON_SITE_DRAFT_PENDING');
 if(!Array.isArray(version?.registrationEquipmentZones))return {state:'unknown',label:''}; // older LAN server
 const ready=version.registrationEquipmentZones.includes(String(zone));
 const labels={SUB:['Сабвуфер указан','Не указан сабвуфер'],FRONT:['Фронт указан','Не указана фронтальная акустика'],REAR:['Тыл указан','Не указана тыловая акустика']};
 return {state:ready?'ready':'missing',label:labels[zone as keyof typeof labels][ready?0:1]};
}

/** Summarize equipment only, not entry eligibility. Never infer a missing
 * zone if the server doesn't provide its projection (e.g. older LAN API). */
export function summarizeWalkInEquipment(states:readonly EquipmentReadiness['state'][]):EquipmentReadiness['state']|'partial'{
 const distinct=new Set(states);
 if(!distinct.size||distinct.has('unknown'))return 'unknown';
 if(distinct.size===1)return states[0];
 return distinct.has('missing')?'partial':'ready';
}

export type WalkInConsents=Pick<WalkInFormState,'privacyConsent'|'termsAccepted'|'rulesAccepted'|'protocolConsent'>;
/** A successful creation binds the current draft to its new ID; selecting
 * another person must never inherit that draft's personal confirmations. */
export function walkInConsentAfterSelection(consents:WalkInConsents,previousId:string,nextId:string,createdFromDraft=false):WalkInConsents{
 if(previousId===nextId||(!previousId&&Boolean(nextId)&&createdFromDraft))return {...consents};
 return {privacyConsent:false,termsAccepted:false,rulesAccepted:false,protocolConsent:false};
}

export function canSubmitWalkIn(step:number,ready:readonly boolean[]):boolean{
 return (step===1||step===2)&&ready.length===3&&ready.every(Boolean);
}
type DirectionChoice=StageClassChoice&{isActive?:boolean;directionId?:string;class?:StageClassChoice['class']&{directionId?:string;direction?:{id?:string;name?:string}}};
export function chooseWalkInClass(ids:readonly string[],id:string,options:readonly DirectionChoice[]):string[]{
 const key=(item:DirectionChoice)=>String(item.classId??item.class?.id??item.id??'');
 const direction=(item:DirectionChoice)=>item.class?.direction?.id??item.class?.directionId??item.directionId??item.class?.direction?.name??item.direction?.name;
 const item=options.find(option=>key(option)===id&&option.isActive!==false);
 if(!item)return [...ids];
 if(ids.includes(id))return ids.filter(value=>value!==id);
 if(isBassRaceStageOption(item))return nextRegistrationClassIds(ids,id,true,options);
 const dir=direction(item);
 const retained=dir?ids.filter(value=>!options.some(option=>key(option)===value&&!isBassRaceStageOption(option)&&direction(option)===dir)):ids;
 const next=nextRegistrationClassIds(retained,id,true,options);
 return next.includes(id)?next:[...ids];
}

export type WalkInRegistrationScope={stageId:string;carId:string;participantId:string};
/** Read-only reconciliation after an uncertain POST. Never infer ownership
 * from a name, sticker or plate; another operator may have registered it. */
export function findConfirmedWalkInRegistration(response:unknown,scope:WalkInRegistrationScope):string|null{
 if(!Array.isArray(response))throw Error('Список регистраций не подтверждён');
 const matches=response.filter(row=>row?.status==='ACTIVE'&&row.stageId===scope.stageId&&row.carId===scope.carId&&row.participantId===scope.participantId&&typeof row.id==='string'&&row.id);
 if(matches.length>1)throw Error('Найдены несколько активных регистраций — необходима проверка');
 return matches[0]?.id??null;
}
const normalizeGateSearch=(value:unknown)=>String(value??'').normalize('NFKC').toLocaleLowerCase('ru').replace(/ё/g,'е').trim();
export function searchWalkInProfiles<T extends {lastName?:unknown;firstName?:unknown;middleName?:unknown;team?:unknown;city?:unknown;phone?:unknown}>(profiles:readonly T[],query:string):T[]{
 const terms=normalizeGateSearch(query).split(/\s+/).filter(Boolean);
 if(!terms.length)return [];
 return profiles.filter(p=>{const haystack=normalizeGateSearch([p.lastName,p.firstName,p.middleName,p.team,p.city,p.phone].filter(Boolean).join(' '));return terms.every(term=>haystack.includes(term))});
}

export function retainWalkInConfiguration(options:readonly {id:string}[],current:string):string{
 return options.some(option=>option.id===current)?current:options[0]?.id??'';
}
