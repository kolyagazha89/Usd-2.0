import {jest} from '@jest/globals';
import pg from 'pg';
import {PrismaService} from '../src/prisma/prisma.service';
import {assertEntryFeeVenueReady,assertVenueV1ExportAllowed} from '../src/entry-fees/venue-fee-readiness';
import {postgresFullVenueAdapter} from '../scripts/venue-sync/venue-full-adapter.mjs';
import {postgresAuthorizedVenueAdapter} from '../scripts/venue-sync/venue-central-authority.mjs';
// Legacy manual adapters are JavaScript entry points; use their actual code.
// @ts-expect-error Explicit legacy manual JavaScript adapter.
import {postgresFullVenueAdapter as manualFullAdapter} from '../scripts/venue-full-adapter.mjs';
// @ts-expect-error Explicit legacy manual JavaScript adapter.
import {postgresVenueAdapter as manualPartialAdapter} from '../scripts/apply-venue-return.mjs';

jest.setTimeout(60_000);
const suite=process.env.USD_VENUE_FEE_GUARD_TEST==='1'?describe:describe.skip;
suite('actual PG18 v1/entry-fee compatibility on dedicated central clone',()=>{
 const legacy='11111111-1230-4111-8111-111111111111',priced='22222222-1230-4222-8222-222222222222';
 const season='33333333-1230-4333-8333-333333333333',fixture='44444444-1230-4444-8444-444444444444';
 const env={USD_ENTRY_FEES_ENABLED:'1'};
 const oldGate=process.env.USD_ENTRY_FEES_ENABLED;
 let db:PrismaService,client:pg.Client;
 beforeAll(async()=>{
  const url=new URL(process.env.DATABASE_URL??'');
  if(!['postgresql:','postgres:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)||
     url.pathname!=='/usd_venue_fee_guard_test'||url.search||url.hash)throw Error('Use only dedicated disposable loopback clone usd_venue_fee_guard_test');
  db=new PrismaService();await db.$connect();
  client=new pg.Client({connectionString:url.href,application_name:'usd_venue_fee_guard_fixture'});await client.connect();
  const [v]=await db.$queryRaw<{version:string}[]>`SELECT current_setting('server_version_num') AS version`;
  if(!v.version.startsWith('18')||await db.user.count()||await db.auditLog.count()||await db.season.count()||await db.stage.count()||
    await db.participant.count()||await db.registration.count()||await db.venueSyncAuthorization.count()||await db.entryFeeParticipationCycle.count()||
    await db.countryEntryFeeTariffVersion.count())throw Error('Empty migrated disposable PG18 clone required');
  process.env.USD_ENTRY_FEES_ENABLED='1';
  await db.$transaction(async tx=>{
   await tx.country.update({where:{code:'RU'},data:{currencyExponent:2}});
   await tx.season.create({data:{id:season,name:'Synthetic venue fee tests',year:2195,status:'ACTIVE',seriesCode:'RU'}});
   for(const [stageId,stageNumber] of [[legacy,1],[priced,2]] as const)await tx.stage.create({data:{id:stageId,seasonId:season,stageNumber,name:'Synthetic',date:new Date('2195-01-01'),status:'PUBLISHED',hostCountryCode:'RU'}});
   await tx.participant.create({data:{id:fixture,firstName:'Synthetic',lastName:'Venue fee'}});
   await tx.car.create({data:{id:fixture,participantId:fixture,brand:'Synthetic',model:'Fee guard',registrationNumber:'SYNTH-VENUE'}});
   await tx.carConfiguration.create({data:{id:fixture,carId:fixture,name:'Synthetic'}});
   await tx.carConfigurationVersion.create({data:{id:fixture,configurationId:fixture,version:1}});
   await tx.direction.create({data:{id:fixture,name:'Synthetic SPL'}});
   await tx.class.create({data:{id:fixture,directionId:fixture,code:'SYNTH_VENUE_FEE',name:'Synthetic'}});
   await tx.stageClass.create({data:{id:fixture,stageId:priced,classId:fixture}});
   await tx.registration.create({data:{id:fixture,stageId:priced,participantId:fixture,carId:fixture,configurationVersionId:fixture,configurationSnapshot:{},participantNumber:1,source:'PRE_REGISTRATION'}});
   await tx.countryEntryFeeTariffVersion.create({data:{id:fixture,countryCode:'RU',revision:1,currencyCode:'RUB',currencyExponent:2,enabled:true,baseMinor:100n,additionalClassMinor:100n}});
   await tx.countryEntryFeeTariffCurrent.create({data:{countryCode:'RU',versionId:fixture,currencyCode:'RUB',currencyExponent:2}});
  });
 });
 afterAll(async()=>{
  if(oldGate===undefined)delete process.env.USD_ENTRY_FEES_ENABLED;else process.env.USD_ENTRY_FEES_ENABLED=oldGate;
  if(client)await client.end().catch(()=>undefined);if(db)await db.$disconnect();
  // CI drops the dedicated synthetic clone, including immutable cycle rows.
 });
 it('unresolved/expired/revoked grant and review block fee acceptance; accepted hash or explicit unused audit closes exactly target stage',async()=>{
  await assertEntryFeeVenueReady(db,legacy,env);
  const grant=await db.venueSyncAuthorization.create({data:{stageId:legacy,baselineSha256:'a'.repeat(64),tokenHash:'b'.repeat(64),expiresAt:new Date(Date.now()+60_000)}});
  await expect(assertEntryFeeVenueReady(db,legacy,env)).rejects.toMatchObject({response:{code:'FEE_VENUE_RECONCILIATION_REQUIRED'}});
  await assertEntryFeeVenueReady(db,priced,env); // unrelated stage never blocks
  await db.venueSyncAuthorization.update({where:{id:grant.id},data:{expiresAt:new Date(Date.now()-1000)}});
  await expect(assertEntryFeeVenueReady(db,legacy,env)).rejects.toMatchObject({status:409});
  await db.venueSyncAuthorization.update({where:{id:grant.id},data:{revokedAt:new Date()}});
  await expect(assertEntryFeeVenueReady(db,legacy,env)).rejects.toMatchObject({status:409});
  await db.auditLog.create({data:{action:'VENUE_UNUSED_GRANT_CLOSED',entity:'VenueSyncAuthorization',entityId:grant.id,
    metadata:{stageId:legacy,noLocalDataConfirmed:true}}});
  await assertEntryFeeVenueReady(db,legacy,env);

  const accepted=await db.venueSyncAuthorization.create({data:{stageId:legacy,baselineSha256:'c'.repeat(64),tokenHash:'d'.repeat(64),venueFingerprint:'e'.repeat(64),venuePublicKeyPem:'synthetic-fixture-key',expiresAt:new Date(Date.now()+120_000),
    acceptedAt:new Date(),lastJournalHash:'f'.repeat(64)}});
  await assertEntryFeeVenueReady(db,legacy,env);
  const review=await db.venueReturnReview.create({data:{authorizationId:accepted.id,stageId:legacy,journalEndHash:'f'.repeat(64),journalContentHash:'1'.repeat(64),conflicts:[],status:'PENDING'}});
  await expect(assertEntryFeeVenueReady(db,legacy,env)).rejects.toMatchObject({status:409});
  await db.venueReturnReview.update({where:{id:review.id},data:{status:'APPLIED',appliedAt:new Date()}});
  await assertEntryFeeVenueReady(db,legacy,env);
  await expect(assertVenueV1ExportAllowed(db,legacy,env)).rejects.toMatchObject({response:{code:'VENUE_V1_FEES_ENABLED'}});
  // Existing signed authority on an unaffected stage remains available with
  // gate on; no new v1 package is issued by this read-only transaction.
  const adapter=postgresAuthorizedVenueAdapter(client,{...accepted,venueFingerprint:accepted.venueFingerprint!}) as any;
  await adapter.transaction(async(tx:any)=>{expect((await tx.stage(legacy)).id).toBe(legacy);},{readOnly:true});
 });
 it('native exclusive identity barrier blocks v1 before stage lock and releases both in reverse order',async()=>{
  let beginWriter!:()=>void,releaseWriter!:()=>void,observedWait!:()=>void;
  const writerLocked=new Promise<void>(resolve=>{beginWriter=resolve;});
  const barrier=new Promise<void>(resolve=>{releaseWriter=resolve;});
  const waited=new Promise<void>(resolve=>{observedWait=resolve;});
  const writer=db.$transaction(async tx=>{
   await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('usd-entry-fee-identity-v1'),1)`;
   beginWriter();await barrier;
  },{timeout:20_000});
  const commands:string[]=[];let replay:Promise<unknown>|undefined;
  try{
   await writerLocked;
   const observed={query:async(sql:string,params?:unknown[])=>{
     commands.push(sql);
     const result=await client.query(sql,params);
     if(sql.includes('pg_try_advisory_lock_shared')&&result.rows[0]?.locked===false)observedWait();
     return result;
   },end:()=>client.end()};
   replay=postgresFullVenueAdapter(observed,legacy).transaction(async tx=>(await tx.stage(legacy))?.id,{readOnly:true});
   await waited;
   expect(commands.some(sql=>sql.includes('pg_try_advisory_lock(hashtext')||sql.startsWith('BEGIN'))).toBe(false);
   releaseWriter();await writer;expect(await replay).toBe(legacy);
   expect(commands.findIndex(sql=>sql.includes('pg_advisory_unlock(hashtext'))).toBeLessThan(commands.findIndex(sql=>sql.includes('pg_advisory_unlock_shared')));
  }finally{releaseWriter();await Promise.allSettled([writer,...(replay?[replay]:[])]);}
  const [{locked}]=await db.$queryRaw<{locked:boolean}[]>`SELECT pg_try_advisory_xact_lock(hashtext('usd-entry-fee-identity-v1'),1) AS locked`;
  expect(locked).toBe(true);
 });

 it('session stage lock waits before SERIALIZABLE snapshot and observes a committed fee cycle, even with gate off',async()=>{
  let beginWriter!:()=>void,releaseWriter!:()=>void,observedWait!:()=>void;
  const writerLocked=new Promise<void>(resolve=>{beginWriter=resolve;});
  const barrier=new Promise<void>(resolve=>{releaseWriter=resolve;});
  const waited=new Promise<void>(resolve=>{observedWait=resolve;});
  const writer=db.$transaction(async tx=>{
   await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${priced}))`;
   await tx.$queryRaw`SELECT id FROM "Stage" WHERE id=${priced} FOR UPDATE`;
   await assertEntryFeeVenueReady(tx,priced,env);
   beginWriter();await barrier;
   await tx.entryFeeParticipationCycle.create({data:{id:fixture,registrationId:fixture,cycleNumber:1,stageId:priced,seasonId:season,carId:fixture,
     seriesCode:'RU',countryCode:'RU',currencyCode:'RUB',currencyExponent:2,source:'PRE_REGISTRATION',policySource:'COUNTRY',countryTariffVersionId:fixture}});
   await tx.entryFeeAssessment.create({data:{id:fixture,cycleId:fixture,revision:1,source:'REGISTRATION',quoteVersion:1,quoteDigest:'a'.repeat(64),
     classIds:[fixture],baseMinor:100n,additionalClassMinor:100n,totalMinor:100n,createdByActorId:'synthetic'}});
   await tx.entryFeeCycleState.create({data:{cycleId:fixture,registrationId:fixture,currentAssessmentId:fixture,currentRevision:1,status:'ACTIVE'}});
  },{timeout:20_000});
  let replay:Promise<unknown>|undefined;
  const commands:string[]=[];
  try{
   await writerLocked;
   const observed={query:async(sql:string,params?:unknown[])=>{
     commands.push(sql);
     const result=await client.query(sql,params);
     if(sql.includes('pg_try_advisory_lock')&&result.rows[0]?.locked===false)observedWait();
     return result;
   },end:()=>client.end()};
   const adapter=postgresFullVenueAdapter(observed,priced) as any;
   replay=adapter.transaction(async(tx:any)=>tx.stage(priced),{readOnly:false}).then(
     ()=>({unexpectedSuccess:true}), (error:unknown)=>error);
   await waited;
   expect(commands.some(sql=>sql.startsWith('BEGIN'))).toBe(false); // wait outside snapshot
   releaseWriter();await writer;
   expect(await replay).toMatchObject({code:'VENUE_V1_FEE_STAGE'});
   expect(commands.some(sql=>sql==='BEGIN ISOLATION LEVEL SERIALIZABLE')).toBe(true);
   expect(commands.filter(sql=>sql.includes('pg_advisory_unlock'))).toHaveLength(2);
   expect(commands.findIndex(sql=>sql.includes('pg_try_advisory_lock_shared'))).toBeLessThan(commands.findIndex(sql=>sql.includes('pg_try_advisory_lock(hashtext')));
   expect(commands.findIndex(sql=>sql.includes('pg_advisory_unlock(hashtext'))).toBeLessThan(commands.findIndex(sql=>sql.includes('pg_advisory_unlock_shared')));
  }finally{releaseWriter();await Promise.allSettled([writer,...(replay?[replay]:[])]);}
  expect(await db.entryFeeParticipationCycle.count()).toBe(1);
  delete process.env.USD_ENTRY_FEES_ENABLED;
  await expect(assertVenueV1ExportAllowed(db,priced,{})).rejects.toMatchObject({response:{code:'VENUE_V1_FEE_STAGE'}});
  for(const adapter of [manualFullAdapter(client,priced),manualPartialAdapter(client,priced)])
   await expect(adapter.transaction(async(tx:any)=>tx.stage(priced),{readOnly:false})).rejects.toMatchObject({code:'VENUE_V1_FEE_STAGE'});
  const [{locked}]=await db.$queryRaw<{locked:boolean}[]>`SELECT pg_try_advisory_xact_lock(hashtext(${priced})) AS locked`;
  expect(locked).toBe(true); // error paths did not leave session locks behind
  const [{identityUnlocked}]=await db.$queryRaw<{identityUnlocked:boolean}[]>`SELECT pg_try_advisory_xact_lock(hashtext('usd-entry-fee-identity-v1'),1) AS "identityUnlocked"`;
  expect(identityUnlocked).toBe(true);
  await assertVenueV1ExportAllowed(db,legacy,{});
  expect(await db.entryFeeReceipt.count()).toBe(0);
 });

 it('cross-stage old/new owner protection under exclusive mode; ordinary legacy no-fee transfer remains allowed only with fees off',async()=>{
   const ownerA='55555555-1230-4555-8555-555555555555',ownerB='66666666-1230-4666-8666-666666666666';
   const freeCar='77777777-1230-4777-8777-777777777777',linkedCar='88888888-1230-4888-8888-888888888888';
   await db.participant.createMany({data:[{id:ownerA,firstName:'Synthetic',lastName:'Owner A'},{id:ownerB,firstName:'Synthetic',lastName:'Owner B'}]});
   await db.car.createMany({data:[{id:freeCar,participantId:ownerA,brand:'Synthetic',model:'No fee',registrationNumber:'SYNTH-FREE'},
     {id:linkedCar,participantId:fixture,brand:'Synthetic',model:'Fee owner',registrationNumber:'SYNTH-LINKED'}]});
   const transfer=(id:string,target:string,mode:'shared'|'exclusive',environment:Record<string,string>)=>{
     const adapter=manualFullAdapter(client,legacy,environment,mode);
     return adapter.transaction(async(tx:any)=>{
       expect((await tx.stage(legacy)).id).toBe(legacy);
       const before=await tx.getRow('Car',id);
       await tx.write('Car',{kind:'UPDATE'},{...before,participantId:target},before);
     });
   };
   await expect(transfer(freeCar,ownerB,'shared',{})).rejects.toMatchObject({code:'VENUE_V1_IDENTITY_RECONCILIATION_REQUIRED'});
   await expect(transfer(freeCar,ownerB,'exclusive',{USD_ENTRY_FEES_ENABLED:'1'})).rejects.toMatchObject({code:'VENUE_V1_IDENTITY_RECONCILIATION_REQUIRED'});
   await expect(transfer(fixture,ownerB,'exclusive',{})).rejects.toMatchObject({code:'VENUE_V1_IDENTITY_RECONCILIATION_REQUIRED'});
   await expect(transfer(linkedCar,ownerB,'exclusive',{})).rejects.toMatchObject({code:'VENUE_V1_IDENTITY_RECONCILIATION_REQUIRED'});
   await expect(transfer(freeCar,fixture,'exclusive',{})).rejects.toMatchObject({code:'VENUE_V1_IDENTITY_RECONCILIATION_REQUIRED'});
   expect((await db.car.findUniqueOrThrow({where:{id:fixture}})).participantId).toBe(fixture);
   expect((await db.car.findUniqueOrThrow({where:{id:freeCar}})).participantId).toBe(ownerA);

   // A concurrent fee writer's shared global identity lock must block an
   // exclusive owner-changing return BEFORE either Stage or snapshot lock.
   let start!:()=>void,release!:()=>void,wait!:()=>void;
   const locked=new Promise<void>(resolve=>{start=resolve;});
   const barrier=new Promise<void>(resolve=>{release=resolve;});
   const waiting=new Promise<void>(resolve=>{wait=resolve;});
   const writer=db.$transaction(async tx=>{
     await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtext('usd-entry-fee-identity-v1'),1)`;
     start();await barrier;
   },{timeout:20_000});
   const commands:string[]=[];let replay:Promise<unknown>|undefined;
   try{
     await locked;
     const observed={query:async(sql:string,params?:unknown[])=>{
       commands.push(sql);
       const result=await client.query(sql,params);
       if(sql.includes("pg_try_advisory_lock(hashtext('usd-entry-fee-identity-v1'),1)")&&result.rows[0]?.locked===false)wait();
       return result;
     },end:()=>client.end()};
     replay=manualFullAdapter(observed,legacy,{},'exclusive').transaction(async(tx:any)=>{
       expect((await tx.stage(legacy)).id).toBe(legacy);
       const before=await tx.getRow('Car',freeCar);
       await tx.write('Car',{kind:'UPDATE'},{...before,participantId:ownerB},before);
     });
     await waiting;expect(commands.some(sql=>sql.startsWith('BEGIN')||sql.includes('pg_try_advisory_lock(hashtext($1))'))).toBe(false);
     release();await writer;await replay;
     expect(commands.findIndex(sql=>sql.includes('pg_advisory_unlock(hashtext($1))'))).toBeLessThan(commands.findIndex(sql=>sql.includes("pg_advisory_unlock(hashtext('usd-entry-fee-identity-v1'),1)")));
   }finally{release();await Promise.allSettled([writer,...(replay?[replay]:[])]);}
   expect((await db.car.findUniqueOrThrow({where:{id:freeCar}})).participantId).toBe(ownerB);
   expect(await db.entryFeeParticipationCycle.count()).toBe(1);
 });
});
