import {jest,describe,it,expect} from '@jest/globals';
import {PrismaService} from '../src/prisma/prisma.service';
import {InspectionsService} from '../src/inspections/inspections.service';
import {RegistrationsService} from '../src/registrations/registrations.service';

jest.setTimeout(30000);
const suite=process.env.USD_SPORT_SCOPE_TEST==='1'?describe:describe.skip;
suite('entry fee registration on disposable PostgreSQL 18',()=>{
 it('quotes without writes, freezes exact accepted tariff, rejects stale, preserves cycles on cancellation and re-entry',async()=>{
  const url=new URL(process.env.DATABASE_URL??'');
  if(!['postgresql:','postgres:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)||url.pathname!=='/usd_country_scope_test'||url.search||url.hash)throw Error('Use an empty disposable loopback database');
  const db=new PrismaService();
  const oldFee=process.env.USD_ENTRY_FEES_ENABLED,oldLan=process.env.USD_VENUE_LAN_MODE;
  const rollback=new Error('Synthetic registration fee rollback');
  try{
   await db.$connect();
   const [v]=await db.$queryRaw<{version:string}[]>`SELECT current_setting('server_version_num') AS version`;
   if(!v.version.startsWith('18')||await db.season.count()||await db.stage.count()||await db.participant.count()||await db.entryFeeParticipationCycle.count())throw Error('Empty PostgreSQL 18 fixture required');
   process.env.USD_ENTRY_FEES_ENABLED='1';delete process.env.USD_VENUE_LAN_MODE;
   try{
    await db.$transaction(async tx=>{
     // Services run their normal transaction callbacks inside this disposable
     // outer transaction. The explicit constraint gate proves complete sums
     // and pointers, then all fixture data is rolled back, not deleted.
     const fixtureDb=new Proxy(tx as object,{get(target,key){
      if(key==='$transaction')return (fn:(inner:typeof tx)=>unknown)=>fn(tx);
      return Reflect.get(target,key,target);
     }}) as unknown as PrismaService;
     const svc=new RegistrationsService(fixtureDb);
     const id='fee-reg-native',stageId=id+'-stage',seasonId=id+'-season',classId=id+'-class',directionId=id+'-direction';
     const userId=id+'-user',person=id+'-person',car=id+'-car',config=id+'-config',version=id+'-version';
     const gatePerson=id+'-gate-person',gateCar=id+'-gate-car',admin=id+'-admin';
     const now=new Date(),protocol='legal-document-officialProtocolConsent-fee-fixture';
     const legal={legalApproved:true,legalVersion:'1',ipName:'Synthetic fixture',privacyText:'policy',consentText:'consent',termsText:'terms',
      documents:{officialProtocolConsent:{targetId:protocol,url:'https://example.invalid/protocol.docx'}}};
     const settings={legal,contacts:{email:'fixture@example.invalid'},registration:{rulesDocument:{published:{id:'fee-rules',blocks:[{type:'paragraph',text:'Synthetic rules'}]}}}};
     await tx.siteSettings.upsert({where:{id:'default'},update:settings,create:{id:'default',...settings,branding:{},homepage:{},stream:{},liveResults:{},navigation:{},social:{},seo:{},footer:{}}});
     await tx.country.update({where:{code:'RU'},data:{currencyExponent:2,isEnabled:true}});
     await tx.season.create({data:{id:seasonId,year:2196,name:'Synthetic fee season',status:'ACTIVE',seriesCode:'RU'}});
     await tx.stage.create({data:{id:stageId,seasonId,stageNumber:1,name:'Synthetic fee stage',date:new Date('2196-01-01'),status:'PUBLISHED',registrationOpen:true,hostCountryCode:'RU'}});
     await tx.direction.create({data:{id:directionId,name:'Synthetic direction'}});
     await tx.class.create({data:{id:classId,code:id,name:'Synthetic class',directionId}});
     await tx.stageClass.create({data:{stageId,classId}});
     await tx.participant.createMany({data:[{id:person,firstName:'Synthetic',lastName:'Owner'},{id:gatePerson,firstName:'Synthetic',lastName:'Gate'}]});
     await tx.car.createMany({data:[{id:car,participantId:person,brand:'Synthetic',model:'Owner',registrationNumber:'QA-FEE-1'},
      {id:gateCar,participantId:gatePerson,brand:'Synthetic',model:'Gate',registrationNumber:'QA-FEE-2'}]});
     await tx.carConfiguration.create({data:{id:config,carId:car,name:'Synthetic'}});
     await tx.carConfigurationVersion.create({data:{id:version,configurationId:config,version:1}});
     await tx.user.create({data:{id:userId,email:'fee-reg-native@example.invalid',passwordHash:'synthetic-fixture-only',role:'PARTICIPANT',participantId:person,
      emailVerifiedAt:now,privacyConsentAt:now,privacyConsentVersion:'privacy-v1',termsAcceptedAt:now,termsVersion:'terms-v1',protocolConsentAt:now,protocolConsentVersion:'protocol-v1@'+protocol}});
     await tx.user.create({data:{id:admin,email:'fee-reg-admin@example.invalid',passwordHash:'synthetic-fixture-only',role:'ADMIN',emailVerifiedAt:now}});
     const tariff=(revision:number,baseMinor:bigint)=>tx.countryEntryFeeTariffVersion.create({data:{id:id+'-policy-'+revision,countryCode:'RU',currencyCode:'RUB',currencyExponent:2,revision,enabled:true,baseMinor,additionalClassMinor:100000n}});
     const t1=await tariff(1,200000n);
     await tx.countryEntryFeeTariffCurrent.create({data:{countryCode:'RU',currencyCode:'RUB',currencyExponent:2,versionId:t1.id}});
     const actor={user:{sub:userId,role:'PARTICIPANT',participantId:person}} as any;
     const gateActor={user:{sub:admin,role:'ADMIN'}} as any;
     const body={stageId,participantId:person,carId:car,classIds:[classId],configurationVersionId:version,rulesAccepted:true};
     const first=await svc.quoteFee(actor,body);
     if(first.status!=='QUOTED')throw Error('Expected quote');
     expect(first.quote.totalMinor).toBe('200000');
     expect(await tx.registration.count()).toBe(0);
     expect(await tx.entryFeeAssessment.count()).toBe(0);
     const t2=await tariff(2,300000n);
     await tx.countryEntryFeeTariffCurrent.update({where:{countryCode:'RU'},data:{versionId:t2.id}});
     await expect(svc.create(actor,{...body,feeQuoteDigest:first.quote.digest})).rejects.toMatchObject({response:{code:'FEE_QUOTE_CHANGED'}});
     expect(await tx.registration.count()).toBe(0);
     const second=await svc.quoteFee(actor,body);
     if(second.status!=='QUOTED')throw Error('Expected quote');
     const saved=await svc.create(actor,{...body,feeQuoteDigest:second.quote.digest});
     expect(saved).toMatchObject({entryFee:{status:'UNPAID',cycleStatus:'ACTIVE',assessedMinor:'300000',dueMinor:'300000',quoteDigest:second.quote.digest,revision:1}});
     expect('entryFeeParticipationCycles' in saved).toBe(false);
     expect(await tx.entryFeeReceipt.count()).toBe(0);
     await tx.$executeRaw`SET CONSTRAINTS ALL IMMEDIATE`;
     await tx.$executeRaw`SET CONSTRAINTS ALL DEFERRED`;
     const canceled=await svc.cancel(saved.id,actor);
     expect(canceled).toMatchObject({status:'CANCELLED',entryFee:{cycleStatus:'CANCELLED',assessedMinor:'300000'}});
     const again=await svc.quoteFee(actor,body);
     if(again.status!=='QUOTED')throw Error('Expected quote');
     const reopened=await svc.create(actor,{...body,feeQuoteDigest:again.quote.digest});
     expect(reopened.id).toBe(saved.id);
     expect(await tx.entryFeeParticipationCycle.findMany({where:{registrationId:saved.id},select:{cycleNumber:true},orderBy:{cycleNumber:'asc'}})).toEqual([{cycleNumber:1},{cycleNumber:2}]);
     await tx.$executeRaw`SET CONSTRAINTS ALL IMMEDIATE`;
     await tx.$executeRaw`SET CONSTRAINTS ALL DEFERRED`;
     const extraClass=id+'-extra',extraDirection=id+'-extra-direction';
     await tx.direction.create({data:{id:extraDirection,name:'Synthetic extra direction'}});
     await tx.class.create({data:{id:extraClass,code:extraClass,name:'Synthetic extra class',directionId:extraDirection}});
     await tx.stageClass.create({data:{stageId,classId:extraClass}});
     const t3=await tariff(3,700000n);
     await tx.countryEntryFeeTariffCurrent.update({where:{countryCode:'RU'},data:{versionId:t3.id}});
     const inspections=new InspectionsService(fixtureDb);
     const editor={userId:admin,role:'ADMIN' as const};
     await tx.season.update({where:{id:seasonId},data:{status:'ARCHIVED'}});
     await expect(inspections.updateRegistrationClasses(reopened.id,[classId,extraClass],editor)).rejects.toMatchObject({response:{code:'FEE_STAGE_CLOSED'}});
     expect(await tx.entryFeeAssessment.count()).toBe(2);
     await tx.season.update({where:{id:seasonId},data:{status:'ACTIVE'}});
     const edited=await inspections.updateRegistrationClasses(reopened.id,[classId,extraClass],editor);
     expect(edited).toMatchObject({entryFee:{status:'UNPAID',assessedMinor:'400000',dueMinor:'400000',revision:2}});
     const reordered=await inspections.updateRegistrationClasses(reopened.id,[extraClass,classId],editor);
     expect(reordered.entryFee).toEqual(edited.entryFee);
     const paid=edited.entryFee as {cycleId:string;assessmentId:string};
     await tx.entryFeeReceipt.create({data:{id:id+'-cash',operationId:id+'-op',requestDigest:'a'.repeat(64),cycleId:paid.cycleId,assessmentId:paid.assessmentId,assessmentRevision:2,kind:'COLLECTION',amountMinor:400000n,actorId:admin,tender:'CASH',occurredAt:now}});
     const removed=await inspections.updateRegistrationClasses(reopened.id,[classId],editor);
     expect(removed).toMatchObject({entryFee:{status:'CREDIT',assessedMinor:'300000',collectedMinor:'400000',creditMinor:'100000',dueMinor:'0',revision:3}});
     expect(await tx.entryFeeAssessment.count({where:{cycleId:(removed.entryFee as {cycleId:string}).cycleId}})).toBe(3);
     await tx.$executeRaw`SET CONSTRAINTS ALL IMMEDIATE`;
     await tx.$executeRaw`SET CONSTRAINTS ALL DEFERRED`;
     expect(await tx.entryFeeReceipt.count()).toBe(1);
     const paidCancelled=await svc.cancel(reopened.id,actor);
     expect(paidCancelled).toMatchObject({entryFee:{cycleStatus:'CANCELLED',status:'CREDIT',creditMinor:'100000'}});
     await expect(svc.quoteFee(actor,body)).rejects.toMatchObject({response:{code:'FEE_PREVIOUS_CYCLE_UNRESOLVED'}});
     // Gate quote occurs before missing-equipment draft creation, without
     // fabricating a registration or an inspection/receipt.
     const gate={stageId,participantId:gatePerson,carId:gateCar,classIds:[classId],source:'ON_SITE' as const};
     const walkin=await svc.quoteFee(gateActor,gate);
     if(walkin.status!=='QUOTED')throw Error('Expected walk-in quote');
     expect(await tx.carConfiguration.count({where:{carId:gateCar}})).toBe(0);
     const gateSaved=await svc.create(gateActor,{...gate,feeQuoteDigest:walkin.quote.digest,rulesAccepted:true,privacyConsent:true,termsAccepted:true,protocolConsent:true});
     expect(gateSaved).toMatchObject({entryFee:{status:'UNPAID',quoteDigest:walkin.quote.digest}});
     expect(await tx.entryFeeReceipt.count()).toBe(1);
     await tx.$executeRaw`SET CONSTRAINTS ALL IMMEDIATE`;
     throw rollback;
    },{timeout:25000});
    throw Error('Expected rollback');
   }catch(error){if(error!==rollback)throw error}
   expect(await db.registration.count()).toBe(0);
   expect(await db.entryFeeParticipationCycle.count()).toBe(0);
  }finally{
   if(oldFee===undefined)delete process.env.USD_ENTRY_FEES_ENABLED;else process.env.USD_ENTRY_FEES_ENABLED=oldFee;
   if(oldLan===undefined)delete process.env.USD_VENUE_LAN_MODE;else process.env.USD_VENUE_LAN_MODE=oldLan;
   await db.$disconnect();
  }
 });
});
