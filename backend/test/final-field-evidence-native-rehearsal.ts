// Disposable PostgreSQL 18 only. Never run against working data.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {Client} from 'pg';
import {PrismaService} from '../src/prisma/prisma.service';
import {assertExactNativeMigrationHistory} from './fixtures/assert-native-migration-history';
import {readFinalFieldEvidence} from '../src/competition-contexts/final-field-evidence';
const url=new URL(process.env.DATABASE_URL??'');
if(!['postgresql:','postgres:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)||url.pathname!=='/usd_final_field_evidence_test'||url.search||url.hash||process.env.USD_FINAL_FIELD_NATIVE_TEST!=='1')throw Error('Explicit empty disposable loopback PG18 required');
const db=new PrismaService();
const raw=new Client({connectionString:url.toString(),statement_timeout:20000});
const d=(n:number)=>new Date(Date.UTC(2196,0,n,12));
const request={stageId:'field-int-final',seasonId:'field-int-season',seriesCode:'INT',year:2196,countryCode:null,hostCountryCode:'RU'} as const;
const national={stageId:'field-kz-final',seasonId:'field-kz-season',seriesCode:'KZ',year:2196,countryCode:'KZ',hostCountryCode:'KZ'} as const;
const isStatus=(status:number)=>(e:unknown)=>typeof e==='object'&&e!==null&&'status' in e&&e.status===status;
async function read(input:unknown=request){
 const result=await db.$transaction(async tx=>{await tx.$executeRaw`SET TRANSACTION READ ONLY`;return readFinalFieldEvidence(tx,input)},{isolationLevel:'RepeatableRead'});
 assert.equal(result.qualificationAuthorized,false);assert.equal(result.admissionAuthorized,false);assert.equal(result.publishAuthorized,false);assert.equal(result.awardAuthorized,false);
 assert.equal(result.roster.historicalRepresentationProven,false);
 assert.ok(result.blockingReasons.includes('APPROVED_QUALIFICATION_RULES_MISSING'));
 assert.ok(result.blockingReasons.includes('FINAL_OPERATION_AUTHORITY_MISSING'));
 return result;
}
async function fixtureRegistration(i:number,stageId:string,countryCode?:string){
 const id='field-athlete-'+i;
 await db.participant.create({data:{id,firstName:'Synthetic',lastName:'Athlete'}});
 await db.user.create({data:{id,email:id+'@example.invalid',passwordHash:'not-real',participantId:id,emailVerifiedAt:d(1)}});
 if(countryCode)await db.athleteCountryRepresentation.create({data:{participantId:id,userId:id,countryCode,revision:randomUUID(),declaredAt:d(1)}});
 await db.car.create({data:{id,participantId:id,brand:'Fixture',model:'Auto',registrationNumber:'TEST-'+i}});
 await db.carConfiguration.create({data:{id,carId:id,name:'Fixture'}});
 await db.carConfigurationVersion.create({data:{id,configurationId:id,version:1}});
 await db.registration.create({data:{id,participantId:id,carId:id,stageId,participantNumber:i,configurationVersionId:id,configurationSnapshot:{},source:'PRE_REGISTRATION',registeredAt:d(2)}});
 await db.registrationNumber.create({data:{id,registrationId:id,stageId,number:i,isPrimary:true}});
 await db.registrationClass.create({data:{id,registrationId:id,classId:'field-bassrace',numberId:id}});
}
async function main(){
 await db.$connect();await raw.connect();
 const [native]=await db.$queryRaw<{version:string}[]>`SELECT current_setting('server_version_num') AS version`;
 assert.ok(native.version.startsWith('18'));
 assert.equal(await db.season.count(),0);assert.equal(await db.participant.count(),0);assert.equal(await db.user.count(),0);
 await assertExactNativeMigrationHistory(raw);
 await db.season.createMany({data:[
  {id:request.seasonId,seriesCode:'INT',name:'Synthetic INT',year:2196,status:'DRAFT',isActive:false},
  {id:national.seasonId,seriesCode:'KZ',name:'Synthetic KZ',year:2196,status:'DRAFT',isActive:false}
 ]});
 for(const x of [request,national])await db.stage.create({data:{id:x.stageId,seasonId:x.seasonId,stageNumber:1,name:'Synthetic final',date:d(10),hostCountryCode:x.hostCountryCode,status:'DRAFT',metadata:{create:{kind:'FINAL'}}}});
 await db.seasonEligibleCountry.create({data:{seasonId:request.seasonId,countryCode:'KZ'}});
 await db.direction.create({data:{id:'field-direction',name:'Generic'}});
 await db.class.create({data:{id:'field-bassrace',code:'field-bassrace-code',name:'Басс-рейс 129.9',directionId:'field-direction'}});
 await db.stageClass.createMany({data:[request,national].map(x=>({stageId:x.stageId,classId:'field-bassrace'}))});
 assert.equal((await read()).finalSlotMatches,true);
 const initial=await read();
 assert.deepEqual(initial.configuredParticipatingCountries,['KZ']);
 assert.ok(initial.blockingReasons.includes('PARTICIPATING_COUNTRY_REGISTRY_NOT_READY'));
 assert.deepEqual(initial.programme,[{classId:'field-bassrace',active:true,discipline:'BASSRACE',externallyPlaced:true,excludedFromAllTimeRecords:true}]);
 assert.ok(!(await read(national)).blockingReasons.includes('NATIONAL_ELIGIBLE_COUNTRIES_UNEXPECTED'));
 await assert.rejects(read({...request,stageId:national.stageId}),isStatus(409));
 await assert.rejects(read({...request,hostCountryCode:'KZ'}),isStatus(409));
 await assert.rejects(read({...request,year:2197}),isStatus(409));
 await assert.rejects(read({...request,qualificationAuthorized:true}),isStatus(400));
 await assert.rejects(db.$transaction(tx=>readFinalFieldEvidence(tx,request),{isolationLevel:'RepeatableRead'}),isStatus(409));
 await assert.rejects(db.$transaction(async tx=>{await tx.$executeRaw`SET TRANSACTION READ ONLY`;return readFinalFieldEvidence(tx,request)},{isolationLevel:'ReadCommitted'}),isStatus(409));
 console.log('PASS exact scope, host distinct from configured country, disabled country hold, BassRace by class, read-only snapshot required');
 await db.stage.update({where:{id:request.stageId},data:{status:'PUBLISHED'}});
 assert.equal((await read()).finalSlotMatches,false);
 await db.seasonActiveFinal.create({data:{stageId:request.stageId,seasonId:request.seasonId}});
 assert.equal((await read()).finalSlotMatches,true);
 await db.stage.create({data:{id:'field-int-alternate',seasonId:request.seasonId,stageNumber:2,name:'Competing final',date:d(12),hostCountryCode:'RU',status:'DRAFT',metadata:{create:{kind:'FINAL'}}}});
 assert.ok((await read()).blockingReasons.includes('FINAL_SLOT_RECONCILIATION_REQUIRED'));
 await db.stage.update({where:{id:'field-int-alternate'},data:{status:'CANCELLED'}});
 assert.equal((await read()).finalSlotMatches,true);
 console.log('PASS unique exact active pointer; no inferred qualification from active or draft final');
 await fixtureRegistration(1,request.stageId,'KZ');
 await fixtureRegistration(2,request.stageId,'RU');
 await fixtureRegistration(3,request.stageId);
 await fixtureRegistration(4,national.stageId,'KZ');
 await db.athleteCountryRepresentation.update({where:{participantId:'field-athlete-2'},data:{declaredAt:d(3),revision:randomUUID()}});
 const roster=await read();
 assert.deepEqual(roster.roster,{activeRegistrations:3,cancelledRegistrations:0,distinctParticipants:3,registeredClasses:3,noCurrentDeclaration:1,currentDeclarationAfterRegistration:1,currentDeclarationOutsideConfiguredCountries:1,historicalRepresentationProven:false});
 assert.ok(!roster.blockingReasons.includes('REGISTRATION_GRAPH_INVALID'));
 assert.ok(!JSON.stringify(roster).includes('field-athlete-'));
 assert.equal((await read()).contextDigest,roster.contextDigest);
 await db.user.update({where:{id:'field-athlete-1'},data:{isActive:false}});
 assert.notEqual((await read()).contextDigest,roster.contextDigest);
 assert.equal((await read()).roster.noCurrentDeclaration,2);
 await db.registrationClass.update({where:{id:'field-athlete-1'},data:{numberId:'field-athlete-4'}});
 const malformed=await read();assert.ok(malformed.blockingReasons.includes('REGISTRATION_GRAPH_INVALID'));
 await db.registrationClass.update({where:{id:'field-athlete-1'},data:{numberId:'field-athlete-1'}});
 // The reverse target-stage number edge must not disappear when its owner
 // belongs to a different stage, even when no class references the number.
 await db.registrationNumber.create({data:{id:'reverse-unused',registrationId:'field-athlete-4',stageId:request.stageId,number:50}});
 assert.ok((await read()).blockingReasons.includes('REGISTRATION_GRAPH_INVALID'));
 await db.registrationNumber.delete({where:{id:'reverse-unused'}});
 // Additional, unused number belonging to an active registration.
 await db.registrationNumber.create({data:{id:'unused-own',registrationId:'field-athlete-1',stageId:request.stageId,number:51}});
 assert.ok((await read()).blockingReasons.includes('REGISTRATION_GRAPH_INVALID'));
 await db.registrationNumber.delete({where:{id:'unused-own'}});
 const otherClasses=['field-bassrace-2','field-regular-1','field-regular-2','field-regular-3','field-regular-4','field-regular-5'];
 for(const [i,id] of otherClasses.entries()){
  await db.class.create({data:{id,code:id,name:i===0?'Басс-рейс 139.9':'Regular '+i,directionId:'field-direction'}});
  await db.stageClass.create({data:{stageId:request.stageId,classId:id}});
 }
 const addClass=(classId:string,numberId:string)=>db.registrationClass.create({data:{id:'fixture-'+classId,registrationId:'field-athlete-1',classId,numberId}});
 const removeClass=(classId:string)=>db.registrationClass.delete({where:{id:'fixture-'+classId}});
 await addClass(otherClasses[0],'field-athlete-1');
 assert.ok((await read()).blockingReasons.includes('REGISTRATION_GRAPH_INVALID'));
 await removeClass(otherClasses[0]);
 await db.registrationNumber.create({data:{id:'secondary',registrationId:'field-athlete-1',stageId:request.stageId,number:52}});
 await addClass(otherClasses[0],'secondary');
 assert.ok(!(await read()).blockingReasons.includes('REGISTRATION_GRAPH_INVALID'));
 await addClass(otherClasses[1],'secondary');
 assert.ok((await read()).blockingReasons.includes('REGISTRATION_GRAPH_INVALID'));
 await removeClass(otherClasses[1]);
 await removeClass(otherClasses[0]);
 await addClass(otherClasses[1],'secondary');
 assert.ok((await read()).blockingReasons.includes('REGISTRATION_GRAPH_INVALID'));
 await removeClass(otherClasses[1]);
 await db.registrationNumber.delete({where:{id:'secondary'}});
 for(const classId of otherClasses.slice(1))await addClass(classId,'field-athlete-1');
 assert.ok((await read()).blockingReasons.includes('REGISTRATION_GRAPH_INVALID'));
 await db.registrationNumber.create({data:{id:'full-primary-extra',registrationId:'field-athlete-1',stageId:request.stageId,number:53}});
 await db.registrationClass.update({where:{id:'field-athlete-1'},data:{numberId:'full-primary-extra'}});
 // Five ordinary classes on primary and one separately numbered BassRace
 // is legal; do not mistake five per sticker for five total classes.
 assert.ok(!(await read()).blockingReasons.includes('REGISTRATION_GRAPH_INVALID'));
 await addClass(otherClasses[0],'full-primary-extra');
 assert.ok((await read()).blockingReasons.includes('REGISTRATION_GRAPH_INVALID'));
 await removeClass(otherClasses[0]);
 await removeClass(otherClasses[5]);
 assert.ok((await read()).blockingReasons.includes('REGISTRATION_GRAPH_INVALID')); // available primary slot; BassRace must occupy one
 await addClass(otherClasses[5],'field-athlete-1');
 await db.registrationClass.update({where:{id:'field-athlete-1'},data:{numberId:'field-athlete-1'}});
 await db.registrationNumber.delete({where:{id:'full-primary-extra'}});
 for(const classId of otherClasses.slice(1))await removeClass(classId);
 // Reverse class edge from another registration: the target sticker's
 // attached class inventory is contaminated even when its own classes are valid.
 await db.registrationClass.update({where:{id:'field-athlete-4'},data:{numberId:'field-athlete-1'}});
 assert.ok((await read()).blockingReasons.includes('REGISTRATION_GRAPH_INVALID'));
 await db.registrationClass.update({where:{id:'field-athlete-4'},data:{numberId:'field-athlete-4'}});
 // Both retained versioned and legacy archival cancellation shapes must
 // remain bound to the digest. A graph alone is not proof of cancellation.
 await db.registration.update({where:{id:'field-athlete-3'},data:{status:'CANCELLED'}});
 assert.equal((await read()).roster.cancelledRegistrations,1);
 const retained=await read();
 assert.ok(!retained.blockingReasons.includes('REGISTRATION_GRAPH_INVALID'));
 assert.ok(retained.blockingReasons.includes('CANCELLATION_HISTORY_REQUIRES_PROOF'));
 assert.deepEqual(retained.cancellationHistory,{legacyArchivalShape:0,retainedGraphShape:1,otherShape:0,proofVerified:false});
 await db.registrationClass.delete({where:{id:'field-athlete-3'}});
 await db.registrationNumber.delete({where:{id:'field-athlete-3'}});
 await db.registration.update({where:{id:'field-athlete-3'},data:{participantNumber:-1}});
 const cancelled=await read();
 assert.ok(!cancelled.blockingReasons.includes('REGISTRATION_GRAPH_INVALID'));
 assert.ok(cancelled.blockingReasons.includes('CANCELLATION_HISTORY_REQUIRES_PROOF'));
 assert.deepEqual(cancelled.cancellationHistory,{legacyArchivalShape:1,retainedGraphShape:0,otherShape:0,proofVerified:false});
 await db.registration.update({where:{id:'field-athlete-3'},data:{participantNumber:-2}});
 assert.notEqual((await read()).contextDigest,cancelled.contextDigest);
 console.log('PASS reverse unused number, reverse class edge, exact five-class primary & one BassRace per extra sticker, cancelled identity bound');
 assert.equal((await read(national)).roster.activeRegistrations,1);
 assert.equal(await db.result.count(),0);assert.equal(await db.record.count(),0);assert.equal(await db.seasonClassification.count(),0);
 console.log('PASS isolated actual roster, current declarations not historical, private identities not exposed, cross-stage number held, cancellations separate, no derived result/record/title');
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(async()=>{await Promise.all([db.$disconnect(),raw.end()])});
