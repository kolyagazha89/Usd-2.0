export const route='/admin/national-measurements';
export const endpoint='/competition-contexts/admin/national-measurements';
export const gateValue='private-measurement-review-read-v1';
export const capability='CENTRAL_PRIVATE_MEASUREMENT_REVIEW_READ_V1';
export const blockerLabels={
 REVIEW_COUNTRY_POLICY_MISSING:'Правовые основания для страны не утверждены',
 CURRENT_LEGAL_DOCUMENTS_MISMATCH:'Действующие документы не соответствуют утверждённой версии',
 CURRENT_CONSENT_REQUIRED:'Не подтверждены действующие согласия',
 CAPTURE_RECEIPT_INVALID:'Квитанция исходного замера не подтверждена',
 HISTORICAL_AUTHORITY_RECEIPT_INVALID:'Историческое полномочие судьи не подтверждено',
 HISTORICAL_AUTHORITY_ERASED:'Историческое полномочие обезличено или удалено',
 CAPTURE_AUDIT_INVALID:'Журнал исходного замера не подтверждён',
 PASSED_INSPECTION_EVIDENCE_INVALID:'Подтверждение успешной инспекции отсутствует',
 CANONICAL_TARGET_CHANGED:'Связи исходной записи изменились',
 CURRENT_SCOPE_UNAVAILABLE:'Текущий контекст этапа недоступен',
 CURRENT_AUTHORITY_CHANGED:'Полномочие судьи изменилось',
 ACTIVE_SANCTION:'Действуют спортивные ограничения',
 FEE_HISTORY_PRESENT:'История взносов требует отдельного рассмотрения',
 OFFICIAL_RESULT_PRESENT:'Официальный результат уже существует',
 STAGE_ALREADY_PUBLISHED:'Результаты этапа уже опубликованы',
 CLASS_UNSUPPORTED:'Класс не поддерживает эту проверку'
} as const;
export type Blocker=keyof typeof blockerLabels;
export type Scope={countryCode:string;seriesCode:string;stageId:string};
export type Row={operationId:string;receiptDigest:string;createdAt:string;evidenceStatus:'EVIDENCE_CONSISTENT_SNAPSHOT'|'HOLD';blockers:Blocker[];className:string|null;stickerNumber:number|null;value:string|null;unit:'DB'|'MPS'|null};
export type Queue={items:Row[];nextCursor:string|null};
const obj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const exact=(x:Record<string,unknown>,keys:string[])=>Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const id=(x:unknown):x is string=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x);
const digest=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const instant=(x:unknown):x is string=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const label=(x:unknown):x is string=>typeof x==='string'&&x.trim()===x&&x.length>0&&x.length<=250&&!/[\p{Cc}\p{Bidi_Control}]/u.test(x);
const isValue=(x:unknown):x is string=>typeof x==='string'&&/^(?:0|[1-9]\d{0,6})\.\d{3}$/.test(x);
const sticker=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=1&&x<=1000000;
const denied=['canPromote','reviewDecisionAuthorized','resultWriteAuthorized','recordWriteAuthorized','rankingAuthorized','publicationAuthorized','financialAuthority','globalAuthority','externalNotificationDelivered'];
const envelopeKeys=['countryCode','seriesCode','stageId','capability','snapshotOnly',...denied];
const scopeMatches=(x:Record<string,unknown>,s:Scope)=>x.countryCode===s.countryCode&&x.seriesCode===s.seriesCode&&x.stageId===s.stageId;
const flags=(x:Record<string,unknown>)=>x.capability===capability&&x.snapshotOnly===true&&denied.every(k=>x[k]===false);
export function validScope(x:unknown):x is Scope&Record<string,unknown>{return obj(x)&&typeof x.countryCode==='string'&&/^[A-Z]{2}$/.test(x.countryCode)&&x.countryCode!=='RU'&&typeof x.seriesCode==='string'&&/^[A-Z][A-Z0-9_-]{1,31}$/.test(x.seriesCode)&&!['RU','INT'].includes(x.seriesCode)&&id(x.stageId)}
function parseRow(x:unknown):Row|null{
 if(!obj(x)||!exact(x,['operationId','receiptDigest','createdAt','evidenceStatus','blockers','className','stickerNumber','value','unit'])||!uuid(x.operationId)||!digest(x.receiptDigest)||!instant(x.createdAt)||!Array.isArray(x.blockers)||x.blockers.some(k=>typeof k!=='string'||!Object.hasOwn(blockerLabels,k))||new Set(x.blockers).size!==x.blockers.length)return null;
 const common={operationId:x.operationId,receiptDigest:x.receiptDigest,createdAt:x.createdAt,blockers:x.blockers as Blocker[]};
 if(x.evidenceStatus==='HOLD'){if(!x.blockers.length||x.className!==null||x.stickerNumber!==null||x.value!==null||x.unit!==null)return null;return {...common,evidenceStatus:'HOLD',className:null,stickerNumber:null,value:null,unit:null}}
 if(x.evidenceStatus!=='EVIDENCE_CONSISTENT_SNAPSHOT'||x.blockers.length||!label(x.className)||!sticker(x.stickerNumber)||!isValue(x.value)||(x.unit!=='DB'&&x.unit!=='MPS'))return null;
 return {...common,evidenceStatus:x.evidenceStatus,className:x.className,stickerNumber:x.stickerNumber,value:x.value,unit:x.unit};
}
export function parseQueue(x:unknown,s:Scope):Queue|null{
 if(!obj(x)||!exact(x,[...envelopeKeys,'items','nextCursor'])||!validScope(s)||!scopeMatches(x,s)||!flags(x)||!Array.isArray(x.items)||x.items.length>50||(x.nextCursor!==null&&(typeof x.nextCursor!=='string'||!/^[A-Za-z0-9_-]{1,512}$/.test(x.nextCursor)||x.items.length!==50)))return null;
 const items:Row[]=[];const seen=new Set<string>();for(const raw of x.items){const row=parseRow(raw);if(!row||seen.has(row.operationId))return null;seen.add(row.operationId);items.push(row)}
 return {items,nextCursor:x.nextCursor as string|null};
}
export function parseDetail(x:unknown,s:Scope,prior:Row):Row|null{
 if(!obj(x)||!exact(x,[...envelopeKeys,'item'])||!validScope(s)||!scopeMatches(x,s)||!flags(x))return null;
 const row=parseRow(x.item);return row?.operationId===prior.operationId&&row.receiptDigest===prior.receiptDigest&&row.createdAt===prior.createdAt?row:null;
}
export function queuePath(s:Scope,cursor:string|null=null){if(!validScope(s)||cursor!==null&&!/^[A-Za-z0-9_-]{1,512}$/.test(cursor))throw Error('Invalid scope');return endpoint+'?'+new URLSearchParams({countryCode:s.countryCode,seriesCode:s.seriesCode,stageId:s.stageId,...(cursor?{cursor}:{})})}
export function detailPath(s:Scope,operationId:string){if(!validScope(s)||!uuid(operationId))throw Error('Invalid detail');return endpoint+'/'+encodeURIComponent(operationId)+'?'+new URLSearchParams({countryCode:s.countryCode,seriesCode:s.seriesCode,stageId:s.stageId})}
export const uiEnabled=(value:unknown,venue:boolean)=>!venue&&value===gateValue;
export const valueLabel=(row:Row)=>row.evidenceStatus==='EVIDENCE_CONSISTENT_SNAPSHOT'?row.value!.replace('.',',')+' '+(row.unit==='DB'?'дБ':'м/с'):null;
