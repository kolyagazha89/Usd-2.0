import { randomUUID } from 'node:crypto';
import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client';
import { isoCurrencyExponent } from '../entry-fees/iso-currency-exponent';
import { entryFeeBalance } from '../entry-fees/entry-fee-balance';
import { assertEntryFeeVenueReady } from '../entry-fees/venue-fee-readiness';
import { EntryFeeQuoteError, quoteEntryFee, type EntryFeeQuote, type CountryEntryFeePolicy, type StageEntryFeePolicy } from './entry-fee-quote';

type Tx=Prisma.TransactionClient;
type FeeActor={sub:string;role:string;participantId?:string|null;customRoleId?:string|null};
/** Fresh actual identity/permission inside the priced transaction. A staff
 * account using /me is still a participant only for its own linked profile. */
export async function assertFreshRegistrationFeeActor(tx:Tx,actor:FeeActor,participantId:string,source:'PRE_REGISTRATION'|'ON_SITE'){
 const [row]=await tx.$queryRaw<{role:string;participantId:string|null;customRoleId:string|null;isActive:boolean;emailVerifiedAt:Date|null;sportAuthorityMode:string}[]>`
   SELECT role::text AS role,"participantId","customRoleId","isActive","emailVerifiedAt","sportAuthorityMode"::text AS "sportAuthorityMode"
   FROM "User" WHERE id=${actor.sub} FOR SHARE`;
 if(!row?.isActive||!row.emailVerifiedAt)throw new ForbiddenException('Учётная запись недоступна');
 if(source==='PRE_REGISTRATION'){
  if(row.participantId!==participantId||actor.participantId!==participantId)throw new ForbiddenException('Нет доступа к профилю участника');
  return;
 }
 if(row.sportAuthorityMode!=='LEGACY_RU')throw new ForbiddenException('Недоступная спортивная серия');
 if(actor.role==='ADMIN'&&row.role==='ADMIN')return;
 if(!actor.customRoleId||row.customRoleId!==actor.customRoleId)throw new ForbiddenException('Недостаточно прав на регистрацию на месте');
 const [role]=await tx.$queryRaw<{permissions:unknown}[]>`SELECT permissions FROM "Role" WHERE id=${actor.customRoleId} FOR SHARE`;
 const permissions=role?.permissions as Record<string,unknown>|undefined;
 const registration=permissions?.registrations;
 const allows=Array.isArray(registration)?registration.includes('create')||registration.includes('*'):
  Boolean(registration&&typeof registration==='object'&&([true,'*'] as unknown[]).includes((registration as Record<string,unknown>).create));
 if(!allows)throw new ForbiddenException('Недостаточно прав на регистрацию на месте');
}

type StageContext={id:string;seasonId:string;seasonStatus:string;seriesCode:string;hostCountryCode:string|null};
type CurrencyContext={code:string;currencyCode:string;currencyExponent:number|null;isEnabled:boolean};
type FeeContext=StageContext & {hostCountryCode:string;currency:{code:string;exponent:number}};
export function feeConflict(code:string,message='Стоимость участия изменилась или недоступна. Обновите заявку.'):never {
 throw new ConflictException({code,message});
}
const max=BigInt(Number.MAX_SAFE_INTEGER);
function minor(value:bigint){if(typeof value!=='bigint'||value<0n||value>max)feeConflict('FEE_TARIFF_UNAVAILABLE');return Number(value)}

/** Called only after the existing stage allocation advisory lock, matching the
 * tariff editor's stage -> country order. Hold actual rows until commit so
 * both stage overrides and country policy updates serialize with acceptance. */
