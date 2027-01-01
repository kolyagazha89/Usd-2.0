import {createHash} from 'node:crypto';
import {isProxy} from 'node:util/types';
import {BadRequestException,ConflictException} from '@nestjs/common';
import {verifyNationalOfficialChain,type NationalProtocolHistoryEvidence,type HistoricalProtocolResult} from '../competition-contexts/country-official-protocol-chain';

export type SanctionTarget = Readonly<{
 action:'ISSUE'|'REVOKE'; participantId:string;
 scope:'STAGE'|'SEASON'|'FORMAT'; stageId:string|null; seasonId:string|null; sanctionId:string|null;
}>;
const id=(x:unknown):x is string=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const compare=(a:string,b:string)=>a<b?-1:a>b?1:0;
const sorted=<T>(values:readonly T[],key:(x:T)=>string)=>[...values].sort((a,b)=>compare(key(a),key(b)));
export const nationalSanctionImpactHold=()=>new ConflictException({code:'NATIONAL_SANCTION_IMPACT_EVIDENCE_REQUIRED',message:'Требуется полная сверка истории дисквалификации'});
export const sanctionEvidenceHash=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const invalid=()=>new BadRequestException('Укажите точную область сверки дисквалификации');
const keys=['action','participantId','scope','stageId','seasonId','sanctionId'] as const;
/** This is an internal diagnostic selector, not a sanction operation DTO. No
 * request actor or supposed authority, policy, rank, eligibility or mutation
 * instruction is accepted. Unknown keys and getters fail closed. */
export function readNationalSanctionTarget(raw:unknown):SanctionTarget{
 if(!raw||typeof raw!=='object'||isProxy(raw)||Array.isArray(raw)||![Object.prototype,null].includes(Object.getPrototypeOf(raw)))throw invalid();
 const d=Object.getOwnPropertyDescriptors(raw);
 if(Reflect.ownKeys(raw).length!==keys.length||keys.some(k=>!Object.hasOwn(d,k)||!d[k].enumerable||!Object.hasOwn(d[k],'value')))throw invalid();
 const x=Object.fromEntries(keys.map(k=>[k,d[k].value]));
 if(!id(x.participantId)||x.action!=='ISSUE'&&x.action!=='REVOKE'||x.action==='ISSUE'&&x.sanctionId!==null||x.action==='REVOKE'&&!id(x.sanctionId))throw invalid();
 if(x.scope==='STAGE'?!(id(x.stageId)&&x.seasonId===null):x.scope==='SEASON'?!(id(x.seasonId)&&x.stageId===null):x.scope==='FORMAT'?!(x.stageId===null&&x.seasonId===null):true)throw invalid();
 return Object.freeze(x as SanctionTarget);
}
export function appliesToTarget(t:Pick<SanctionTarget,'scope'|'stageId'|'seasonId'>,stageId:string|null,seasonId:string|null){
 return t.scope==='FORMAT'||t.scope==='STAGE'&&stageId!==null&&stageId===t.stageId||t.scope==='SEASON'&&seasonId!==null&&seasonId===t.seasonId;
}
const numeric=(v:string)=>BigInt(v.replace('.',''));
export type TargetStageClassImpact={stageId:string;seasonId:string;classId:string;removedResultIds:string[];places:Array<{resultId:string;originalPlace:number;hypotheticalPlace:number|null;awardBoundaryChanged:boolean}>};
type RecordImpact={classId:string;retainedHistoricRecordIds:string[];affectedRecordIds:string[];currentRecordId:string;currentResultId:string;hypothesis:'UNCHANGED'|'NO_CANDIDATE'|'UNIQUE_CANDIDATE'|'TIE_REQUIRES_POLICY'|'NOT_EVALUATED';candidateResultIds:string[]};

/**
 * Independently verifies every immutable official receipt before producing a
 * hypothetical removal projection. Never changes the approved edition. A
 * removal hypothesis is arithmetic only, not a legal sanction/appeal rule.
 * Revoke has no reinstatement hypothesis: missing official measurements
 * cannot be manufactured. Across-stage tied maxima get no unique successor.
 */
