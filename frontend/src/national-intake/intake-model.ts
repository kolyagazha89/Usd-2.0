export const route='/admin/national-registration-intake';
export const endpoint='/competition-contexts/admin/national-registration-intake/readiness';
export const buildGate='national-intake-readiness-v1';
export type Scope={countryCode:string;seriesCode:string;seasonId:string;stageId:string};
export type Input={stageId:string;participantId:string;carId:string;classIds:string[]};
export const labels={
 STAGE_NOT_OPEN_FOR_INTAKE:'Этап или сезон не готов к регистрации',REGISTRY_CURRENCY_UNAVAILABLE:'Валюта страны не подтверждена',
 LEGAL_COUNTRY_POLICY_MISSING:'Нет утверждённого правового основания для страны',LEGAL_DOCUMENTS_MISMATCH:'Документы или регламент не соответствуют утверждённой версии',LEGAL_CURRENT_CONSENT_REQUIRED:'Нет действующих согласий участника либо требуется представитель',
 PARTICIPANT_MERGED:'Профиль объединён с другим профилем',CAR_INACTIVE:'Автомобиль неактивен',ACTIVE_SANCTION:'Действует спортивное ограничение',
 PRIOR_CONFIGURATION_REQUIRED:'Не завершена конфигурация на предыдущем этапе',PRIOR_CONFIGURATION_HISTORY_LIMIT:'История конфигураций требует отдельной проверки',
 CLASS_UNAVAILABLE:'Один или несколько классов недоступны на этом этапе',CLASS_NUMBER_PLAN_INVALID:'Комбинация классов не соответствует правилам номеров',CLASS_LIMIT_REACHED:'Лимит участников в классе достигнут',
 ALREADY_REGISTERED:'Автомобиль уже зарегистрирован на этом этапе',REREGISTRATION_UNSUPPORTED:'Повторная регистрация требует отдельного рассмотрения',NUMBER_LINEAGE_HOLD:'История номеров требует отдельной проверки',
 SHARED_INSPECTION_FAILED:'Общая инспекция не пройдена',OFFLINE_RECONCILIATION_REQUIRED:'Требуется сверка офлайн-журнала',
 FEE_RUNTIME_DISABLED:'Расчёт взносов отключён',FEE_TARIFF_UNAVAILABLE:'Действующий тариф не подтверждён',FEE_HISTORY_REVIEW_REQUIRED:'История взносов требует отдельной проверки'
} as const;
export type Blocker=keyof typeof labels;
type Line={kind:'BASE'|'ADDITIONAL_CLASS';quantity:number;unitMinor:string;totalMinor:string};
export type Amount={currencyCode:string;currencyExponent:number;totalMinor:string;lines:Line[]};
export type Evidence={status:'HOLD'|'EVIDENCE_READY';numberPlan:{primaryClassCount:number;requiredNumberCount:number}|null;diagnosticAmount:Amount|null;blockers:Blocker[];selectedClassCount:number};
const obj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const exact=(x:Record<string,unknown>,keys:string[])=>Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const id=(x:unknown):x is string=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const integer=(x:unknown,min:number,max:number):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min&&x<=max&&!Object.is(x,-0);
const amount=(x:unknown):x is string=>typeof x==='string'&&/^(0|[1-9]\d{0,15})$/.test(x)&&BigInt(x)<=BigInt(Number.MAX_SAFE_INTEGER);
const flags=['snapshotOnly','registrationAuthorized','numberReservationAuthorized','paymentAuthorized','staffAuthorityGranted','legalAcceptanceCaptured'];
export function validScope(x:unknown):x is Scope&Record<string,unknown>{return obj(x)&&typeof x.countryCode==='string'&&/^[A-Z]{2}$/.test(x.countryCode)&&x.countryCode!=='RU'&&typeof x.seriesCode==='string'&&/^[A-Z][A-Z0-9_-]{1,31}$/.test(x.seriesCode)&&!['RU','INT'].includes(x.seriesCode)&&id(x.seasonId)&&id(x.stageId)}
export function input(scope:Scope|null,person:string,car:string,classes:string):Input|null{
 if(!validScope(scope)||!id(person.trim())||!id(car.trim())||classes.length>13000)return null;
 const classIds=classes.trim()?classes.trim().split(/[\s,;]+/):[];
 if(classIds.length<1||classIds.length>100||classIds.some(x=>!id(x))||new Set(classIds).size!==classIds.length)return null;
 return {stageId:scope.stageId,participantId:person.trim(),carId:car.trim(),classIds};
}
function parseAmount(x:unknown,n:number):Amount|null{
 if(!obj(x)||!exact(x,['currencyCode','currencyExponent','totalMinor','lines'])||typeof x.currencyCode!=='string'||!/^[A-Z]{3}$/.test(x.currencyCode)||!integer(x.currencyExponent,0,4)||!amount(x.totalMinor)||!Array.isArray(x.lines)||x.lines.length!==(n===1?1:2))return null;
 const lines:Line[]=[];let total=0n;
 for(const [i,l] of x.lines.entries()){if(!obj(l)||!exact(l,['kind','quantity','unitMinor','totalMinor'])||l.kind!==(i===0?'BASE':'ADDITIONAL_CLASS')||l.quantity!==(i===0?1:n-1)||!amount(l.unitMinor)||!amount(l.totalMinor)||BigInt(l.unitMinor)*BigInt(l.quantity as number)!==BigInt(l.totalMinor))return null;total+=BigInt(l.totalMinor);lines.push({kind:i===0?'BASE':'ADDITIONAL_CLASS',quantity:l.quantity as number,unitMinor:l.unitMinor,totalMinor:l.totalMinor})}
 return total===BigInt(x.totalMinor)?{currencyCode:x.currencyCode,currencyExponent:x.currencyExponent,totalMinor:x.totalMinor,lines}:null;
}
export function parseEvidence(x:unknown,scope:Scope,body:Input):Evidence|null{
 if(!body.classIds.length||body.classIds.length>100||body.classIds.some(k=>!id(k))||new Set(body.classIds).size!==body.classIds.length||!obj(x)||!exact(x,['status','stageId','seasonId','countryCode','seriesCode','selectedClassCount','numberPlan','diagnosticAmount','blockers',...flags])||!validScope(scope)||body.stageId!==scope.stageId||
 x.stageId!==scope.stageId||x.seasonId!==scope.seasonId||x.seriesCode!==scope.seriesCode||x.countryCode!==scope.countryCode||x.selectedClassCount!==body.classIds.length||
 x.snapshotOnly!==true||flags.slice(1).some(k=>x[k]!==false)||(x.status!=='HOLD'&&x.status!=='EVIDENCE_READY')||!Array.isArray(x.blockers)||x.blockers.some(k=>typeof k!=='string'||!Object.hasOwn(labels,k))||new Set(x.blockers).size!==x.blockers.length)return null;
 const blockers=x.blockers as Blocker[];const n=body.classIds.length;
 let numberPlan:Evidence['numberPlan']=null;if(x.numberPlan!==null){const p=x.numberPlan;if(!obj(p)||!exact(p,['primaryClassCount','requiredNumberCount'])||!integer(p.primaryClassCount,1,5)||!integer(p.requiredNumberCount,1,100)||p.primaryClassCount+p.requiredNumberCount-1!==n)return null;numberPlan={primaryClassCount:p.primaryClassCount,requiredNumberCount:p.requiredNumberCount}}
 const diagnosticAmount=x.diagnosticAmount===null?null:parseAmount(x.diagnosticAmount,n);
 if(x.status==='HOLD'?(!blockers.length||x.diagnosticAmount!==null):(blockers.length>0||!numberPlan||!diagnosticAmount))return null;
 return {status:x.status,blockers,numberPlan,selectedClassCount:n,diagnosticAmount};
}
export function formatMinor(minor:string,exponent:number){const digits=minor.padStart(exponent+1,'0'),whole=exponent?digits.slice(0,-exponent):digits;const grouped=whole.replace(/\B(?=(\d{3})+(?!\d))/g,' ');return exponent?grouped+','+digits.slice(-exponent):grouped}
export const uiEnabled=(value:unknown,venue:boolean)=>!venue&&value===buildGate;