export async function lockFeeStageContext(tx:Tx,stageId:string):Promise<FeeContext>{
 const [stage]=await tx.$queryRaw<StageContext[]>`SELECT st.id,st."seasonId",se.status::text AS "seasonStatus",COALESCE(se."seriesCode",'RU') AS "seriesCode",st."hostCountryCode"
   FROM "Stage" st JOIN "Season" se ON se.id=st."seasonId"
   WHERE st.id=${stageId} AND (se."seriesCode"='RU' OR se."seriesCode" IS NULL)
   FOR UPDATE OF st FOR SHARE OF se`;
 if(!stage)throw new NotFoundException('Этап не найден');
 if(!stage.hostCountryCode||stage.seriesCode!=='RU')feeConflict('FEE_TARIFF_UNAVAILABLE');
 await assertEntryFeeVenueReady(tx,stageId);
 const [country]=await tx.$queryRaw<CurrencyContext[]>`SELECT code,"currencyCode","currencyExponent","isEnabled"
   FROM "Country" WHERE code=${stage.hostCountryCode} FOR SHARE`;
 if(!country||!country.isEnabled||country.currencyExponent===null||
   isoCurrencyExponent(country.currencyCode)!==country.currencyExponent)feeConflict('FEE_TARIFF_UNAVAILABLE');
 return {...stage,hostCountryCode:stage.hostCountryCode,currency:{code:country.currencyCode,exponent:country.currencyExponent}};
}
type PolicyRow={id:string;revision:number;countryCode:string;currencyCode:string;currencyExponent:number;enabled:boolean;baseMinor:bigint;additionalClassMinor:bigint};
const commonPolicy=(r:PolicyRow)=>({id:r.id,revision:r.revision,countryCode:r.countryCode,enabled:r.enabled,
 currency:{code:r.currencyCode,exponent:r.currencyExponent},baseMinor:minor(r.baseMinor),additionalClassMinor:minor(r.additionalClassMinor)});
export async function currentRegistrationFeeQuote(tx:Tx,context:FeeContext,carId:string,classIds:string[],eligibleClassIds:string[]):Promise<EntryFeeQuote>{
 const country=await tx.countryEntryFeeTariffCurrent.findUnique({where:{countryCode:context.hostCountryCode},include:{version:true}});
 const stage=await tx.stageEntryFeeTariffCurrent.findUnique({where:{stageId:context.id},include:{version:true}});
 const countryPolicy:CountryEntryFeePolicy|null=country?{kind:'COUNTRY',...commonPolicy(country.version)}:null;
 const stagePolicy:StageEntryFeePolicy|null=stage?{kind:'STAGE',stageId:stage.version.stageId,...commonPolicy(stage.version)}:null;
 try{return quoteEntryFee({stageId:context.id,seasonId:context.seasonId,carId,seriesCode:context.seriesCode,
  hostCountryCode:context.hostCountryCode,currency:context.currency,classIds,
  eligibleClasses:eligibleClassIds.map(classId=>({stageId:context.id,classId,isEligible:true})),countryPolicy,stagePolicy});}
 catch(e){if(e instanceof EntryFeeQuoteError)feeConflict('FEE_TARIFF_UNAVAILABLE');throw e}
}
export function serializeFeeQuote(quote:EntryFeeQuote){
 return {...quote,policy:{...quote.policy,baseMinor:String(quote.policy.baseMinor),additionalClassMinor:String(quote.policy.additionalClassMinor)},
  lines:quote.lines.map(line=>({...line,unitMinor:String(line.unitMinor),totalMinor:String(line.totalMinor)})),totalMinor:String(quote.totalMinor)};
}
export type RegistrationFeeQuoteResponse={status:'DISABLED'}|{status:'QUOTED';quote:ReturnType<typeof serializeFeeQuote>};
export function validFeeQuoteDigest(value:unknown):value is string {
 return typeof value==='string'&&value.length===64&&/^[a-f0-9]{64}$/.test(value);
}

/** Select only financial magnitudes and immutable scope; never evidence/actor IDs. */
export const feeCycleSummarySelect={
 id:true,cycleNumber:true,stageId:true,registrationId:true,carId:true,seasonId:true,seriesCode:true,
 countryCode:true,currencyCode:true,currencyExponent:true,
 state:{select:{status:true,currentAssessmentId:true,currentRevision:true,currentAssessment:{select:{id:true,cycleId:true,revision:true,totalMinor:true,quoteDigest:true}}}},
 assessments:{select:{receipts:{select:{kind:true,amountMinor:true}}}},
} as const satisfies Prisma.EntryFeeParticipationCycleSelect;
type FeeCycleSummaryRow=Prisma.EntryFeeParticipationCycleGetPayload<{select:typeof feeCycleSummarySelect}>;
/** Prisma's conditional include type erases nested selection in the generated
 * union; the actual central query uses feeCycleSummarySelect, LAN omits it.
 * A missing/malformed projection must never masquerade as payment evidence. */
