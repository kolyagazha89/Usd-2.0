import {createHash} from 'node:crypto';
import {ConflictException} from '@nestjs/common';
import {isBassRaceClass} from '../common/bassrace-class';
import {isCanonicalStageInstant} from './stage-draft-revision';
import {planExactNonTiedProtocolRanks,type VerifiedProtocolMeasurement} from './country-official-protocol-readiness';
import {validCountryFirstOfficialProtocolReceipt,type CountryFirstOfficialProtocolPublication} from './country-first-official-protocol-receipt';
import {validSecondProtocolReceipt,type SecondReceipt,type RecordTransition} from './country-second-official-protocol-receipt';
import {validSubsequentProtocolReceipt,type SubsequentProtocolReceipt,MAX_NATIONAL_PROTOCOLS,MAX_PROTOCOL_ENTRIES,MAX_NATIONAL_CHAIN_ENTRIES} from './country-subsequent-official-protocol-receipt';

export type NationalProtocolScope={countryCode:string;seriesCode:string};
export type NationalProtocolStage=NationalProtocolScope&{stageId:string;seasonId:string;hostCountryCode:string;kind:'REGULAR';revision:string;startsAt:string};
type ScopeMeasurement=VerifiedProtocolMeasurement&{stageId:string;seasonId:string;hostCountryCode:string;seriesCode:string;verified:boolean;eligible:boolean;registrationId:string;measurementOperationId:string;admissionReceiptDigest:string};
export type HistoricalProtocolResult=ScopeMeasurement&{resultId:string;place:number;isBest:boolean;recordId:string|null;participantId:string;carId:string};
export type HistoricalNationalRecord={recordId:string;resultId:string;stageId:string;seasonId:string;seriesCode:string;classId:string;participantId:string;carId:string;value:string;unit:'DB'|'MPS';isCurrent:boolean;isManualOverride:boolean};
export type ProtocolCatalogEntry={classId:string;name:string;code:string;directionName:string;unit:'DB'|'MPS';approved:boolean};
export type ProtocolChainReceipt=
 | {version:'FIRST';ordinal:1;receipt:CountryFirstOfficialProtocolPublication}
 | {version:'SECOND';ordinal:2;receipt:SecondReceipt}
 | {version:'SUBSEQUENT';ordinal:number;receipt:SubsequentProtocolReceipt};
export type HistoricalProtocolEvidence=ProtocolChainReceipt&{stage:NationalProtocolStage;results:HistoricalProtocolResult[];measurements:ScopeMeasurement[]};
export type NationalProtocolHistoryEvidence={scope:NationalProtocolScope;publications:HistoricalProtocolEvidence[];publicationCount:number;records:HistoricalNationalRecord[];classes:ProtocolCatalogEntry[]};
export type NextProtocolEvidence=NationalProtocolHistoryEvidence&{candidateStage:NationalProtocolStage;candidateMeasurements:ScopeMeasurement[];expectedHeadDigest:string;expectedHistoryDigest:string;expectedStageRevision:string};
export type NextRecordAction=
 | {classId:string;kind:'RETAIN';recordId:string}
 | {classId:string;kind:'CREATE';winnerRegistrationClassId:string}
 | {classId:string;kind:'SUPERSEDE';demoteRecordId:string;clearBestResultId:string;winnerRegistrationClassId:string};

