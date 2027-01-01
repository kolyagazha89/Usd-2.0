import {createHash} from 'node:crypto';
import {isProxy} from 'node:util/types';
import {BadRequestException,ConflictException,NotFoundException} from '@nestjs/common';
import type {Prisma} from '../generated/prisma/client';
import {isBassRaceClass} from '../common/bassrace-class';
import {MAX_CLASSES_ON_PRIMARY_NUMBER,MAX_REGISTRATION_CLASS_IDS} from '../registrations/registration-class-numbering';
import {draftCountryCode} from './draft-catalog-validation';

const idPattern=/^[A-Za-z0-9_-]{1,128}$/;
const seriesPattern=/^[A-Z][A-Z0-9_-]{1,31}$/;
const mismatch=()=>new ConflictException('Точный контекст финала изменился или требует сверки');
const invalid=()=>new BadRequestException('Укажите точный финал, сезон, серию и страну проведения');
const maxRegistrationCount=300;
const maxClassCount=MAX_REGISTRATION_CLASS_IDS;
const maxNumberCount=MAX_REGISTRATION_CLASS_IDS;
type Blocker='FINAL_SLOT_RECONCILIATION_REQUIRED'|'HOST_REGISTRY_NOT_READY'|'PARTICIPATING_COUNTRY_REGISTRY_NOT_READY'|'NATIONAL_ELIGIBLE_COUNTRIES_UNEXPECTED'|'CLASS_PROGRAM_NOT_READY'|'REGISTRATION_GRAPH_INVALID'|'CANCELLATION_HISTORY_REQUIRES_PROOF'|'REPRESENTATION_HISTORY_MISSING'|'APPROVED_QUALIFICATION_RULES_MISSING'|'FINAL_OPERATION_AUTHORITY_MISSING';

function scopeOf(value:unknown){
 const keys=['stageId','seasonId','seriesCode','year','countryCode','hostCountryCode'];
 if(!value||typeof value!=='object'||isProxy(value)||Array.isArray(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value)))throw invalid();
 const d=Object.getOwnPropertyDescriptors(value);
 if(Reflect.ownKeys(d).length!==keys.length||keys.some(k=>!Object.hasOwn(d,k)||!d[k].enumerable||!Object.hasOwn(d[k],'value')))throw invalid();
 const x=Object.fromEntries(keys.map(k=>[k,d[k].value])) as Record<string,unknown>;
 const {stageId,seasonId,seriesCode,year}=x;
 if(typeof stageId!=='string'||!idPattern.test(stageId)||typeof seasonId!=='string'||!idPattern.test(seasonId)||typeof seriesCode!=='string'||!seriesPattern.test(seriesCode)||seriesCode==='RU'||typeof year!=='number'||!Number.isInteger(year)||year<2000||year>3000)throw invalid();
 const countryCode=x.countryCode===null?null:draftCountryCode(x.countryCode),hostCountryCode=draftCountryCode(x.hostCountryCode);
 if((seriesCode==='INT')!==(countryCode===null)||countryCode==='RU'||(countryCode!==null&&countryCode!==hostCountryCode))throw invalid();
 return {stageId,seasonId,seriesCode,year,countryCode,hostCountryCode};
}

const countrySelect={code:true,isEnabled:true,nationalSeries:{select:{code:true,kind:true,countryCode:true,isEnabled:true}}} satisfies Prisma.CountrySelect;
type CountryRow=Prisma.CountryGetPayload<{select:typeof countrySelect}>;
function validCountry(row:CountryRow){
 const s=row.nationalSeries;
 try{draftCountryCode(row.code)}catch{return false;}
 return row.isEnabled&&!!s&&s.isEnabled&&s.kind==='NATIONAL'&&s.countryCode===row.code&&seriesPattern.test(s.code)&&s.code!=='INT'&&(row.code==='RU'?s.code==='RU':s.code!=='RU');
}
function countryTuple(row:CountryRow){
 const s=row.nationalSeries;
 return [row.code,row.isEnabled,s?[s.code,s.kind,s.countryCode,s.isEnabled]:null];
}

/** Internal snapshot only, not a route or an authority. The caller must own
 * the trusted read-only snapshot; an exact target is re-bound from DB rows.
 * Current voluntary declarations are NOT historical representation proof,
 * even when dated before registration. No qualification, result, admission,
 * publication, rank, title or record is derived here. Never expose the
 * digest to a public response: it binds private roster state. */