export const lookupEndpoint='/competition-contexts/admin/national-registration-intake/lookup';
export type LookupInput={stageId:string;expectedCountryCode:string;expectedSeriesCode:string;usdIdToken:string};
export type LookupOptions={participant:{id:string;displayName:string};cars:{id:string;brand:string;model:string}[];classes:{id:string;name:string}[]};
const tokenPattern=/^[a-f0-9]{48}$/;
export function parseUsdIdToken(raw:unknown,origin:string):string|null{
 if(typeof raw!=='string'||raw.length>256)return null;const value=raw.trim();
 if(tokenPattern.test(value))return value;
 try{
  const url=new URL(value,origin);const token=/^\/usd-id\/([a-f0-9]{48})$/.exec(url.pathname)?.[1];
  if(!token||url.username||url.password||url.search||url.hash||!(url.origin===origin||url.origin==='https://app.usd-russia.ru'))return null;
  return value===url.origin+'/usd-id/'+token||value==='/usd-id/'+token?token:null;
 }catch{return null}
}
export function lookupInput(scope:Scope|null,raw:unknown,origin:string):LookupInput|null{
 const token=parseUsdIdToken(raw,origin);
 return validScope(scope)&&token?{stageId:scope.stageId,expectedCountryCode:scope.countryCode,expectedSeriesCode:scope.seriesCode,usdIdToken:token}:null;
}
const label=(x:unknown,max:number):x is string=>typeof x==='string'&&x.trim()===x&&x.length>0&&x.length<=max&&!/[\p{Cc}\p{Bidi_Control}]/u.test(x);
export function parseLookup(raw:unknown,scope:Scope,body:LookupInput):LookupOptions|null{
 if(!obj(raw)||!exact(raw,['stageId','seasonId','countryCode','seriesCode','participant','cars','classes',...flags])||!validScope(scope)||body.stageId!==scope.stageId||body.expectedCountryCode!==scope.countryCode||body.expectedSeriesCode!==scope.seriesCode||!tokenPattern.test(body.usdIdToken)||
 raw.stageId!==scope.stageId||raw.seasonId!==scope.seasonId||raw.countryCode!==scope.countryCode||raw.seriesCode!==scope.seriesCode||raw.snapshotOnly!==true||flags.slice(1).some(k=>raw[k]!==false)||
 !obj(raw.participant)||!exact(raw.participant,['id','displayName'])||!id(raw.participant.id)||!label(raw.participant.displayName,161)||!Array.isArray(raw.cars)||raw.cars.length>64||!Array.isArray(raw.classes)||raw.classes.length>128)return null;
 const cars:LookupOptions['cars']=[],classes:LookupOptions['classes']=[],seenCars=new Set<string>(),seenClasses=new Set<string>();
 for(const x of raw.cars){if(!obj(x)||!exact(x,['id','brand','model'])||!id(x.id)||!label(x.brand,120)||!label(x.model,120)||seenCars.has(x.id))return null;seenCars.add(x.id);cars.push({id:x.id,brand:x.brand,model:x.model})}
 for(const x of raw.classes){if(!obj(x)||!exact(x,['id','name'])||!id(x.id)||!label(x.name,160)||seenClasses.has(x.id))return null;seenClasses.add(x.id);classes.push({id:x.id,name:x.name})}
 const result={participant:{id:raw.participant.id,displayName:raw.participant.displayName},cars,classes};
 return JSON.stringify(result).toLowerCase().includes(body.usdIdToken)?null:result;
}
export function inputFromLookup(scope:Scope|null,options:LookupOptions|null,carId:string,classIds:string[]):Input|null{
 const car=options?.cars.find(c=>c.id===carId);
 if(!options||!car||options.cars.filter(c=>c.brand===car.brand&&c.model===car.model).length!==1||classIds.some(id=>!options.classes.some(c=>c.id===id)))return null;
 return input(scope,options.participant.id,carId,classIds.join('\n'));
}
