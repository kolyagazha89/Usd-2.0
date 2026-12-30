import {jest} from '@jest/globals';
import {PrismaService} from '../src/prisma/prisma.service';
import {EntryFeeReceiptService} from '../src/entry-fees/entry-fee-receipt.service';

jest.setTimeout(60_000);
const suite=process.env.USD_ENTRY_FEE_RECEIPT_TEST==='1'?describe:describe.skip;
suite('actual PostgreSQL 18 receipt concurrency on disposable dedicated clone',()=>{
 let db:PrismaService,other:PrismaService,safe=false;
 const oldGate=process.env.USD_ENTRY_FEES_ENABLED;
 const actor={sub:'entry-fee-receipt-admin-fixture',role:'ADMIN',sportAuthorityMode:'LEGACY_RU'} as const;
 const id='entry-fee-receipt-fixture';
 const op1='11111111-1111-4111-8111-111111111111',op2='22222222-2222-4222-8222-222222222222',
   op3='33333333-3333-4333-8333-333333333333',op4='44444444-4444-4444-8444-444444444444',op5='55555555-5555-4555-8555-555555555555',
   op6='66666666-6666-4666-8666-666666666666',op7='77777777-7777-4777-8777-777777777777';
 const request=(operationId:string,patch:Record<string,unknown>={})=>({
   operationId,cycleId:id,assessmentId:id,revision:1,currencyCode:'RUB',currencyExponent:2,
   amountMinor:'500',evidenceRef:'synthetic-cash-record',confirmed:true,tender:'CASH',occurredAt:new Date().toISOString(),...patch,
 });
 beforeAll(async()=>{
   const url=new URL(process.env.DATABASE_URL??'');
   if(!['postgresql:','postgres:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)||
      url.pathname!=='/usd_entry_fee_receipt_test'||url.search||url.hash)throw Error('Use only a dedicated disposable loopback PG18 database usd_entry_fee_receipt_test; CI must drop clone.');
   db=new PrismaService();other=new PrismaService();await db.$connect();await other.$connect();
   const [v]=await db.$queryRaw<Array<{version:string}>>`SELECT current_setting('server_version_num') AS version`;
   if(!v.version.startsWith('18')||await db.user.count()||await db.auditLog.count()||await db.season.count()||await db.stage.count()||await db.participant.count()||
      await db.registration.count()||await db.entryFeeParticipationCycle.count()||await db.entryFeeReceipt.count()||
      await db.countryEntryFeeTariffVersion.count()||await db.stageEntryFeeTariffVersion.count()||await db.entryFeeTariffOperation.count())throw Error('Empty migrated disposable PG18 clone required');
   safe=true;process.env.USD_ENTRY_FEES_ENABLED='1';
   // Committed synthetic fixtures allow actual concurrent, separate connections.
   // Immutable rows cannot be deleted by normal app operations; CI drops only
   // this explicitly named disposable clone after the suite, including failure.
   await db.$transaction(async tx=>{
     const country=await tx.country.findUniqueOrThrow({where:{code:'RU'}});
     expect(country.currencyExponent).toBeNull();
     await tx.country.update({where:{code:'RU'},data:{currencyExponent:2}});
     await tx.user.create({data:{id:actor.sub,email:'entry-fee-receipt-fixture@example.invalid',passwordHash:'not-real',role:'ADMIN',emailVerifiedAt:new Date()}});
     await tx.season.create({data:{id,name:'Synthetic RU receipt fixture',year:2196,seriesCode:'RU',status:'ACTIVE'}});
     await tx.stage.create({data:{id,seasonId:id,stageNumber:1,name:'Synthetic fee stage',date:new Date('2196-01-01'),hostCountryCode:'RU',status:'PUBLISHED'}});
     await tx.participant.create({data:{id,firstName:'Synthetic',lastName:'Fee'}});
     await tx.car.create({data:{id,participantId:id,brand:'Synthetic',model:'Fee',registrationNumber:'SYNTH-FEE'}});
     await tx.carConfiguration.create({data:{id,carId:id,name:'Synthetic fee config'}});
     await tx.carConfigurationVersion.create({data:{id,configurationId:id,version:1}});
     await tx.direction.create({data:{id,name:'Synthetic SPL'}});
     await tx.class.create({data:{id,directionId:id,code:'SYNTHETIC_FEE_CLASS',name:'Synthetic SPL'}});
     await tx.stageClass.create({data:{id,stageId:id,classId:id}});
     await tx.registration.create({data:{id,participantId:id,carId:id,stageId:id,configurationVersionId:id,configurationSnapshot:{},participantNumber:1,source:'PRE_REGISTRATION'}});
     await tx.registrationNumber.create({data:{id,registrationId:id,stageId:id,number:1,isPrimary:true}});
     await tx.registrationClass.create({data:{id,registrationId:id,classId:id,numberId:id}});
     await tx.countryEntryFeeTariffVersion.create({data:{id,countryCode:'RU',revision:1,currencyCode:'RUB',currencyExponent:2,enabled:true,baseMinor:500n,additionalClassMinor:100n}});
     await tx.countryEntryFeeTariffCurrent.create({data:{countryCode:'RU',versionId:id,currencyCode:'RUB',currencyExponent:2}});
     await tx.entryFeeParticipationCycle.create({data:{id,registrationId:id,stageId:id,seasonId:id,carId:id,seriesCode:'RU',countryCode:'RU',currencyCode:'RUB',currencyExponent:2,source:'PRE_REGISTRATION',policySource:'COUNTRY',countryTariffVersionId:id,cycleNumber:1}});
     await tx.entryFeeAssessment.create({data:{id,cycleId:id,revision:1,source:'REGISTRATION',quoteVersion:1,quoteDigest:'a'.repeat(64),classIds:[id],baseMinor:500n,additionalClassMinor:100n,totalMinor:500n,createdByActorId:actor.sub}});
     await tx.entryFeeCycleState.create({data:{cycleId:id,registrationId:id,currentAssessmentId:id,currentRevision:1,status:'ACTIVE'}});
   },{timeout:20_000});
 });
 afterAll(async()=>{
   if(safe){await db.$executeRawUnsafe('DROP TRIGGER IF EXISTS "entry_fee_fixture_reject_audit" ON "AuditLog"');await db.$executeRawUnsafe('DROP FUNCTION IF EXISTS "entry_fee_fixture_reject_audit"()');}
   if(oldGate===undefined)delete process.env.USD_ENTRY_FEES_ENABLED;else process.env.USD_ENTRY_FEES_ENABLED=oldGate;
   if(other)await other.$disconnect();if(db)await db.$disconnect();
 });
 it('one full payment across native connections, exact replay, no duplicate audit, bounded corrections and rollback on audit failure',async()=>{
   const service=new EntryFeeReceiptService(db),competitor=new EntryFeeReceiptService(other);
   expect(await service.details(actor,id)).toMatchObject({collectionAllowed:true,entryFee:{status:'UNPAID',dueMinor:'500'}});
   const first=request(op1),second=request(op2);
   const attempts=await Promise.allSettled([service.collect(actor,id,first),competitor.collect(actor,id,second)]);
   expect(attempts.filter(x=>x.status==='fulfilled')).toHaveLength(1);
   const loser=attempts.find(x=>x.status==='rejected') as PromiseRejectedResult;
   expect(loser.reason).toMatchObject({status:409});
   const winnerIndex=attempts.findIndex(x=>x.status==='fulfilled');
   const original=(attempts[winnerIndex] as PromiseFulfilledResult<any>).value;
   expect(await service.collect(actor,id,winnerIndex===0?first:second)).toEqual(original);
   expect(await db.entryFeeReceipt.count()).toBe(1);
   const correction={operationId:op3,cycleId:id,assessmentId:id,revision:1,currencyCode:'RUB',currencyExponent:2,amountMinor:'200',evidenceRef:'synthetic-correction',confirmed:true,originalCollectionId:original.id,reason:'Synthetic recording correction'};
   await service.reverse(actor,id,correction);
   const detail=await service.details(actor,id);
   expect(detail.entryFee).toMatchObject({status:'PARTIALLY_PAID',dueMinor:'200',collectedMinor:'300'});
   expect(detail.receipts.find(row=>row.kind==='COLLECTION')).toMatchObject({remainingAdjustableMinor:'300'});
   await expect(service.refund(actor,id,request(op4,{originalCollectionId:original.id,reason:'Synthetic refund',amountMinor:'301'}))).rejects.toMatchObject({status:409});
   await service.refund(actor,id,request(op4,{originalCollectionId:original.id,reason:'Synthetic refund',amountMinor:'300',evidenceRef:'synthetic-refund-1'}));
   expect((await service.details(actor,id)).entryFee).toMatchObject({status:'UNPAID',dueMinor:'500'});
   await expect(service.collect(actor,id,request(op5,{evidenceRef:'SYNTHETIC-CASH-RECORD'})))
     .rejects.toMatchObject({status:409,message:'ENTRY_FEE_EVIDENCE_ALREADY_RECORDED'});
   expect(await db.entryFeeReceipt.findUnique({where:{operationId:op5}})).toBeNull();
   // Deliberately fail the same transaction after receipt insertion. Native
   // rollback must leave neither operation evidence nor audit; retry can work.
   await db.$executeRawUnsafe(`CREATE FUNCTION "entry_fee_fixture_reject_audit"() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      IF NEW.entity='EntryFeeReceipt' THEN RAISE EXCEPTION 'synthetic audit failure'; END IF; RETURN NEW; END; $$`);
   await db.$executeRawUnsafe('CREATE TRIGGER "entry_fee_fixture_reject_audit" BEFORE INSERT ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION "entry_fee_fixture_reject_audit"()');
   const retry=request(op5,{evidenceRef:'synthetic-new-payment'});
   try{await expect(service.collect(actor,id,retry)).rejects.toThrow();expect(await db.entryFeeReceipt.findUnique({where:{operationId:op5}})).toBeNull();}
   finally{await db.$executeRawUnsafe('DROP TRIGGER "entry_fee_fixture_reject_audit" ON "AuditLog"');await db.$executeRawUnsafe('DROP FUNCTION "entry_fee_fixture_reject_audit"()');}
   await service.collect(actor,id,retry);
   await db.$transaction(async tx=>{
     await tx.entryFeeCycleState.update({where:{cycleId:id},data:{status:'CANCELLED',closedAt:new Date(),closedByActorId:actor.sub,closeReason:'Synthetic cancel'}});
     await tx.registration.update({where:{id},data:{status:'CANCELLED'}});
   });
   await service.refund(actor,id,request(op6,{originalCollectionId:op5,amountMinor:'500',reason:'Synthetic closed refund',evidenceRef:'synthetic-refund-closed'}));
   expect((await service.details(actor,id,id)).entryFee).toMatchObject({cycleStatus:'CANCELLED',collectedMinor:'0'});
   expect(await db.entryFeeReceipt.count()).toBe(5);
   const secondCycle=id+'-cycle-2',secondAssessment=id+'-assessment-2';
   await db.$transaction(async tx=>{
     await tx.registration.update({where:{id},data:{status:'ACTIVE'}});
     await tx.entryFeeParticipationCycle.create({data:{id:secondCycle,registrationId:id,stageId:id,seasonId:id,carId:id,seriesCode:'RU',countryCode:'RU',currencyCode:'RUB',currencyExponent:2,source:'PRE_REGISTRATION',policySource:'COUNTRY',countryTariffVersionId:id,cycleNumber:2}});
     await tx.entryFeeAssessment.create({data:{id:secondAssessment,cycleId:secondCycle,revision:1,source:'REGISTRATION',quoteVersion:1,quoteDigest:'b'.repeat(64),classIds:[id],baseMinor:500n,additionalClassMinor:100n,totalMinor:500n,createdByActorId:actor.sub}});
     await tx.entryFeeCycleState.create({data:{cycleId:secondCycle,registrationId:id,currentAssessmentId:secondAssessment,currentRevision:1,status:'ACTIVE'}});
   });
   const reentry=request(op7,{cycleId:secondCycle,assessmentId:secondAssessment,evidenceRef:'SYNTHETIC-CASH-RECORD'});
   await expect(service.collect(actor,id,reentry)).rejects.toMatchObject({status:409,message:'ENTRY_FEE_EVIDENCE_ALREADY_RECORDED'});
   expect(await db.entryFeeReceipt.findUnique({where:{operationId:op7}})).toBeNull();
   const oldGrant=await db.venueSyncAuthorization.create({data:{stageId:id,baselineSha256:'c'.repeat(64),tokenHash:'d'.repeat(64),expiresAt:new Date(Date.now()-1000)}});
   const freshReentry={...reentry,evidenceRef:'synthetic-reentry-payment'};
   await expect(service.collect(actor,id,freshReentry)).rejects.toMatchObject({status:409,response:{code:'FEE_VENUE_RECONCILIATION_REQUIRED'}});
   expect((await service.details(actor,id)).collectionAllowed).toBe(false);
   await db.venueSyncAuthorization.update({where:{id:oldGrant.id},data:{revokedAt:new Date()}});
   await db.auditLog.create({data:{action:'VENUE_UNUSED_GRANT_CLOSED',entity:'VenueSyncAuthorization',entityId:oldGrant.id,metadata:{stageId:id,noLocalDataConfirmed:true}}});
   await service.collect(actor,id,freshReentry);
   expect(await service.collect(actor,id,winnerIndex===0?first:second)).toEqual(original);
   expect(await db.entryFeeReceipt.count()).toBe(6);
   expect(await db.auditLog.count({where:{entity:'EntryFeeReceipt',userId:actor.sub}})).toBe(6);
   expect(await db.inspection.count()).toBe(0);
   expect((await db.competitionSeries.findUniqueOrThrow({where:{code:'KZ'}})).isEnabled).toBe(false);
   expect((await db.competitionSeries.findUniqueOrThrow({where:{code:'INT'}})).isEnabled).toBe(false);
 });
});