const hold=()=>new ConflictException({code:'COUNTRY_OFFICIAL_CHAIN_RECONCILIATION_REQUIRED',message:'Цепочка национальных протоколов требует сверки'});
const id=(x:unknown):x is string=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x);
const digest=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const value=(x:unknown):x is string=>typeof x==='string'&&/^(?:0|[1-9]\d{0,6})\.\d{3}$/.test(x);
const numeric=(x:unknown)=>x==='DB'||x==='MPS';
const amount=(v:string)=>BigInt(v.replace('.',''));
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const compare=(a:string,b:string)=>a<b?-1:a>b?1:0;
const sorted=<T>(a:readonly T[],key:(x:T)=>string)=>[...a].sort((a,b)=>compare(key(a),key(b)));
const unique=<T>(a:readonly T[],key:(x:T)=>string)=>new Set(a.map(key)).size===a.length;
const array=(x:unknown,min:number,max:number):x is unknown[]=>Array.isArray(x)&&x.length>=min&&x.length<=max&&x.every(y=>y!==null&&typeof y==='object');
function validScope(s:NationalProtocolScope){return !!s&&typeof s.countryCode==='string'&&/^[A-Z]{2}$/.test(s.countryCode)&&s.countryCode!=='RU'&&typeof s.seriesCode==='string'&&/^[A-Z][A-Z0-9_-]{1,31}$/.test(s.seriesCode)&&!['RU','INT'].includes(s.seriesCode);}
function stageScope(s:NationalProtocolStage,scope:NationalProtocolScope){return !!s&&id(s.stageId)&&id(s.seasonId)&&s.kind==='REGULAR'&&s.hostCountryCode===scope.countryCode&&s.countryCode===scope.countryCode&&s.seriesCode===scope.seriesCode&&isCanonicalStageInstant(s.revision)&&isCanonicalStageInstant(s.startsAt);}
function catalog(e:ProtocolCatalogEntry[]){
 if(!array(e,1,MAX_PROTOCOL_ENTRIES)||!unique(e,x=>x.classId)||e.some(c=>!id(c.classId)||![c.name,c.code,c.directionName].every(v=>typeof v==='string'&&v.trim()&&v.length<=250)||!numeric(c.unit)||c.approved!==true||isBassRaceClass({name:c.name,code:c.code,direction:{name:c.directionName}})))throw hold();
 return new Map(e.map(x=>[x.classId,x]));
}
function scoped(m:ScopeMeasurement,s:NationalProtocolStage,classes:Map<string,ProtocolCatalogEntry>){
 return !!m&&m.stageId===s.stageId&&m.seasonId===s.seasonId&&m.hostCountryCode===s.hostCountryCode&&m.seriesCode===s.seriesCode&&m.verified===true&&m.eligible===true&&[m.registrationId,m.registrationClassId,m.classId].every(id)&&uuid(m.measurementOperationId)&&digest(m.receiptDigest)&&digest(m.admissionReceiptDigest)&&value(m.value)&&numeric(m.unit)&&classes.get(m.classId)?.unit===m.unit;
}
function measurementKey(m:ScopeMeasurement){return [m.stageId,m.seasonId,m.hostCountryCode,m.seriesCode,m.registrationId,m.registrationClassId,m.classId,m.measurementOperationId,m.receiptDigest,m.admissionReceiptDigest,m.value,m.unit];}
function sameMeasurement(a:ScopeMeasurement,b:ScopeMeasurement){return JSON.stringify(measurementKey(a))===JSON.stringify(measurementKey(b));}
function transitionKey(t:RecordTransition){return [t.classId,t.kind,t.oldRecordId,t.oldResultId,t.newRecordId,t.newResultId];}
function receiptMatchesStage(r:ProtocolChainReceipt['receipt'],s:NationalProtocolStage){return r.stageId===s.stageId&&r.seasonId===s.seasonId&&r.countryCode===s.countryCode&&r.seriesCode===s.seriesCode&&r.revision===s.revision;}
function validReceipt(p:ProtocolChainReceipt){
 if(p.version==='FIRST')return p.ordinal===1&&validCountryFirstOfficialProtocolReceipt(p.receipt);
 if(p.version==='SECOND')return p.ordinal===2&&validSecondProtocolReceipt(p.receipt);
 return p.version==='SUBSEQUENT'&&p.ordinal===p.receipt.ordinal&&validSubsequentProtocolReceipt(p.receipt);
}
function currentActions<T extends ScopeMeasurement>(old:Map<string,HistoricalProtocolResult>,next:Map<string,T>):NextRecordAction[]{
 const out:NextRecordAction[]=[];
 for(const classId of [...new Set([...old.keys(),...next.keys()])].sort(compare)){
  const a=old.get(classId),b=next.get(classId);
  if(a&&(!a.recordId||b&&a.unit!==b.unit||b&&amount(a.value)===amount(b.value)))throw hold();
  if(!a&&b)out.push({classId,kind:'CREATE',winnerRegistrationClassId:b.registrationClassId});
  else if(a&&(!b||amount(a.value)>amount(b.value)))out.push({classId,kind:'RETAIN',recordId:a.recordId!});
  else if(a&&b)out.push({classId,kind:'SUPERSEDE',demoteRecordId:a.recordId!,clearBestResultId:a.resultId,winnerRegistrationClassId:b.registrationClassId});
  else throw hold();
 }
 return out;
}
function chainDigest(scope:NationalProtocolScope,publications:HistoricalProtocolEvidence[],records:HistoricalNationalRecord[],currentResultIds?:Set<string>){
 return hash(['usd-national-official-chain-evidence',1,scope.countryCode,scope.seriesCode,publications.map(p=>[p.ordinal,p.receipt.operationId,p.receipt.receiptDigest,p.stage.startsAt,p.results.map(z=>[z.resultId,z.recordId,z.place,currentResultIds?currentResultIds.has(z.resultId):z.isBest,z.participantId,z.carId,measurementKey(z)])]),sorted(records,r=>r.recordId).map(r=>[r.recordId,r.resultId,r.stageId,r.seasonId,r.classId,r.participantId,r.carId,r.value,r.unit,currentResultIds?currentResultIds.has(r.resultId):r.isCurrent,r.isManualOverride])]);
}
/**
 * Independently reconstruct every published transition in chronological order.
 * Only repository-derived, separately verified measurements/admissions and
 * actual record rows may reach this function; never submit it as an API DTO.
 * Historical flags are checked against the final all-time winners, not against
 * an old stage-local rank. Nothing is written.
 */
