import {createHash} from 'node:crypto';
import {ConflictException} from '@nestjs/common';
import type {Prisma} from '../generated/prisma/client';
import {readFinalFieldEvidence} from './final-field-evidence';
import {readStageCancellationReconciliation} from './stage-cancellation-reconciliation';
import {draftCountryCode} from './draft-catalog-validation';

const MAX_ACTIVE_REGISTRATIONS=300;
const seriesPattern=/^[A-Z][A-Z0-9_-]{1,31}$/;
const uuidV4Pattern=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const hold=()=>new ConflictException('Точный состав финала требует сверки');
const countrySelect={code:true,isEnabled:true,nationalSeries:{select:{code:true,kind:true,countryCode:true,isEnabled:true}}} satisfies Prisma.CountrySelect;
type Country=Prisma.CountryGetPayload<{select:typeof countrySelect}>;
const knownCountry=(row:Country)=>{
 try{draftCountryCode(row.code)}catch{return false;}
 const s=row.nationalSeries;
 return row.isEnabled&&!!s&&s.isEnabled&&s.kind==='NATIONAL'&&s.countryCode===row.code&&seriesPattern.test(s.code)&&s.code!=='INT'&&(row.code==='RU'?s.code==='RU':s.code!=='RU');
};
const validTime=(v:Date)=>v instanceof Date&&Number.isFinite(v.getTime());

/** Internal evidence for a future, explicitly approved qualification policy.
 * Current country declarations are mutable and not an immutable event-time
 * witness, even if their stored timestamp precedes registration. Neither
 * host/series nor a national admission witness establishes representation.
 * This function has no policy approval, grant, write or public entry point.
 * The combined digest binds private evidence; never expose it publicly. */
export async function readFinalQualificationEvidence(tx:Prisma.TransactionClient,input:unknown){
 const field=await readFinalFieldEvidence(tx,input);
 const scope=field.scope;
 const cancellation=await readStageCancellationReconciliation(tx,scope);
 if(cancellation.localCancelledCount!==field.roster.cancelledRegistrations)throw hold();
 const configured=field.configuredParticipatingCountries;
 const registry=await tx.country.findMany({where:{code:{in:configured}},orderBy:{code:'asc'},take:250,select:countrySelect});
 if(registry.length!==configured.length||new Set(registry.map(c=>c.code)).size!==configured.length||registry.some(c=>!configured.includes(c.code)))throw hold();
 const ready=new Set(registry.filter(knownCountry).map(c=>c.code));
 const active=await tx.registration.findMany({where:{stageId:scope.stageId,status:'ACTIVE'},orderBy:{id:'asc'},take:MAX_ACTIVE_REGISTRATIONS+1,select:{id:true,participantId:true,registeredAt:true,participant:{select:{id:true,mergeAsSource:{select:{targetId:true}},user:{select:{id:true,isActive:true,emailVerifiedAt:true}},athleteCountryRepresentation:{select:{userId:true,countryCode:true,revision:true,declaredAt:true}}}}}});
 if(active.length>MAX_ACTIVE_REGISTRATIONS||active.length!==field.roster.activeRegistrations)throw hold();
 const timing={currentAtOrBeforeRegistration:0,currentAfterRegistration:0,noBoundCurrentDeclaration:0,malformedCurrentDeclaration:0};
 const country={configuredRegistryReady:0,configuredRegistryNotReady:0,outsideConfiguredCountries:0,unknown:0};
 for(const row of active){
  const p=row.participant,d=p.athleteCountryRepresentation;
  if(p.id!==row.participantId||p.mergeAsSource||!p.user?.isActive||!p.user.emailVerifiedAt||!d||d.userId!==p.user.id){timing.noBoundCurrentDeclaration++;country.unknown++;continue;}
  let validCountry=true;
  try{draftCountryCode(d.countryCode)}catch{validCountry=false;}
  if(!validCountry||!uuidV4Pattern.test(d.revision)||!validTime(d.declaredAt)||!validTime(row.registeredAt)||!validTime(p.user.emailVerifiedAt)){timing.malformedCurrentDeclaration++;country.unknown++;continue;}
  if(d.declaredAt>row.registeredAt)timing.currentAfterRegistration++;else timing.currentAtOrBeforeRegistration++;
  if(!configured.includes(d.countryCode))country.outsideConfiguredCountries++;
  else if(ready.has(d.countryCode))country.configuredRegistryReady++;
  else country.configuredRegistryNotReady++;
 }
 // Timing and country are separate partitions of active registration rows;
 // e.g. an after-registration declaration may also be outside the configured
 // national roster. The counts never assert or infer historical affiliation.
 const representation={snapshotUnit:'ACTIVE_REGISTRATION' as const,activeRegistrations:active.length,distinctParticipants:field.roster.distinctParticipants,timing,country,historicalRepresentationProven:0 as const,historicalRepresentationMissing:active.length};
 const blockers=new Set<string>(field.blockingReasons);
 // The field reader's original blocker is about evidence only. A complete
 // exact native proof may resolve that blocker; the separate, unapproved
 // exclusion policy is never resolved. Reverse-only contamination must hold
 // even if the basic field reader found no local cancelled registration.
 if(cancellation.status==='VERIFIED_VERSIONED_NATIONAL_CANCELLATIONS')blockers.delete('CANCELLATION_HISTORY_REQUIRES_PROOF');
 else if(cancellation.provenanceTargetCount>0)blockers.add('CANCELLATION_HISTORY_REQUIRES_PROOF');
 if(cancellation.provenanceTargetCount>0)blockers.add('CANCELLATION_EXCLUSION_POLICY_MISSING');
 const contextDigest=createHash('sha256').update(JSON.stringify(['USD_FINAL_QUALIFICATION_EVIDENCE',1,field.contextDigest,cancellation.contextDigest,registry,active,representation])).digest('hex');
 return {version:1,capability:'INTERNAL_FINAL_QUALIFICATION_EVIDENCE' as const,status:'HOLD' as const,scope,contextDigest,finalSlotMatches:field.finalSlotMatches,programme:field.programme,configuredParticipatingCountries:configured,hostIsNotParticipationProof:true as const,representation,cancellation,
  approvedQualificationPolicyPresent:false as const,operationAuthorityProven:false as const,qualificationAuthorized:false as const,admissionAuthorized:false as const,publishAuthorized:false as const,awardAuthorized:false as const,exclusionAuthorized:false as const,moneyMovementAuthorized:false as const,blockingReasons:[...blockers]};
}