export function readFeeCycleSummaryRows(value:unknown):FeeCycleSummaryRow[]|undefined {
 if(value===undefined)return undefined;
 if(!Array.isArray(value)||!value.every(row=>row&&typeof row==='object'&&'state' in row&&Array.isArray(row.assessments)))
  feeConflict('FEE_BALANCE_INCONSISTENT');
 return value as FeeCycleSummaryRow[];
}


function netForCycle(cycle:FeeCycleSummaryRow):bigint {
 let net=0n;
 for(const assessment of cycle.assessments)for(const receipt of assessment.receipts){
  if(typeof receipt.amountMinor!=='bigint'||receipt.amountMinor<=0n||receipt.amountMinor>max)feeConflict('FEE_BALANCE_INCONSISTENT');
  if(receipt.kind==='COLLECTION')net+=receipt.amountMinor;
  else if(receipt.kind==='CORRECTION_REVERSAL'||receipt.kind==='REFUND')net-=receipt.amountMinor;
  else feeConflict('FEE_BALANCE_INCONSISTENT');
 }
 if(net<0n||net>max)feeConflict('FEE_BALANCE_INCONSISTENT');
 return net;
}
export function registrationFeeSummary(cycles:FeeCycleSummaryRow[]|undefined,scope:{id:string;stageId:string;carId?:string;status?:string}){
 const cycle=cycles?.[0];
 if(!cycle)return {status:'UNKNOWN' as const};
 if(cycle.registrationId!==scope.id||cycle.stageId!==scope.stageId||cycle.seriesCode!=='RU'||
   (scope.carId!==undefined&&cycle.carId!==scope.carId)||cycles?.length!==1)feeConflict('FEE_BALANCE_INCONSISTENT');
 const state=cycle.state,assessment=state?.currentAssessment;
 if(scope.status==='ACTIVE'&&state?.status!=='ACTIVE')return {status:'UNKNOWN' as const};
 if(!assessment||assessment.id!==state.currentAssessmentId||assessment.cycleId!==cycle.id||assessment.revision!==state.currentRevision||!validFeeQuoteDigest(assessment.quoteDigest))
  feeConflict('FEE_BALANCE_INCONSISTENT');
 const net=netForCycle(cycle);
 let balance:ReturnType<typeof entryFeeBalance>;
 try{balance=entryFeeBalance(assessment.totalMinor,net)}catch{feeConflict('FEE_BALANCE_INCONSISTENT')}
 return {cycleId:cycle.id,assessmentId:assessment.id,revision:assessment.revision,quoteDigest:assessment.quoteDigest,cycleStatus:state.status,
   currencyCode:cycle.currencyCode,currencyExponent:cycle.currencyExponent,...balance};
}

/** Any prior collected cash on a closed cycle must be reconciled explicitly;
 * neither a new tariff nor a re-registration can erase it. Read after the
 * existing registration lock; no financial operation is written here. */
export function nextFeeCycleNumber(cycles:FeeCycleSummaryRow[]|undefined,scope?:{registrationId:string;stageId:string;carId:string}):number {
 let highest=0;
 for(const cycle of cycles??[]){
  if((scope&&(cycle.registrationId!==scope.registrationId||cycle.stageId!==scope.stageId||cycle.carId!==scope.carId))||cycle.seriesCode!=='RU'||!cycle.state||cycle.state.status==='ACTIVE'||netForCycle(cycle)!==0n)feeConflict('FEE_PREVIOUS_CYCLE_UNRESOLVED','Предыдущий цикл участия требует финансовой сверки.');
  if(!Number.isInteger(cycle.cycleNumber)||cycle.cycleNumber<1)feeConflict('FEE_BALANCE_INCONSISTENT');
  highest=Math.max(highest,cycle.cycleNumber);
 }
 if(highest===2147483647)feeConflict('FEE_CYCLE_EXHAUSTED');
 return highest+1;
}

