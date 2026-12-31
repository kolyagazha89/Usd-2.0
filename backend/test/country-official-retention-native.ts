import {randomUUID} from 'node:crypto';
import {isPrismaWriteConflict} from '../src/common/prisma-write-conflict';
import {PrismaService} from '../src/prisma/prisma.service';
import {DisqualificationsService} from '../src/disqualifications/disqualifications.service';
import {CompetitionRecalculationService} from '../src/disqualifications/competition-recalculation.service';
import {RecordsService} from '../src/records/records.service';
import {ResultsRankingService} from '../src/results/results-ranking.service';
import {readCountryFirstOfficialProtocolPublication} from '../src/competition-contexts/country-first-official-protocol-receipt';

async function enabled(db:PrismaService){
 const [schema]=await db.$queryRaw<{present:boolean}[]>`SELECT to_regclass('public."CountryOfficialSanctionEpoch"') IS NOT NULL AS present`;
 return schema?.present===true;
}
/** Execute the real publication while a second Serializable transaction retains
 * a snapshot of the old no-result state. Its attempted FORMAT insert must fail
 * rather than commit against a hidden official receipt. */
export async function publishWithStaleSanctionProbe<T>(db:PrismaService,participantId:string,adminId:string,publish:()=>Promise<T>){
 if(!await enabled(db))return publish();
 let ready!:()=>void,go!:(published:boolean)=>void;
 const started=new Promise<void>(r=>{ready=r;}),released=new Promise<boolean>(r=>{go=r;});
 const operation=db.$transaction(async tx=>{
  await tx.result.count();ready();
  if(!await released)return false;
  await tx.disqualification.create({data:{id:randomUUID(),participantId,issuedByUserId:adminId,scope:'FORMAT',reason:'Synthetic stale transaction'}});
  return true;
 },{isolationLevel:'Serializable',maxWait:3000,timeout:15000}).then(value=>({value,error:null as unknown}),error=>({value:false,error}));
 await Promise.race([started,operation.then(o=>{throw o.error??Error('Stale sanction transaction ended early');})]);
 let result:T;
 try{result=await publish();}catch(e){go(false);await operation;throw e;}
 go(true);const outcome=await operation;
 expect(outcome.value).toBe(false);expect(isPrismaWriteConflict(outcome.error)).toBe(true);
 expect(await db.disqualification.count({where:{participantId,scope:'FORMAT',status:'ACTIVE'}})).toBe(0);
 return result;
}

/** Called only in the exact disposable 179 publication fixture, after success.
 * No generated/fabricated receipt or disabled trigger is used. */
