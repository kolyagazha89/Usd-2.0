import {createHash} from 'node:crypto';
import {ConflictException} from '@nestjs/common';
import {isBassRaceClass} from '../common/bassrace-class';
import {validCountryFirstOfficialProtocolReceipt,type CountryFirstOfficialProtocolPublication} from './country-first-official-protocol-receipt';
import {planExactNonTiedProtocolRanks,type VerifiedProtocolMeasurement} from './country-official-protocol-readiness';
import {isCanonicalStageInstant} from './stage-draft-revision';

type Stage={stageId:string;seasonId:string;hostCountryCode:string;countryCode:string;seriesCode:string;kind:'REGULAR';revision:string};
type ScopedMeasurement=VerifiedProtocolMeasurement & {stageId:string;seasonId:string;hostCountryCode:string;seriesCode:string;verified:boolean;eligible:boolean};
type PriorMeasurement=ScopedMeasurement & {registrationId:string;measurementOperationId:string;admissionReceiptDigest:string};
type PriorResult=ScopedMeasurement & {registrationId:string;resultId:string;admissionReceiptDigest:string;measurementOperationId:string;place:number;isBest:boolean;recordId:string|null};
type CurrentRecord={recordId:string;resultId:string;stageId:string;seasonId:string;classId:string;seriesCode:string;value:string;unit:'DB'|'MPS';isCurrent:boolean;isManualOverride:boolean};

/**
 * Trusted repository-side evidence only. A future adapter must derive the
 * complete publication count, class rules, sanction/admission/measurement
 * proofs and both registration edges from a consistent DB snapshot. Booleans
 * below attest independent verification by that adapter; never accept these
 * fields from a request, signed by a client or merely from a public result.
 * There is currently no adapter, route, policy file or writer.
 */
export type SecondNationalProtocolEvidence={
 scope:{seriesCode:string;countryCode:string};
 stage:Stage;priorStage:Stage;priorReceipt:CountryFirstOfficialProtocolPublication;
 expectedPriorReceiptDigest:string;expectedStageRevision:string;
 priorPublicationCount:number;
 priorResults:PriorResult[];
 /** Independently verified immutable measurement/admission receipts, not derived from Result. */
 priorMeasurements:PriorMeasurement[];
 records:CurrentRecord[];
 candidates:ScopedMeasurement[];
 classes:{classId:string;name:string;code:string;directionName:string;unit:'DB'|'MPS';approved:boolean}[];
};
type RecordAction=
 | {classId:string;kind:'RETAIN';recordId:string}
 | {classId:string;kind:'CREATE';winnerRegistrationClassId:string}
 | {classId:string;kind:'SUPERSEDE';demoteRecordId:string;clearBestResultId:string;winnerRegistrationClassId:string};

const hold=()=>new ConflictException({code:'COUNTRY_REPEAT_OFFICIAL_PROTOCOL_RECONCILIATION_REQUIRED',message:'Повторная публикация требует отдельной сверки доказательств, правил и рекордов'});
const id=(x:unknown):x is string=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const digest=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const unit=(x:unknown)=>x==='DB'||x==='MPS';
const exactValue=(x:unknown):x is string=>typeof x==='string'&&/^(?:0|[1-9]\d{0,6})\.\d{3}$/.test(x);
const amount=(x:string)=>BigInt(x.replace('.',''));
function unique<T>(xs:readonly T[],key:(x:T)=>string){return new Set(xs.map(key)).size===xs.length;}
function ordered<T>(xs:readonly T[],key:(x:T)=>string){return [...xs].sort((a,b)=>key(a)<key(b)?-1:key(a)>key(b)?1:0);}
function hash(value:unknown){return createHash('sha256').update(JSON.stringify(value)).digest('hex');}
function lineage(x:ScopedMeasurement,s:Stage){return x.stageId===s.stageId&&x.seasonId===s.seasonId&&x.hostCountryCode===s.hostCountryCode&&x.seriesCode===s.seriesCode;}
/** Strictly bounded first -> second non-final stage. First receipt is the only
 * verified publication format shipped so far. More than one prior publication
 * requires a subsequent ledger format; an empty history belongs to first path.
 * No record or result changes are performed and review does not grant writes. */