export function verifyNationalOfficialChain(e:NationalProtocolHistoryEvidence){
 if(!e||!validScope(e.scope)||!array(e.publications,2,MAX_NATIONAL_PROTOCOLS)||e.publicationCount!==e.publications.length||!array(e.records,1,MAX_NATIONAL_CHAIN_ENTRIES))throw hold();
 const classes=catalog(e.classes),current=new Map<string,HistoricalProtocolResult>(),issued=new Map<string,HistoricalProtocolResult>();
 const resultIds=new Set<string>(),rcIds=new Set<string>(),measureOps=new Set<string>(),measureDigests=new Set<string>(),publicationOps=new Set<string>(),stageIds=new Set<string>(),closeIds=new Set<string>(),calendarIds=new Set<string>();
 const registrations=new Map<string,{stageId:string;admissionDigest:string}>(),admissions=new Map<string,string>();
 const all:HistoricalProtocolResult[]=[];let previous:HistoricalProtocolEvidence|undefined;
 for(const [index,p] of e.publications.entries()){
  if(!p||p.ordinal!==index+1||!validReceipt(p)||!stageScope(p.stage,e.scope)||!receiptMatchesStage(p.receipt,p.stage)||stageIds.has(p.stage.stageId)||publicationOps.has(p.receipt.operationId)||closeIds.has(p.receipt.closeOperationId)||calendarIds.has(p.receipt.calendarPublicationOperationId))throw hold();
  if(previous&&(p.version==='FIRST'||p.receipt.priorOperationId!==previous.receipt.operationId||p.receipt.priorReceiptDigest!==previous.receipt.receiptDigest||p.stage.startsAt<=previous.stage.startsAt||p.receipt.revision<=previous.receipt.revision))throw hold();
  if(p.version==='SUBSEQUENT'){
   const liveBefore=new Set([...current.values()].map(z=>z.resultId)),prefixRecords=e.records.filter(r=>issued.has(r.recordId));
   if(prefixRecords.length!==issued.size||chainDigest(e.scope,e.publications.slice(0,index),prefixRecords,liveBefore)!==p.receipt.priorHistoryDigest)throw hold();
  }
  stageIds.add(p.stage.stageId);publicationOps.add(p.receipt.operationId);closeIds.add(p.receipt.closeOperationId);calendarIds.add(p.receipt.calendarPublicationOperationId);
  if(!array(p.results,1,MAX_PROTOCOL_ENTRIES)||!array(p.measurements,1,MAX_PROTOCOL_ENTRIES)||p.results.length!==p.receipt.results.length||p.measurements.length!==p.results.length||all.length+p.results.length>MAX_NATIONAL_CHAIN_ENTRIES||!unique(p.measurements,m=>m.registrationClassId)||p.measurements.some(m=>!scoped(m,p.stage,classes)))throw hold();
  const ranks=planExactNonTiedProtocolRanks(p.measurements);
  const local=new Map<string,HistoricalProtocolResult>();
  const byClass=new Map(p.measurements.map(m=>[m.registrationClassId,m]));
  for(const [i,z] of p.results.entries()){
   const rr=p.receipt.results[i],m=byClass.get(z.registrationClassId),rank=ranks[i];
   if(!scoped(z,p.stage,classes)||!m||!sameMeasurement(z,m)||!rank||rank.registrationClassId!==z.registrationClassId||rank.place!==z.place||!id(z.resultId)||!id(z.participantId)||!id(z.carId)||typeof z.isBest!=='boolean'||rr.resultId!==z.resultId||rr.registrationClassId!==z.registrationClassId||rr.measurementOperationId!==z.measurementOperationId||rr.receiptDigest!==z.receiptDigest||rr.admissionReceiptDigest!==z.admissionReceiptDigest||rr.place!==z.place||rr.recordId!==z.recordId||resultIds.has(z.resultId)||rcIds.has(z.registrationClassId)||measureOps.has(z.measurementOperationId)||measureDigests.has(z.receiptDigest)||z.recordId!==null&&(!id(z.recordId)||issued.has(z.recordId)||z.place!==1))throw hold();
   const known=registrations.get(z.registrationId),owner=admissions.get(z.admissionReceiptDigest);
   if(known&&(known.stageId!==z.stageId||known.admissionDigest!==z.admissionReceiptDigest)||owner&&owner!==z.registrationId)throw hold();
   registrations.set(z.registrationId,{stageId:z.stageId,admissionDigest:z.admissionReceiptDigest});admissions.set(z.admissionReceiptDigest,z.registrationId);
   resultIds.add(z.resultId);rcIds.add(z.registrationClassId);measureOps.add(z.measurementOperationId);measureDigests.add(z.receiptDigest);
   if(z.place===1)local.set(z.classId,z);
   all.push(z);
  }
  const transitions:RecordTransition[]=[];
  for(const action of currentActions(current,local)){
   const old=current.get(action.classId),next=local.get(action.classId);
   if(action.kind==='RETAIN'){
    if(next?.recordId!=null)throw hold();
    transitions.push({classId:action.classId,kind:'RETAIN',oldRecordId:old!.recordId,oldResultId:old!.resultId,newRecordId:null,newResultId:null});continue;
   }
   if(!next?.recordId||issued.has(next.recordId))throw hold();
   issued.set(next.recordId,next);current.set(action.classId,next);
   transitions.push({classId:action.classId,kind:action.kind,oldRecordId:old?.recordId??null,oldResultId:old?.resultId??null,newRecordId:next.recordId,newResultId:next.resultId});
  }
  if(p.version!=='FIRST'&&(p.receipt.transitions.length!==transitions.length||JSON.stringify(p.receipt.transitions.map(transitionKey))!==JSON.stringify(transitions.map(transitionKey))))throw hold();
  if(p.results.some(z=>z.recordId!==null&&!issued.has(z.recordId)))throw hold();
  previous=p;
 }
 if(e.records.length!==issued.size||!unique(e.records,r=>r.recordId)||!unique(e.records,r=>r.resultId))throw hold();
 const liveResults=new Set([...current.values()].map(z=>z.resultId));
 for(const r of e.records){
  const z=issued.get(r.recordId);
  if(!z||r.resultId!==z.resultId||r.stageId!==z.stageId||r.seasonId!==z.seasonId||r.seriesCode!==e.scope.seriesCode||r.classId!==z.classId||r.participantId!==z.participantId||r.carId!==z.carId||r.value!==z.value||r.unit!==z.unit||r.isManualOverride!==false||r.isCurrent!==liveResults.has(r.resultId))throw hold();
 }
 if(all.some(z=>z.isBest!==liveResults.has(z.resultId)))throw hold();
 const head=previous!,historyDigest=chainDigest(e.scope,e.publications,e.records);
 return {head,historyDigest,current,registrations,admissions,resultIds,rcIds,measureOps,measureDigests,stageIds,entryCount:all.length};
}
/** A genuine historical acknowledgment is separated from a current best/rank
 * projection. The caller must establish current authority and exact original
 * command proof; this read-only helper alone grants no publication. */