export async function freezeRegistrationFee(tx:Tx,registrationId:string,cycleNumber:number,source:'PRE_REGISTRATION'|'ON_SITE',actorId:string,quote:EntryFeeQuote){
 const cycleId=randomUUID(),assessmentId=randomUUID();
 const policy=quote.policy;
 await tx.entryFeeParticipationCycle.create({data:{id:cycleId,registrationId,cycleNumber,stageId:quote.stageId,seasonId:quote.seasonId,carId:quote.carId,
  seriesCode:quote.seriesCode,countryCode:quote.hostCountryCode,currencyCode:quote.currency.code,currencyExponent:quote.currency.exponent,
  source,policySource:policy.kind,countryTariffVersionId:policy.kind==='COUNTRY'?policy.id:null,stageTariffVersionId:policy.kind==='STAGE'?policy.id:null}});
 await tx.entryFeeAssessment.create({data:{id:assessmentId,cycleId,revision:1,source:'REGISTRATION',quoteVersion:quote.version,quoteDigest:quote.digest,
  classIds:[...quote.classIds],baseMinor:BigInt(policy.baseMinor),additionalClassMinor:BigInt(policy.additionalClassMinor),
  totalMinor:BigInt(quote.totalMinor),createdByActorId:actorId}});
 await tx.entryFeeCycleState.create({data:{cycleId,registrationId,currentAssessmentId:assessmentId,currentRevision:1,status:'ACTIVE'}});
}

/** Close atomically with registration cancellation. Original assessment and
 * received evidence stay untouched. Actual refund may be authorized later. */
export async function closeRegistrationFee(tx:Tx,registrationId:string,cycles:FeeCycleSummaryRow[]|undefined,actorId:string){
 const active=(cycles??[]).filter(c=>c.state?.status==='ACTIVE');
 if(active.length>1||((cycles?.length??0)>0&&active.length!==1))feeConflict('FEE_BALANCE_INCONSISTENT');
 if(!active.length)return;
 const cycle=active[0];
 if(cycle.registrationId!==registrationId||cycle.seriesCode!=='RU'||!cycle.state)feeConflict('FEE_BALANCE_INCONSISTENT');
 netForCycle(cycle); // fail closed for contradictory receipt evidence
 await tx.entryFeeCycleState.update({where:{cycleId:cycle.id,status:'ACTIVE',currentRevision:cycle.state.currentRevision},
  data:{status:'CANCELLED',closedAt:new Date(),closedByActorId:actorId,closeReason:'REGISTRATION_CANCELLED'}});
}

