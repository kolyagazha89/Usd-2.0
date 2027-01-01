// Disposable PostgreSQL 18 only. Never run against working data.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {Client} from 'pg';
import {PrismaService} from '../src/prisma/prisma.service';
import {assertExactNativeMigrationHistory} from './fixtures/assert-native-migration-history';
import {readFinalQualificationEvidence} from '../src/competition-contexts/final-qualification-evidence';
import {readStageCancellationReconciliation} from '../src/competition-contexts/stage-cancellation-reconciliation';
const url=new URL(process.env.DATABASE_URL??'');
if(!['postgresql:','postgres:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)||url.pathname!=='/usd_final_qualification_evidence_test'||url.search||url.hash||process.env.USD_FINAL_QUALIFICATION_NATIVE_TEST!=='1')throw Error('Explicit empty disposable loopback PG18 required');
const db=new PrismaService();
const raw=new Client({connectionString:url.toString(),statement_timeout:20000});
const d=(n:number)=>new Date(Date.UTC(2198,0,n,12));
const international={stageId:'qual-int-final',seasonId:'qual-int-season',seriesCode:'INT',year:2198,countryCode:null,hostCountryCode:'RU'} as const;
const national={stageId:'qual-kz-final',seasonId:'qual-kz-season',seriesCode:'KZ',year:2198,countryCode:'KZ',hostCountryCode:'KZ'} as const;
const isStatus=(status:number)=>(e:unknown)=>typeof e==='object'&&e!==null&&'status' in e&&e.status===status;
const ro=<T>(fn:(tx:Parameters<typeof readFinalQualificationEvidence>[0])=>Promise<T>)=>db.$transaction(async tx=>{await tx.$executeRaw`SET TRANSACTION READ ONLY`;return fn(tx)},{isolationLevel:'RepeatableRead'});
async function read(input:unknown=international){
 const result=await ro(tx=>readFinalQualificationEvidence(tx,input));
 for(const field of ['qualificationAuthorized','admissionAuthorized','publishAuthorized','awardAuthorized','exclusionAuthorized','moneyMovementAuthorized'] as const)assert.equal(result[field],false);
 assert.equal(result.status,'HOLD');assert.equal(result.representation.historicalRepresentationProven,0);
 assert.ok(result.blockingReasons.includes('APPROVED_QUALIFICATION_RULES_MISSING'));
 assert.ok(result.blockingReasons.includes('FINAL_OPERATION_AUTHORITY_MISSING'));
 assert.equal(result.representation.snapshotUnit,'ACTIVE_REGISTRATION');
 return result;
}
async function registration(i:number,stageId:string,countryCode?:string,declared=d(1),cancelled=false){
 const id='qualification-private-'+i;
 await db.participant.create({data:{id,firstName:'Synthetic secret',lastName:'Athlete'}});
 await db.user.create({data:{id,email:id+'@example.invalid',passwordHash:'not-real',participantId:id,emailVerifiedAt:d(1)}});
 if(countryCode)await db.athleteCountryRepresentation.create({data:{participantId:id,userId:id,countryCode,revision:randomUUID(),declaredAt:declared}});
 await db.car.create({data:{id,participantId:id,brand:'Fixture',model:'Auto',registrationNumber:'TEST-'+i}});
 await db.carConfiguration.create({data:{id,carId:id,name:'Fixture'}});
 await db.carConfigurationVersion.create({data:{id,configurationId:id,version:1}});
 await db.registration.create({data:{id,participantId:id,carId:id,stageId,participantNumber:cancelled?-i:i,configurationVersionId:id,configurationSnapshot:{},source:'PRE_REGISTRATION',registeredAt:d(2),status:cancelled?'CANCELLED':'ACTIVE'}});
 if(!cancelled){await db.registrationNumber.create({data:{id,registrationId:id,stageId,number:i,isPrimary:true}});await db.registrationClass.create({data:{id,registrationId:id,classId:'qual-regular',numberId:id}});}
 return id;
}
async function main(){
 await db.$connect();await raw.connect();
 const [native]=await db.$queryRaw<{version:string}[]>`SELECT current_setting('server_version_num') AS version`;
 assert.ok(native.version.startsWith('18'));assert.equal(await db.season.count(),0);assert.equal(await db.participant.count(),0);assert.equal(await db.user.count(),0);
 await assertExactNativeMigrationHistory(raw);
 await db.season.createMany({data:[{id:international.seasonId,seriesCode:'INT',name:'Synthetic INT',year:2198,status:'DRAFT',isActive:false},{id:national.seasonId,seriesCode:'KZ',name:'Synthetic KZ',year:2198,status:'DRAFT',isActive:false}]});
 for(const x of [international,national])await db.stage.create({data:{id:x.stageId,seasonId:x.seasonId,stageNumber:1,name:'Synthetic final',date:d(10),hostCountryCode:x.hostCountryCode,status:'DRAFT',metadata:{create:{kind:'FINAL'}}}});
 await db.seasonEligibleCountry.create({data:{seasonId:international.seasonId,countryCode:'KZ'}});
 await db.direction.create({data:{id:'qual-direction',name:'Generic'}});await db.class.create({data:{id:'qual-regular',code:'qual-regular',name:'Regular',directionId:'qual-direction'}});
 for(const x of [international,national])await db.stageClass.create({data:{stageId:x.stageId,classId:'qual-regular'}});
 const empty=await read();assert.equal(empty.cancellation.status,'NO_CANCELLED_EVIDENCE_IN_SNAPSHOT');assert.equal(empty.representation.activeRegistrations,0);
 assert.equal((await read(national)).cancellation.status,'NO_CANCELLED_EVIDENCE_IN_SNAPSHOT');
 await assert.rejects(read({...international,hostCountryCode:'KZ'}),isStatus(409));
 await assert.rejects(read({...international,qualificationAuthorized:true}),isStatus(400));
 await assert.rejects(ro(tx=>readStageCancellationReconciliation(tx,{...national,authorized:true})),isStatus(400));
 await assert.rejects(db.$transaction(tx=>readFinalQualificationEvidence(tx,international),{isolationLevel:'RepeatableRead'}),isStatus(409));
 await assert.rejects(db.$transaction(async tx=>{await tx.$executeRaw`SET TRANSACTION READ ONLY`;return readStageCancellationReconciliation(tx,national);},{isolationLevel:'ReadCommitted'}),isStatus(409));
 console.log('PASS qualification and empty cancellation scope, read-only snapshot, no caller authorization');
 const kz=await registration(1,international.stageId,'KZ');
 await registration(2,international.stageId,'KZ',d(3));
 await registration(3,international.stageId,'RU');
 await registration(4,international.stageId);
 const disabled=await read();
 assert.deepEqual(disabled.representation.timing,{currentAtOrBeforeRegistration:2,currentAfterRegistration:1,noBoundCurrentDeclaration:1,malformedCurrentDeclaration:0});
 assert.deepEqual(disabled.representation.country,{configuredRegistryReady:0,configuredRegistryNotReady:2,outsideConfiguredCountries:1,unknown:1});
 assert.equal(disabled.representation.historicalRepresentationMissing,4);
 assert.equal(disabled.representation.historicalRepresentationProven,0);
 await db.country.update({where:{code:'KZ'},data:{isEnabled:true}});await db.competitionSeries.update({where:{code:'KZ'},data:{isEnabled:true}});
 const enabled=await read();assert.equal(enabled.representation.country.configuredRegistryReady,2);assert.notEqual(enabled.contextDigest,disabled.contextDigest);
 assert.equal(enabled.contextDigest,(await read()).contextDigest);
 // A currently stored, non-v4 declaration revision cannot be mistaken for
 // a valid current declaration. Even a valid revision remains non-historical.
 await db.athleteCountryRepresentation.update({where:{participantId:kz},data:{revision:'00000000-0000-1000-8000-000000000001'}});
 const malformed=await read();assert.equal(malformed.representation.timing.malformedCurrentDeclaration,1);assert.equal(malformed.representation.country.unknown,2);assert.notEqual(malformed.contextDigest,enabled.contextDigest);
 await db.athleteCountryRepresentation.update({where:{participantId:kz},data:{revision:randomUUID(),userId:'qualification-private-3'}});
 assert.equal((await read()).representation.timing.noBoundCurrentDeclaration,2);
 await db.athleteCountryRepresentation.update({where:{participantId:kz},data:{revision:randomUUID(),userId:kz}});
 await db.athleteCountryRepresentation.update({where:{participantId:kz},data:{revision:randomUUID(),countryCode:'RU',declaredAt:d(4)}});
 const changed=await read();assert.notEqual(changed.contextDigest,enabled.contextDigest);assert.equal(changed.representation.timing.currentAfterRegistration,2);assert.equal(changed.representation.country.outsideConfiguredCountries,2);
 await db.user.update({where:{id:kz},data:{isActive:false}});assert.equal((await read()).representation.timing.noBoundCurrentDeclaration,2);
 assert.ok(!JSON.stringify(changed).includes('qualification-private-'));assert.ok(!JSON.stringify(changed).includes('Synthetic secret'));
 console.log('PASS orthogonal current declaration timing and configured registry, host not affiliation, mutable current country never historical proof, no raw identities');
 const cancelledInt=await registration(5,international.stageId,'KZ',d(1),true);
 const cancelledNational=await registration(6,national.stageId,'KZ',d(1),true);
 const ic=await read();assert.equal(ic.cancellation.status,'HOLD_UNSUPPORTED_SCOPE');assert.equal(ic.cancellation.localCancelledCount,1);assert.equal(ic.representation.activeRegistrations,4);
 const nc=await read(national);assert.equal(nc.cancellation.status,'HOLD_UNPROVEN_CANCELLATIONS');assert.equal(nc.cancellation.localCancelledCount,1);assert.equal(nc.cancellation.verifiedCancelledCount,0);
 await db.registration.update({where:{id:cancelledNational},data:{participantNumber:-60}});assert.notEqual((await read(national)).contextDigest,nc.contextDigest);
 await db.registration.update({where:{id:cancelledInt},data:{participantNumber:-50}});assert.notEqual((await read()).contextDigest,ic.contextDigest);
 assert.equal(await db.result.count(),0);assert.equal(await db.record.count(),0);assert.equal(await db.seasonClassification.count(),0);assert.equal(await db.countryNationalFeeMutation.count(),0);
 assert.ok(!JSON.stringify(nc).includes('qualification-private-'));
 console.log('PASS international cancellation explicitly unsupported, legacy national cancellation held, private archival identity bound, no sport or accounting mutation');
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(async()=>{await Promise.all([db.$disconnect(),raw.end()])});
