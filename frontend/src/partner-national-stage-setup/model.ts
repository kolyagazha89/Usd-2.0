export const setupEnabled=(gate:unknown,venue:boolean)=>gate==='country-stage-registration-v1'&&!venue;
export const setupPath=(stageId:string)=>'/competition-contexts/partner/stages/'+encodeURIComponent(stageId)+'/registration-setup';
const obj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const id=(x:unknown):x is string=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const iso=(x:unknown):x is string=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const label=(x:unknown):x is string=>typeof x==='string'&&x.trim().length>0&&x.length<=250&&!/[\p{Cc}\p{Bidi_Control}]/u.test(x);
export type StageSetup={stageId:string;revision:string;status:'UNCONFIGURED'|'OPEN'|'CLOSE';canOpen:boolean;canClose:boolean;classes:{classId:string;name:string;direction:string}[];registrationStartsAt:string|null;registrationEndsAt:string|null;configuredClasses:{classId:string;participantLimit:number|null}[];officialProtocolPublished:boolean;officialProtocolPublishedAt:string|null};
export function parseStageSetup(raw:unknown,stageId:string):StageSetup|null{
 if(!obj(raw)||raw.stageId!==stageId||!iso(raw.revision)||!['UNCONFIGURED','OPEN','CLOSE'].includes(raw.status as string)||typeof raw.canOpen!=='boolean'||typeof raw.canClose!=='boolean'||raw.canOpen&&raw.status!=='UNCONFIGURED'||raw.canClose&&raw.status!=='OPEN'||raw.onlinePayment!==false||!Array.isArray(raw.classes)||raw.classes.length>128||!Array.isArray(raw.configuredClasses)||raw.configuredClasses.length>128||!(raw.registrationStartsAt===null||iso(raw.registrationStartsAt))||!(raw.registrationEndsAt===null||iso(raw.registrationEndsAt)))return null;
 const classes:StageSetup['classes']=[],seen=new Set<string>();
 for(const c of raw.classes){if(!obj(c)||!id(c.classId)||seen.has(c.classId)||!label(c.name)||!label(c.direction))return null;seen.add(c.classId);classes.push({classId:c.classId,name:c.name,direction:c.direction});}
  const configuredClasses:StageSetup['configuredClasses']=[],configuredIds=new Set<string>();
 for(const c of raw.configuredClasses){if(!obj(c)||!id(c.classId)||configuredIds.has(c.classId)||c.participantLimit!==null&&(typeof c.participantLimit!=='number'||!Number.isInteger(c.participantLimit)||c.participantLimit<1||c.participantLimit>10000))return null;configuredIds.add(c.classId);configuredClasses.push({classId:c.classId,participantLimit:c.participantLimit as number|null})}
 if(raw.status==='UNCONFIGURED'?configuredClasses.length!==0||raw.registrationStartsAt!==null||raw.registrationEndsAt!==null:!configuredClasses.length||!raw.registrationStartsAt||!raw.registrationEndsAt||raw.registrationStartsAt>=raw.registrationEndsAt)return null;
 const published=raw.officialProtocolPublished===true;
 if(published&&(raw.status!=='CLOSE'||!iso(raw.officialProtocolPublishedAt))||!published&&raw.officialProtocolPublishedAt!=null)return null;
 return {stageId,revision:raw.revision,status:raw.status as StageSetup['status'],canOpen:raw.canOpen,canClose:raw.canClose,classes,registrationStartsAt:raw.registrationStartsAt,registrationEndsAt:raw.registrationEndsAt,configuredClasses,officialProtocolPublished:published,officialProtocolPublishedAt:published?raw.officialProtocolPublishedAt as string:null};
}
export function localUtc(value:string):string|null{
 if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value))return null;
 const isoValue=value+':00.000Z';return iso(isoValue)?isoValue:null;
}
export function openCommand(data:StageSetup,selected:Record<string,string>,starts:string,ends:string,operationId:string){
 const start=localUtc(starts),end=localUtc(ends),classes=Object.entries(selected);
 if(!data.canOpen||!start||!end||start>=end||!classes.length||classes.length>128||classes.some(([classId,limit])=>!data.classes.some(c=>c.classId===classId)||limit!==''&&(!/^[1-9]\d{0,7}$/.test(limit)||!Number.isSafeInteger(Number(limit))||Number(limit)>10000)))return null;
 return {operationId,expectedRevision:data.revision,action:'OPEN' as const,registrationStartsAt:start,registrationEndsAt:end,classes:classes.map(([classId,limit])=>({classId,participantLimit:limit===''?null:Number(limit)}))};
}
export function closeCommand(data:StageSetup,operationId:string){return data.canClose?{action:'CLOSE' as const,operationId,expectedRevision:data.revision}:null}
export function checkSetupWrite(raw:unknown,stageId:string,operationId:string,action:'OPEN'|'CLOSE'){
 if(!obj(raw)||raw.stageId!==stageId||raw.operationId!==operationId||raw.status!==action||!iso(raw.revision)||typeof raw.replayed!=='boolean'||raw.onlinePayment!==false)return null;
 return {revision:raw.revision,status:action};
}
