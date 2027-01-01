import {createHash} from 'node:crypto';
import {isProxy} from 'node:util/types';
import {BadRequestException,ConflictException} from '@nestjs/common';
import type {Prisma} from '../generated/prisma/client';
import {draftCountryCode} from './draft-catalog-validation';
import {readFinalQualificationEvidence} from './final-qualification-evidence';
import {readHistoricalRegistrationRepresentation,readStageRegistrationRepresentationEvidence} from './athlete-registration-representation';
import {readStageCancellationReconciliation} from './stage-cancellation-reconciliation';

const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const series=(v:unknown):v is string=>typeof v==='string'&&/^[A-Z][A-Z0-9_-]{1,31}$/.test(v);
const year=(v:unknown):v is number=>typeof v==='number'&&Number.isInteger(v)&&v>=2000&&v<=3000;
const validTime=(v:Date)=>v instanceof Date&&Number.isFinite(v.getTime());
const invalid=()=>new BadRequestException('Укажите точную регистрацию международного финала и исходную национальную регистрацию');
const hold=()=>new ConflictException('Связь регистраций для международного финала требует сверки');
const scopeKeys=['stageId','seasonId','seriesCode','year','countryCode','hostCountryCode'];
function exact(value:unknown,keys:readonly string[]){
 if(!value||typeof value!=='object'||isProxy(value)||Array.isArray(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value)))throw invalid();
 const d=Object.getOwnPropertyDescriptors(value);
 if(Reflect.ownKeys(d).length!==keys.length||keys.some(k=>!Object.hasOwn(d,k)||!d[k].enumerable||!Object.hasOwn(d[k],'value')))throw invalid();
 return Object.fromEntries(keys.map(k=>[k,d[k].value])) as Record<string,unknown>;
}
function scopeOf(value:unknown,international:boolean){
 const s=exact(value,scopeKeys);
 const {stageId,seasonId,seriesCode,year:seasonYear}=s;
 if(!id(stageId)||!id(seasonId)||!series(seriesCode)||!year(seasonYear))throw invalid();
 const hostCountryCode=draftCountryCode(s.hostCountryCode),countryCode=s.countryCode===null?null:draftCountryCode(s.countryCode);
 if(international?(seriesCode!=='INT'||countryCode!==null):(seriesCode==='INT'||countryCode===null||countryCode!==hostCountryCode||(seriesCode==='RU')!==(countryCode==='RU')))throw invalid();
 return {stageId,seasonId,seriesCode,year:seasonYear,countryCode,hostCountryCode};
}
const registrationSelect={id:true,stageId:true,participantId:true,status:true,registeredAt:true,participant:{select:{id:true,mergeAsSource:{select:{targetId:true}}}}} satisfies Prisma.RegistrationSelect;
type PairRegistration=Prisma.RegistrationGetPayload<{select:typeof registrationSelect}>;
function assertRegistration(row:PairRegistration|null,id:string,stageId:string):asserts row is PairRegistration{
 if(!row||row.id!==id||row.stageId!==stageId||row.participant.id!==row.participantId||!validTime(row.registeredAt)||!['ACTIVE','CANCELLED'].includes(row.status))throw hold();
}
function rowTuple(row:PairRegistration){
 return [row.id,row.stageId,row.participantId,row.status,row.registeredAt,row.participant.mergeAsSource?.targetId??null];
}
const countrySelect={code:true,isEnabled:true,nationalSeries:{select:{code:true,kind:true,countryCode:true,isEnabled:true}}} satisfies Prisma.CountrySelect;
type CountryRow=Prisma.CountryGetPayload<{select:typeof countrySelect}>;
function knownCountry(row:CountryRow,representedCountryCode:string){
 const s=row.nationalSeries;
 return row.code===representedCountryCode&&row.isEnabled&&!!s&&s.isEnabled&&s.kind==='NATIONAL'&&s.countryCode===row.code&&series(s.code)&&s.code!=='INT'&&(row.code==='RU'?s.code==='RU':s.code!=='RU');
}
type Coverage='UNKNOWN'|'CONFIGURED_REGISTRY_READY'|'CONFIGURED_REGISTRY_NOT_READY'|'OUTSIDE_CONFIGURED_COUNTRIES';
type Chronology='UNKNOWN'|'CAPTURE_NO_LATER_THAN_FINAL_REGISTRATION'|'FINAL_REGISTRATION_PRECEDES_CAPTURE';