export async function assertCountryOfficialRetentionNative(db:PrismaService,stageId:string,adminId:string){
 if(!await enabled(db))return;
 const original=await db.$transaction(tx=>readCountryFirstOfficialProtocolPublication(tx,stageId));
 if(!original||original.results.length!==1)throw Error('Expected real first official fixture receipt');
 const result=await db.result.findUniqueOrThrow({where:{id:original.results[0].resultId},include:{registration:true,registrationClass:true}});
 const reg=result.registration,rc=result.registrationClass;
 const inspection=await db.inspection.findUniqueOrThrow({where:{registrationId:reg.id}});
 const record=await db.record.findUniqueOrThrow({where:{resultId:result.id}});
 const cycle=await db.entryFeeParticipationCycle.findFirstOrThrow({where:{registrationId:reg.id},include:{state:true}});
 const state=cycle.state!;

 const recalc=new CompetitionRecalculationService(db,new ResultsRankingService(db),new RecordsService(db));
 const sanctions=new DisqualificationsService(db,recalc);
 const format={participantId:reg.participantId,scope:'FORMAT' as const,reason:'Synthetic nationwide sanction',issuedByUserId:adminId};
 await expect(sanctions.create(format)).rejects.toMatchObject({status:409,response:{code:'NATIONAL_OFFICIAL_SANCTION_RECONCILIATION_REQUIRED'}});
 await expect(db.disqualification.create({data:format})).rejects.toThrow();
 await expect(db.disqualification.create({data:{...format,scope:'STAGE',stageId}})).rejects.toThrow();
 await expect(db.disqualification.create({data:{...format,scope:'SEASON',seasonId:original.seasonId}})).rejects.toThrow();
 expect(await db.disqualification.count({where:{participantId:reg.participantId}})).toBe(0);

 await expect(db.result.update({where:{id:result.id},data:{place:2}})).rejects.toThrow();
 await expect(db.result.delete({where:{id:result.id}})).rejects.toThrow();
 await expect(db.record.update({where:{id:record.id},data:{isCurrent:false}})).rejects.toThrow();
 await expect(db.record.create({data:{classId:record.classId,seriesCode:original.seriesCode,value:'160.000',unit:record.unit,achievedAt:new Date(),isCurrent:true}})).rejects.toThrow();
 await expect(db.registration.update({where:{id:reg.id},data:{status:'CANCELLED'}})).rejects.toThrow();
 await expect(db.registrationNumber.updateMany({where:{registrationId:reg.id},data:{number:55}})).rejects.toThrow();
 await expect(db.registrationClass.delete({where:{id:rc.id}})).rejects.toThrow();
 await expect(db.inspection.update({where:{id:inspection.id},data:{status:'FAILED'}})).rejects.toThrow();
 await expect(db.entryFeeReceipt.create({data:{id:randomUUID(),operationId:randomUUID(),requestDigest:'a'.repeat(64),cycleId:cycle.id,assessmentId:state.currentAssessmentId,assessmentRevision:state.currentRevision,kind:'COLLECTION',amountMinor:1n,actorId:adminId,tender:'CASH',occurredAt:new Date(),evidenceRef:'retention synthetic'}})).rejects.toThrow();

 // Operator erasure cannot be abused to change score/place or clear a
 // different actor; the current ordinary profile may still be hidden.
 if(result.createdByUserId){
  await expect(db.$transaction(async tx=>{await tx.$queryRaw`SELECT set_config('usd.country_judge_assignment_v2_erase_user','synthetic-unrelated-actor',true)`;await tx.result.update({where:{id:result.id},data:{createdByUserId:null}});})).rejects.toThrow();
  await expect(db.$transaction(async tx=>{await tx.$queryRaw`SELECT set_config('usd.country_judge_assignment_v2_erase_user',${result.createdByUserId},true)`;await tx.result.update({where:{id:result.id},data:{createdByUserId:null,place:2}});})).rejects.toThrow();
 }
 await db.participant.update({where:{id:reg.participantId},data:{isPublic:false}});
 expect((await db.result.findUniqueOrThrow({where:{id:result.id}})).place).toBe(result.place);
 expect((await db.record.findUniqueOrThrow({where:{id:record.id}})).isCurrent).toBe(true);
 expect(await db.$transaction(tx=>readCountryFirstOfficialProtocolPublication(tx,stageId))).toEqual(original);

 // FORMAT remains actionable for unaffected athletes, and the same
 // existing sanction cannot be revoked when detached non-RU record history
 // subsequently needs distinct reconciliation. No national stage writer is used.
 const p=await db.participant.create({data:{id:randomUUID(),firstName:'Synthetic',lastName:'Unrelated'}});
 const ban=await sanctions.create({...format,participantId:p.id});
 expect(ban.status).toBe('ACTIVE');
 await db.record.create({data:{classId:record.classId,seriesCode:'KZ',participantId:p.id,value:'100.000',unit:record.unit,achievedAt:new Date(),isCurrent:true}});
 await expect(sanctions.revoke(ban.id,{revokedByUserId:adminId,revokeReason:'Synthetic reversal'})).rejects.toMatchObject({status:409,response:{code:'NATIONAL_OFFICIAL_SANCTION_RECONCILIATION_REQUIRED'}});
 await expect(db.disqualification.update({where:{id:ban.id},data:{status:'REVOKED'}})).rejects.toThrow();
 expect((await db.disqualification.findUniqueOrThrow({where:{id:ban.id}})).status).toBe('ACTIVE');
}