export async function readFinalFieldEvidence(tx:Prisma.TransactionClient,input:unknown){
 const scope=scopeOf(input);
 const [mode]=await tx.$queryRaw<{readOnly:string;isolation:string}[]>`SELECT current_setting('transaction_read_only') AS "readOnly",current_setting('transaction_isolation') AS isolation`;
 if(mode?.readOnly!=='on'||!['repeatable read','serializable'].includes(mode.isolation))throw mismatch();
 const stage=await tx.stage.findUnique({where:{id:scope.stageId},select:{
  id:true,seasonId:true,hostCountryCode:true,eventTimeZone:true,date:true,startsAt:true,status:true,isDeleted:true,updatedAt:true,resultsPublishedAt:true,
  metadata:{select:{kind:true,programPublishedAt:true,publishedBassRaceClasses:true}},
  hostCountry:{select:countrySelect},
  season:{select:{id:true,seriesCode:true,year:true,status:true,isActive:true,updatedAt:true,series:{select:{code:true,kind:true,countryCode:true,isEnabled:true}}}},
 }});
 if(!stage)throw new NotFoundException('Финал не найден');
 const season=stage.season,series=season.series,host=stage.hostCountry;
 if(stage.seasonId!==scope.seasonId||season.id!==scope.seasonId||season.year!==scope.year||season.seriesCode!==scope.seriesCode||
  !series||series.code!==scope.seriesCode||series.countryCode!==scope.countryCode||series.kind!==(scope.countryCode===null?'INTERNATIONAL':'NATIONAL')||
  stage.hostCountryCode!==scope.hostCountryCode||!host||host.code!==scope.hostCountryCode||(scope.countryCode!==null&&host.nationalSeries?.code!==scope.seriesCode)||
  stage.isDeleted||stage.status==='CANCELLED'||stage.metadata?.kind!=='FINAL')throw mismatch();
 const blockers=new Set<Blocker>();
 if(!validCountry(host))blockers.add('HOST_REGISTRY_NOT_READY');
 const eligible=await tx.seasonEligibleCountry.findMany({where:{seasonId:scope.seasonId},orderBy:{countryCode:'asc'},take:250,select:{countryCode:true,country:{select:countrySelect}}});
 if(eligible.length>249||eligible.some(e=>e.countryCode!==e.country.code))throw mismatch();
 if(scope.countryCode===null){
  if(!eligible.length||eligible.some(e=>!validCountry(e.country)))blockers.add('PARTICIPATING_COUNTRY_REGISTRY_NOT_READY');
 }else if(eligible.length)blockers.add('NATIONAL_ELIGIBLE_COUNTRIES_UNEXPECTED');
 const ptr=await tx.seasonActiveFinal.findUnique({where:{seasonId:scope.seasonId},select:{stageId:true}});
 const finalRows=await tx.stage.findMany({where:{seasonId:scope.seasonId,isDeleted:false,status:{in:['DRAFT','PUBLISHED','COMPLETED']},metadata:{is:{kind:'FINAL'}}},orderBy:{id:'asc'},take:3,select:{id:true,status:true}});
 const finalSlotMatches=finalRows.length===1&&finalRows[0].id===scope.stageId&&
  (stage.status==='DRAFT'?ptr===null:ptr?.stageId===scope.stageId);
 if(!finalSlotMatches)blockers.add('FINAL_SLOT_RECONCILIATION_REQUIRED');
 const classRows=await tx.stageClass.findMany({where:{stageId:scope.stageId},orderBy:{classId:'asc'},take:maxClassCount+1,select:{
  classId:true,isActive:true,participantLimit:true,class:{select:{id:true,code:true,name:true,isActive:true,unit:true,direction:{select:{id:true,name:true,isActive:true}}}},
 }});
 if(classRows.length>maxClassCount)throw mismatch();
 const classSet=new Set<string>();
 const programme=classRows.map(c=>{
  const active=c.isActive&&c.class.isActive&&c.class.direction.isActive;
  if(active)classSet.add(c.classId);
  const bassRace=isBassRaceClass(c.class);
  return {classId:c.classId,active,discipline:bassRace?'BASSRACE':'OTHER',externallyPlaced:bassRace,excludedFromAllTimeRecords:bassRace};
 });
 if(!classSet.size)blockers.add('CLASS_PROGRAM_NOT_READY');
 // Include cancelled row identities and both directions of the sticker graph.
 // A reverse edge without a class must not disappear merely because its owner
 // belongs to another stage; a foreign class on our sticker must not disappear
 // because the registration belongs to that other stage.
 const allRegistrations=await tx.registration.findMany({where:{stageId:scope.stageId},orderBy:{id:'asc'},take:maxRegistrationCount+1,select:{
  id:true,participantId:true,status:true,registeredAt:true,participantNumber:true,
  participant:{select:{id:true,mergeAsSource:{select:{targetId:true}},user:{select:{id:true,isActive:true,emailVerifiedAt:true}},
   athleteCountryRepresentation:{select:{userId:true,countryCode:true,revision:true,declaredAt:true}}}},
 }});
 if(allRegistrations.length>maxRegistrationCount)throw mismatch();
 const registrations=allRegistrations.filter(r=>r.status==='ACTIVE');
 const cancelled=allRegistrations.filter(r=>r.status==='CANCELLED');
 const registrationIds=allRegistrations.map(r=>r.id),byRegistration=new Map(allRegistrations.map(r=>[r.id,r]));
 const numbers=await tx.registrationNumber.findMany({where:{OR:[{registrationId:{in:registrationIds}},{stageId:scope.stageId}]},orderBy:{id:'asc'},take:maxRegistrationCount*maxNumberCount+1,select:{id:true,registrationId:true,stageId:true,number:true,isPrimary:true}});
 if(numbers.length>maxRegistrationCount*maxNumberCount)throw mismatch();
 // Avoid a giant SQL parameter list; split reverse edges through a relational
 // filter against the exact stage and registration IDs using the same snapshot.
 const classes=await tx.registrationClass.findMany({where:{OR:[{registrationId:{in:registrationIds}},{number:{OR:[{registrationId:{in:registrationIds}},{stageId:scope.stageId}]}}]},orderBy:{id:'asc'},take:maxRegistrationCount*maxClassCount+1,select:{id:true,registrationId:true,classId:true,numberId:true}});
 if(classes.length>maxRegistrationCount*maxClassCount)throw mismatch();
 const numbersById=new Map(numbers.map(n=>[n.id,n]));
 const bassRaceClasses=new Set(programme.filter(c=>c.discipline==='BASSRACE').map(c=>c.classId));
 const numberCounts=new Map<string,number>(),classCounts=new Map<string,number>(),regularCounts=new Map<string,number>(),bassCounts=new Map<string,number>();
 const primaryCounts=new Map<string,number>(),primaryNumbers=new Map<string,number>();
 const perSticker=new Map<string,{total:number;bassRace:number}>();
 const graphInvalid=()=>blockers.add('REGISTRATION_GRAPH_INVALID');
 for(const n of numbers){
  numberCounts.set(n.registrationId,(numberCounts.get(n.registrationId)??0)+1);
  const owner=byRegistration.get(n.registrationId);
  if(n.stageId!==scope.stageId||!owner||(owner.status==='ACTIVE'&&n.number<=0))graphInvalid();
  if(n.isPrimary){primaryCounts.set(n.registrationId,(primaryCounts.get(n.registrationId)??0)+1);primaryNumbers.set(n.registrationId,n.number);}
 }
 for(const c of classes){
  classCounts.set(c.registrationId,(classCounts.get(c.registrationId)??0)+1);
  const number=numbersById.get(c.numberId),bassRace=bassRaceClasses.has(c.classId);
  const owner=byRegistration.get(c.registrationId);
  if(!owner||(owner.status==='ACTIVE'&&!classSet.has(c.classId))||number?.registrationId!==c.registrationId||number?.stageId!==scope.stageId)graphInvalid();
  const perNumber=perSticker.get(c.numberId)??{total:0,bassRace:0};
  perNumber.total++;
  if(bassRace){perNumber.bassRace++;bassCounts.set(c.registrationId,(bassCounts.get(c.registrationId)??0)+1);}
  else regularCounts.set(c.registrationId,(regularCounts.get(c.registrationId)??0)+1);
  perSticker.set(c.numberId,perNumber);
 }
 for(const n of numbers){
  // Retained versioned cancellation preserves historical sticker/class rows.
  // Do not reapply today's active class catalogue or sticker rules to them.
  if(byRegistration.get(n.registrationId)?.status!=='ACTIVE')continue;
  const count=perSticker.get(n.id);
  if(!count||count.total===0){graphInvalid();continue;}
  if(n.isPrimary){
   const regular=regularCounts.get(n.registrationId)??0,bass=bassCounts.get(n.registrationId)??0;
   // Same policy as planRegistrationClassNumbers: all ordinary classes on
   // primary, plus one BassRace only if a primary slot remains.
   const expectedBass=regular<MAX_CLASSES_ON_PRIMARY_NUMBER&&bass>0?1:0;
   if(count.total>MAX_CLASSES_ON_PRIMARY_NUMBER||count.bassRace!==expectedBass||count.total-count.bassRace!==regular)graphInvalid();
  }else if(count.total!==1||count.bassRace!==1)graphInvalid();
 }
 // Legacy cancellation releases stickers and uses a negative archival
 // number, while versioned national cancellation retains the original
 // admission graph. Shape alone is never a cancellation proof. Bind narrow
 // receipt metadata to the digest but do not validate or authorize it here.
 const cancelledIds=cancelled.map(r=>r.id);
 const cancellationWitnesses=await tx.countryNationalAdmissionWitness.findMany({where:{registrationId:{in:cancelledIds}},orderBy:{registrationId:'asc'},select:{registrationId:true,stageId:true,seasonId:true,countryCode:true,seriesCode:true,receiptDigest:true}});
 const cancellationMutations=await tx.countryNationalFeeMutation.findMany({where:{registrationId:{in:cancelledIds},kind:'CANCEL'},orderBy:{operationId:'asc'},take:maxRegistrationCount+1,select:{registrationId:true,stageId:true,seasonId:true,countryCode:true,seriesCode:true,operationId:true,generation:true,admissionReceiptDigest:true,receiptDigest:true}});
 if(cancellationMutations.length>maxRegistrationCount)throw mismatch();
 let legacyArchivalShape=0,retainedGraphShape=0,otherShape=0;
 for(const r of cancelled){
  const n=numberCounts.get(r.id)??0,c=classCounts.get(r.id)??0;
  if(r.participantNumber<0&&n===0&&c===0)legacyArchivalShape++;
  else if(r.participantNumber>0&&n>0&&c>0)retainedGraphShape++;
  else otherShape++;
 }
 if(cancelled.length)blockers.add('CANCELLATION_HISTORY_REQUIRES_PROOF');
 const eligibleCodes=new Set(scope.countryCode===null?eligible.map(e=>e.countryCode):[scope.countryCode]);
 let noCurrentDeclaration=0,afterRegistration=0,notInConfiguredCountries=0;
 const participantIds=new Set<string>();
 for(const r of registrations){
  participantIds.add(r.participantId);
  if((primaryCounts.get(r.id)??0)!==1||(classCounts.get(r.id)??0)===0||(numberCounts.get(r.id)??0)>maxNumberCount||(classCounts.get(r.id)??0)>maxClassCount||
   primaryNumbers.get(r.id)!==r.participantNumber)blockers.add('REGISTRATION_GRAPH_INVALID');
  const p=r.participant,d=p.athleteCountryRepresentation;
  if(p.id!==r.participantId||p.mergeAsSource||!p.user?.isActive||!p.user.emailVerifiedAt||!d||d.userId!==p.user.id){noCurrentDeclaration++;continue;}
  if(d.declaredAt>r.registeredAt)afterRegistration++;
  if(!eligibleCodes.has(d.countryCode))notInConfiguredCountries++;
 }
 const cancelledCount=cancelled.length;
 blockers.add('REPRESENTATION_HISTORY_MISSING');
 blockers.add('APPROVED_QUALIFICATION_RULES_MISSING');
 blockers.add('FINAL_OPERATION_AUTHORITY_MISSING');
 const privateContext=[scope,stage.id,stage.status,stage.updatedAt,stage.date,stage.startsAt,stage.eventTimeZone,stage.resultsPublishedAt,stage.metadata,
  [season.id,season.status,season.updatedAt,season.isActive,series.isEnabled],countryTuple(host),eligible.map(e=>countryTuple(e.country)),ptr,finalRows,
  classRows,allRegistrations,numbers,classes,cancellationWitnesses,cancellationMutations];
 const contextDigest=createHash('sha256').update(JSON.stringify(['USD_FINAL_FIELD_EVIDENCE',1,privateContext])).digest('hex');
 return {
  version:1,capability:'INTERNAL_FINAL_FIELD_EVIDENCE' as const,scope,contextDigest,finalSlotMatches,
  nationalSeriesEnabled:series.kind==='NATIONAL'?series.isEnabled:null,
  internationalSeriesEnabled:series.kind==='INTERNATIONAL'?series.isEnabled:null,
  configuredParticipatingCountries:[...eligibleCodes],hostIsNotParticipationProof:true as const,
  programme,
  roster:{activeRegistrations:registrations.length,cancelledRegistrations:cancelledCount,distinctParticipants:participantIds.size,
   registeredClasses:classes.filter(c=>byRegistration.get(c.registrationId)?.status==='ACTIVE').length,noCurrentDeclaration,currentDeclarationAfterRegistration:afterRegistration,currentDeclarationOutsideConfiguredCountries:notInConfiguredCountries,historicalRepresentationProven:false as const},
  cancellationHistory:{legacyArchivalShape,retainedGraphShape,otherShape,proofVerified:false as const},
  qualificationAuthorized:false as const,admissionAuthorized:false as const,publishAuthorized:false as const,awardAuthorized:false as const,
  blockingReasons:[...blockers],
 };
}