/** Inspection edits retain the originally agreed tariff and cash evidence. */
export async function prepareFeeClassRevision(tx:Tx,context:FeeContext,registration:{id:string;stageId:string;carId:string;status:string},before:string[],after:string[],eligible:string[],actor:{userId:string;role:string;customRoleId?:string}){
 const [user]=await tx.$queryRaw<{role:string;customRoleId:string|null;isActive:boolean;emailVerifiedAt:Date|null;sportAuthorityMode:string}[]>`SELECT role::text AS role,"customRoleId","isActive","emailVerifiedAt","sportAuthorityMode"::text AS "sportAuthorityMode" FROM "User" WHERE id=${actor.userId} FOR SHARE`;
 if(!user?.isActive||!user.emailVerifiedAt||user.sportAuthorityMode!=='LEGACY_RU')throw new ForbiddenException('Недостаточно прав на изменение классов');
 if(!(actor.role==='ADMIN'&&user.role==='ADMIN')){
  if(!actor.customRoleId||user.customRoleId!==actor.customRoleId)throw new ForbiddenException('Недостаточно прав на изменение классов');
  const [role]=await tx.$queryRaw<{permissions:unknown}[]>`SELECT permissions FROM "Role" WHERE id=${actor.customRoleId} FOR SHARE`;
  const permission=(role?.permissions as Record<string,unknown>|undefined)?.inspections;
  if(!(Array.isArray(permission)?permission.includes('update')||permission.includes('*'):Boolean(permission&&typeof permission==='object'&&([true,'*'] as unknown[]).includes((permission as Record<string,unknown>).update))))throw new ForbiddenException('Недостаточно прав на изменение классов');
 }
 const states=await tx.$queryRaw<{cycleId:string}[]>`SELECT "cycleId" FROM "EntryFeeCycleState" WHERE "registrationId"=${registration.id} AND status='ACTIVE' FOR UPDATE`;
 if(states.length!==1)feeConflict('FEE_BALANCE_INCONSISTENT');
 const cycle=await tx.entryFeeParticipationCycle.findUnique({where:{id:states[0].cycleId},include:{countryPolicy:true,stagePolicy:true,state:{include:{currentAssessment:true}},assessments:{select:{receipts:{select:{kind:true,amountMinor:true}}}}}});
 if(!cycle||cycle.registrationId!==registration.id||cycle.stageId!==context.id||cycle.carId!==registration.carId||cycle.seasonId!==context.seasonId||cycle.seriesCode!==context.seriesCode||cycle.countryCode!==context.hostCountryCode||cycle.currencyCode!==context.currency.code||cycle.currencyExponent!==context.currency.exponent)feeConflict('FEE_BALANCE_INCONSISTENT');
 const state=cycle.state,assessment=state?.currentAssessment;
 const summary=registrationFeeSummary([cycle],registration);
 if(!state||state.status!=='ACTIVE'||!assessment)feeConflict('FEE_BALANCE_INCONSISTENT');
 if((cycle.policySource==='COUNTRY'&&(!cycle.countryPolicy||cycle.stagePolicy))||(cycle.policySource==='STAGE'&&(!cycle.stagePolicy||cycle.countryPolicy)))feeConflict('FEE_BALANCE_INCONSISTENT');
 const calc=(classIds:string[],catalog:string[])=>{
  try{return quoteEntryFee({stageId:context.id,seasonId:context.seasonId,carId:registration.carId,seriesCode:context.seriesCode,hostCountryCode:context.hostCountryCode,currency:context.currency,classIds,
  eligibleClasses:catalog.map(classId=>({stageId:context.id,classId,isEligible:true})),
  countryPolicy:cycle.countryPolicy?{kind:'COUNTRY',...commonPolicy(cycle.countryPolicy)}:null,stagePolicy:cycle.stagePolicy?{kind:'STAGE',stageId:cycle.stagePolicy.stageId,...commonPolicy(cycle.stagePolicy)}:null});}
  catch(error){if(error instanceof EntryFeeQuoteError)feeConflict('FEE_TARIFF_UNAVAILABLE');throw error}
 };
 const previous=calc(before,before);
 if(previous.digest!==assessment.quoteDigest||BigInt(previous.totalMinor)!==assessment.totalMinor||assessment.classIds.length!==previous.classIds.length||!previous.classIds.every(id=>assessment.classIds.includes(id))||assessment.baseMinor!==BigInt(previous.policy.baseMinor)||assessment.additionalClassMinor!==BigInt(previous.policy.additionalClassMinor))feeConflict('FEE_BALANCE_INCONSISTENT');
 const next=calc(after,eligible);
 if(next.digest===previous.digest)return {changed:false,commit:async()=>summary};
 if(state.currentRevision>=2147483647)feeConflict('FEE_CYCLE_EXHAUSTED');
 return {changed:true,commit:async()=>{
  const id=randomUUID(),revision=state.currentRevision+1;
  await tx.entryFeeAssessment.create({data:{id,cycleId:cycle.id,revision,source:'CLASS_CHANGE',quoteVersion:next.version,quoteDigest:next.digest,classIds:[...next.classIds],baseMinor:BigInt(next.policy.baseMinor),additionalClassMinor:BigInt(next.policy.additionalClassMinor),totalMinor:BigInt(next.totalMinor),createdByActorId:actor.userId}});
  await tx.entryFeeCycleState.update({where:{cycleId:cycle.id,status:'ACTIVE',currentRevision:state.currentRevision,currentAssessmentId:state.currentAssessmentId},data:{currentRevision:revision,currentAssessmentId:id}});
  return registrationFeeSummary([{...cycle,state:{...state,currentRevision:revision,currentAssessmentId:id,currentAssessment:{id,cycleId:cycle.id,revision,totalMinor:BigInt(next.totalMinor),quoteDigest:next.digest}}}],registration);
 }};
}