export function planNationalSanctionImpact(history:NationalProtocolHistoryEvidence,raw:unknown,baselineSafe=true){
 const target=readNationalSanctionTarget(raw),chain=verifyNationalOfficialChain(history);
 if(target.scope==='STAGE'&&!chain.stageIds.has(target.stageId!)||target.scope==='SEASON'&&!history.publications.some(p=>p.stage.seasonId===target.seasonId))throw nationalSanctionImpactHold();
 const all=history.publications.flatMap(p=>p.results);
 const selected=all.filter(z=>z.participantId===target.participantId&&appliesToTarget(target,z.stageId,z.seasonId));
 const selectedIds=new Set(selected.map(z=>z.resultId));
 const canProject=target.action==='ISSUE'&&baselineSafe===true;
 const stages:TargetStageClassImpact[]=[];
 for(const p of history.publications){
  const classIds=[...new Set(selected.filter(z=>z.stageId===p.stage.stageId).map(z=>z.classId))].sort(compare);
  for(const classId of classIds){
   const rows=p.results.filter(z=>z.classId===classId).sort((a,b)=>a.place-b.place);
   let place=0;
   const places=canProject?rows.map(z=>{
    const hypotheticalPlace=selectedIds.has(z.resultId)?null:++place;
    return {resultId:z.resultId,originalPlace:z.place,hypotheticalPlace,awardBoundaryChanged:(z.place===1)!==(hypotheticalPlace===1)||(z.place<=3)!==(hypotheticalPlace!==null&&hypotheticalPlace<=3)};
   }):[];
   stages.push({stageId:p.stage.stageId,seasonId:p.stage.seasonId,classId,removedResultIds:canProject?rows.filter(z=>selectedIds.has(z.resultId)).map(z=>z.resultId):[],places});
  }
 }
 const records:RecordImpact[]=[];
 for(const classId of [...new Set(selected.map(z=>z.classId))].sort(compare)){
  const current=chain.current.get(classId);
  if(!current?.recordId)throw nationalSanctionImpactHold();
  const classRecords=sorted(history.records.filter(r=>r.classId===classId),r=>r.recordId);
  const candidates:HistoricalProtocolResult[]=canProject?all.filter(z=>z.classId===classId&&!selectedIds.has(z.resultId)):[];
  let hypothesis:RecordImpact['hypothesis']='NOT_EVALUATED',candidateResultIds:string[]=[];
  if(canProject){
   if(!selectedIds.has(current.resultId)){hypothesis='UNCHANGED';candidateResultIds=[current.resultId];}
   else if(!candidates.length)hypothesis='NO_CANDIDATE';
   else{
    const max=candidates.reduce((n,z)=>numeric(z.value)>n?numeric(z.value):n,numeric(candidates[0].value));
    candidateResultIds=candidates.filter(z=>numeric(z.value)===max).map(z=>z.resultId).sort(compare);
    hypothesis=candidateResultIds.length===1?'UNIQUE_CANDIDATE':'TIE_REQUIRES_POLICY';
   }
  }
  records.push({classId,currentRecordId:current.recordId,currentResultId:current.resultId,
   retainedHistoricRecordIds:classRecords.map(r=>r.recordId),affectedRecordIds:classRecords.filter(r=>selectedIds.has(r.resultId)).map(r=>r.recordId),hypothesis,candidateResultIds});
 }
 const historyDigest=chain.historyDigest,headReceiptDigest=chain.head.receipt.receiptDigest;
 const affectedResultIds=selected.map(z=>z.resultId).sort(compare);
 const projectionDigest=sanctionEvidenceHash(['usd-national-sanction-projection',1,history.scope.countryCode,history.scope.seriesCode,target.action,target.participantId,target.scope,target.stageId,target.seasonId,target.sanctionId,historyDigest,headReceiptDigest,canProject,affectedResultIds,stages,records]);
 return {historyDigest,headReceiptDigest,projectionDigest,publicationCount:history.publicationCount,affectedResultIds,stages,records,
  hypothesis:canProject?'REMOVE_SELECTED_RESULT_ROWS_ONLY' as const:'NOT_EVALUATED' as const,
  restorationRequiresIndependentSourceEvidence:target.action==='REVOKE',
  policyApproved:false as const,writeAuthorized:false as const,publicationAuthorized:false as const,readOnly:true as const};
}