/** Private diagnostic of ONE explicitly selected source/final registration pair.
 * Rebind both exact stage/season scopes in the same repeatable read-only
 * snapshot. The source receipt is an actual #187 receipt tied to its original
 * immutable national admission witness, never synthesized from a current
 * declaration. Equality of current participant row IDs is only an exact row
 * linkage, not proof of identity across events. Never follow aliases, infer
 * qualifying attendance, apply a sport policy, assign representation to the
 * final, or authorize admission/publishing/awards. No route or writer; the
 * digest binds private identities and must not be a public response. */
export async function readInternationalFinalRepresentationLinkEvidence(tx:Prisma.TransactionClient,input:unknown){
 const r=exact(input,['final','source','finalRegistrationId','sourceRegistrationId']);
 const final=scopeOf(r.final,true),source=scopeOf(r.source,false);
 if(!id(r.finalRegistrationId)||!id(r.sourceRegistrationId)||r.finalRegistrationId===r.sourceRegistrationId||final.stageId===source.stageId||final.seasonId===source.seasonId)throw invalid();
 // Existing readers enforce the actual read-only repeatable/serializable
 // transaction and the complete bounded field/receipt reverse-edge checks.
 const finalField=await readFinalQualificationEvidence(tx,final);
 const sourceCoverage=await readStageRegistrationRepresentationEvidence(tx,source);
 const sourceCancellation=await readStageCancellationReconciliation(tx,source);
 const sourceStage=await tx.stage.findUnique({where:{id:source.stageId},select:{id:true,status:true,updatedAt:true,resultsPublishedAt:true,metadata:{select:{kind:true}}}});
 if(!sourceStage||sourceStage.id!==source.stageId)throw hold();
 const targetRow=await tx.registration.findUnique({where:{id:r.finalRegistrationId},select:registrationSelect});
 const sourceRow=await tx.registration.findUnique({where:{id:r.sourceRegistrationId},select:registrationSelect});
 assertRegistration(targetRow,r.finalRegistrationId,final.stageId);
 assertRegistration(sourceRow,r.sourceRegistrationId,source.stageId);
 const sourceHistory=await readHistoricalRegistrationRepresentation(tx,{registrationId:sourceRow.id,stageId:source.stageId,seasonId:source.seasonId,seriesCode:source.seriesCode,hostCountryCode:source.hostCountryCode,year:source.year});
 const evidence=sourceHistory.evidence;
 if(evidence&&(!validTime(evidence.registeredAt)||!validTime(evidence.declaredAt)||!validTime(evidence.capturedAt)||evidence.registeredAt.getTime()!==sourceRow.registeredAt.getTime()||evidence.declaredAt>evidence.registeredAt||evidence.registeredAt>evidence.capturedAt))throw hold();
 if(evidence&&(sourceRow.status==='ACTIVE'?sourceCoverage.activeRegistrationReceiptEvidence<1:sourceCoverage.cancelledRegistrationReceiptEvidence<1))throw hold();
 const linkage=sourceRow.participant.mergeAsSource||targetRow.participant.mergeAsSource?'MERGED_SOURCE_ROW_REQUIRES_RECONCILIATION':
  sourceRow.participantId===targetRow.participantId?'EXACT_SHARED_PARTICIPANT_ROW':'DIFFERENT_PARTICIPANT_ROWS';
 let sourceReceiptCountryCoverage:Coverage='UNKNOWN',chronology:Chronology='UNKNOWN',representedRegistry:CountryRow|null=null;
 if(evidence&&linkage==='EXACT_SHARED_PARTICIPANT_ROW'){
  const code=evidence.representedCountryCode;
  if(!finalField.configuredParticipatingCountries.includes(code))sourceReceiptCountryCoverage='OUTSIDE_CONFIGURED_COUNTRIES';
  else{
   representedRegistry=await tx.country.findUnique({where:{code},select:countrySelect});
   if(!representedRegistry||representedRegistry.code!==code)throw hold();
   sourceReceiptCountryCoverage=knownCountry(representedRegistry,code)?'CONFIGURED_REGISTRY_READY':'CONFIGURED_REGISTRY_NOT_READY';
  }
  chronology=evidence.capturedAt<=targetRow.registeredAt?'CAPTURE_NO_LATER_THAN_FINAL_REGISTRATION':'FINAL_REGISTRATION_PRECEDES_CAPTURE';
 }
 const blockers=new Set<string>(finalField.blockingReasons);
 blockers.add('FINAL_REPRESENTATION_HISTORY_MISSING');
 blockers.add('SOURCE_CAPTURE_POLICY_ARCHIVE_REQUIRED');
 blockers.add('SOURCE_SPORT_PARTICIPATION_NOT_PROVEN');
 blockers.add('CROSS_EVENT_IDENTITY_POLICY_MISSING');
 blockers.add('SOURCE_SELECTION_COMPLETENESS_NOT_PROVEN');
 if(!evidence)blockers.add('SOURCE_EVENT_REPRESENTATION_RECEIPT_MISSING');
 if(linkage!=='EXACT_SHARED_PARTICIPANT_ROW')blockers.add('CROSS_EVENT_PARTICIPANT_LINK_REQUIRES_RECONCILIATION');
 if(sourceStage.status==='CANCELLED')blockers.add('SOURCE_STAGE_CANCELLED');
 if(sourceRow.status!=='ACTIVE')blockers.add('SOURCE_REGISTRATION_NOT_ACTIVE');
 if(targetRow.status!=='ACTIVE')blockers.add('FINAL_REGISTRATION_NOT_ACTIVE');
 if(sourceCancellation.provenanceTargetCount>0&&sourceCancellation.status!=='VERIFIED_VERSIONED_NATIONAL_CANCELLATIONS')blockers.add('SOURCE_CANCELLATION_HISTORY_REQUIRES_PROOF');
 if(sourceReceiptCountryCoverage==='OUTSIDE_CONFIGURED_COUNTRIES')blockers.add('SOURCE_RECEIPT_COUNTRY_OUTSIDE_CURRENT_FINAL_CONFIGURATION');
 if(sourceReceiptCountryCoverage==='CONFIGURED_REGISTRY_NOT_READY')blockers.add('SOURCE_RECEIPT_COUNTRY_REGISTRY_NOT_READY');
 if(chronology==='FINAL_REGISTRATION_PRECEDES_CAPTURE')blockers.add('SOURCE_RECEIPT_CAPTURE_AFTER_FINAL_REGISTRATION');
 const sourceAndFinalSeasonYearMatch=source.year===final.year;
 const privateContext=[final,source,finalField.contextDigest,sourceCoverage.contextDigest,sourceCancellation.contextDigest,sourceStage,rowTuple(targetRow),rowTuple(sourceRow),sourceHistory,representedRegistry,linkage,sourceReceiptCountryCoverage,chronology,sourceAndFinalSeasonYearMatch];
 const contextDigest=createHash('sha256').update(JSON.stringify(['USD_INT_FINAL_REPRESENTATION_LINK_EVIDENCE',1,privateContext])).digest('hex');
 return {version:1,capability:'INTERNAL_INTERNATIONAL_FINAL_REPRESENTATION_LINK_EVIDENCE' as const,status:'HOLD' as const,contextDigest,linkage,sourceRegistrationStatus:sourceRow.status,finalRegistrationStatus:targetRow.status,sourceStageStatus:sourceStage.status,
  sourceReceiptStatus:sourceHistory.status,sourceReceiptCountryCoverage,chronology,sourceAndFinalSeasonYearMatch,
  hostIsNotParticipationProof:true as const,aliasIdentityResolutionPerformed:false as const,sourceSelectionCompletenessProven:false as const,sourceCapturePolicyApprovalProven:false as const,sourceSportParticipationProven:false as const,finalHistoricalRepresentationProven:false as const,crossEventIdentityProven:false as const,
  approvedQualificationPolicyPresent:false as const,operationAuthorityProven:false as const,qualificationAuthorized:false as const,admissionAuthorized:false as const,publishAuthorized:false as const,awardAuthorized:false as const,exclusionAuthorized:false as const,moneyMovementAuthorized:false as const,blockingReasons:[...blockers]};
}