export function planSecondNationalProtocol(e:SecondNationalProtocolEvidence){
 if(!e||!e.scope||!e.stage||!e.priorStage||!e.priorReceipt||e.priorPublicationCount!==1)throw hold();
 const {scope,stage,priorStage,priorReceipt}=e;
 if(typeof scope.countryCode!=='string'||!/^[A-Z]{2}$/.test(scope.countryCode)||scope.countryCode==='RU'||typeof scope.seriesCode!=='string'||!/^[A-Z][A-Z0-9_-]{1,31}$/.test(scope.seriesCode)||['RU','INT'].includes(scope.seriesCode))throw hold();
 for(const s of [stage,priorStage])if(!id(s.stageId)||!id(s.seasonId)||s.kind!=='REGULAR'||s.hostCountryCode!==scope.countryCode||s.countryCode!==scope.countryCode||s.seriesCode!==scope.seriesCode||!isCanonicalStageInstant(s.revision))throw hold();
 if(stage.stageId===priorStage.stageId||stage.revision!==e.expectedStageRevision||!digest(e.expectedPriorReceiptDigest)||!validCountryFirstOfficialProtocolReceipt(priorReceipt)||priorReceipt.receiptDigest!==e.expectedPriorReceiptDigest||priorReceipt.stageId!==priorStage.stageId||priorReceipt.seasonId!==priorStage.seasonId||priorReceipt.countryCode!==scope.countryCode||priorReceipt.seriesCode!==scope.seriesCode||priorReceipt.revision!==priorStage.revision)throw hold();

 const {priorResults,priorMeasurements,records,candidates,classes}=e;
 if(![priorResults,priorMeasurements,records,candidates,classes].every(x=>Array.isArray(x)&&x.length>=1&&x.length<=100&&x.every(y=>y!==null&&typeof y==='object'))||priorResults.length!==priorReceipt.results.length||priorMeasurements.length!==priorResults.length||!unique(priorMeasurements,x=>x.measurementOperationId)||!unique(priorMeasurements,x=>x.registrationClassId)||!unique(classes,x=>x.classId)||!unique(records,x=>x.recordId)||!unique(records,x=>x.resultId)||!unique(priorResults,x=>x.resultId))throw hold();
 for(const c of classes)if(!c||!id(c.classId)||typeof c.name!=='string'||!c.name.trim()||typeof c.code!=='string'||!c.code.trim()||typeof c.directionName!=='string'||!c.directionName.trim()||!unit(c.unit)||c.approved!==true||isBassRaceClass({...c,direction:{name:c.directionName}}))throw hold();
 const catalog=new Map(classes.map(c=>[c.classId,c]));
 for(const [rows,s] of [[priorResults,priorStage],[priorMeasurements,priorStage],[candidates,stage]] as const)for(const r of rows){
  if(!r||!lineage(r,s)||r.verified!==true||r.eligible!==true||!exactValue(r.value)||catalog.get(r.classId)?.unit!==r.unit||!unit(r.unit))throw hold();
 }
 if(!unique([...priorResults,...candidates],x=>x.receiptDigest)||!unique([...priorResults,...candidates],x=>x.registrationClassId))throw hold();

 const oldRanks=planExactNonTiedProtocolRanks(priorResults),ranks=planExactNonTiedProtocolRanks(candidates);
 const oldWinners=new Map<string,PriorResult>();
 for(const r of priorResults){
  const receipt=priorReceipt.results.find(x=>x.resultId===r.resultId);
  const measurement=priorMeasurements.find(x=>x.registrationClassId===r.registrationClassId);
  const rank=oldRanks.find(x=>x.registrationClassId===r.registrationClassId);
  if(!measurement||measurement.measurementOperationId!==r.measurementOperationId||measurement.registrationId!==r.registrationId||measurement.admissionReceiptDigest!==r.admissionReceiptDigest||measurement.receiptDigest!==r.receiptDigest||measurement.classId!==r.classId||measurement.value!==r.value||measurement.unit!==r.unit||!receipt||!rank||!id(r.registrationId)||receipt.registrationClassId!==r.registrationClassId||receipt.measurementOperationId!==r.measurementOperationId||receipt.receiptDigest!==r.receiptDigest||receipt.admissionReceiptDigest!==r.admissionReceiptDigest||receipt.place!==r.place||receipt.recordId!==r.recordId||rank.place!==r.place||r.isBest!==(r.place===1))throw hold();
  if(r.place===1)oldWinners.set(r.classId,r);
 }
 if(records.length!==oldWinners.size||!unique(records,x=>x.classId))throw hold();
 const current=new Map<string,CurrentRecord>();
 for(const r of records){
  const w=oldWinners.get(r.classId);
  if(!w||!id(r.recordId)||r.recordId!==w.recordId||r.resultId!==w.resultId||r.stageId!==priorStage.stageId||r.seasonId!==priorStage.seasonId||r.seriesCode!==scope.seriesCode||r.value!==w.value||r.unit!==w.unit||r.isCurrent!==true||r.isManualOverride!==false)throw hold();
  current.set(r.classId,r);
 }
 const newWinners=new Map(ranks.filter(r=>r.place===1).map(r=>[r.classId,candidates.find(x=>x.registrationClassId===r.registrationClassId)!]));
 const recordActions:RecordAction[]=[];
 for(const classId of [...new Set([...current.keys(),...newWinners.keys()])].sort()){
  const old=current.get(classId),next=newWinners.get(classId);
  if(old&&next&&amount(old.value)===amount(next.value))throw hold();
  if(!old&&next){recordActions.push({classId,kind:'CREATE',winnerRegistrationClassId:next.registrationClassId});continue;}
  if(!old)throw hold();
  if(!next||amount(old.value)>amount(next.value)){recordActions.push({classId,kind:'RETAIN',recordId:old.recordId});continue;}
  recordActions.push({classId,kind:'SUPERSEDE',demoteRecordId:old.recordId,clearBestResultId:old.resultId,winnerRegistrationClassId:next.registrationClassId});
 }
 const planDigest=hash(['usd-second-national-protocol-review',1,scope.seriesCode,scope.countryCode,stage.stageId,stage.seasonId,stage.revision,priorReceipt.receiptDigest,
  ordered(priorResults,r=>r.resultId).map(r=>[r.resultId,r.registrationId,r.registrationClassId,r.classId,r.receiptDigest,r.value,r.unit,r.place,r.recordId]),
  ordered(candidates,r=>r.registrationClassId).map(r=>[r.registrationClassId,r.classId,r.receiptDigest,r.value,r.unit]),ranks,recordActions]);
 return {status:'READY_FOR_REVIEW' as const,readOnly:true as const,publicationAuthorized:false as const,planDigest,ranks,recordActions};
}