export function reviewHistoricalProtocol(e:NationalProtocolHistoryEvidence,stageId:string,operationId:string){
 const chain=verifyNationalOfficialChain(e),p=e.publications.find(x=>x.stage.stageId===stageId&&x.receipt.operationId===operationId);
 if(!p)throw hold();
 return {stageId,ordinal:p.ordinal,planDigest:p.receipt.planDigest,receiptDigest:p.receipt.receiptDigest,resultsPublishedAt:p.receipt.revision,resultCount:p.results.length,recordCount:p.results.filter(x=>x.recordId!==null).length,historyDigest:chain.historyDigest,headReceiptDigest:chain.head.receipt.receiptDigest,historicalOnly:true as const,publicationAuthorized:false as const};
}
export function planNextNationalProtocol(e:NextProtocolEvidence){
 const history=verifyNationalOfficialChain(e),s=e.candidateStage,classes=catalog(e.classes);
 if(history.head.ordinal>=MAX_NATIONAL_PROTOCOLS||!stageScope(s,e.scope)||history.stageIds.has(s.stageId)||s.startsAt<=history.head.stage.startsAt||s.revision!==e.expectedStageRevision||history.head.receipt.receiptDigest!==e.expectedHeadDigest||history.historyDigest!==e.expectedHistoryDigest||!array(e.candidateMeasurements,1,MAX_PROTOCOL_ENTRIES)||history.entryCount+e.candidateMeasurements.length>MAX_NATIONAL_CHAIN_ENTRIES||!unique(e.candidateMeasurements,x=>x.measurementOperationId)||!unique(e.candidateMeasurements,x=>x.registrationClassId)||!unique(e.candidateMeasurements,x=>x.receiptDigest))throw hold();
 const nextRegs=new Map<string,string>(),nextAdmissions=new Map<string,string>();
 for(const m of e.candidateMeasurements){
  if(!scoped(m,s,classes)||history.rcIds.has(m.registrationClassId)||history.measureOps.has(m.measurementOperationId)||history.measureDigests.has(m.receiptDigest)||history.registrations.has(m.registrationId)||history.admissions.has(m.admissionReceiptDigest))throw hold();
  const old=nextRegs.get(m.registrationId),owner=nextAdmissions.get(m.admissionReceiptDigest);
  if(old&&old!==m.admissionReceiptDigest||owner&&owner!==m.registrationId)throw hold();
  nextRegs.set(m.registrationId,m.admissionReceiptDigest);nextAdmissions.set(m.admissionReceiptDigest,m.registrationId);
 }
 const ranks=planExactNonTiedProtocolRanks(e.candidateMeasurements),winners=new Map(ranks.filter(r=>r.place===1).map(r=>[r.classId,e.candidateMeasurements.find(m=>m.registrationClassId===r.registrationClassId)!]));
 const recordActions=currentActions(history.current,winners),ordinal=history.head.ordinal+1;
 const planDigest=hash(['usd-next-national-protocol-review',1,ordinal,e.scope.countryCode,e.scope.seriesCode,s.stageId,s.seasonId,s.startsAt,s.revision,e.expectedHeadDigest,e.expectedHistoryDigest,sorted(e.candidateMeasurements,m=>m.registrationClassId).map(measurementKey),ranks,recordActions]);
 return {status:'READY_FOR_REVIEW' as const,ordinal,priorReceiptDigest:e.expectedHeadDigest,historyDigest:e.expectedHistoryDigest,planDigest,ranks,recordActions,readOnly:true as const,publicationAuthorized:false as const};
}
