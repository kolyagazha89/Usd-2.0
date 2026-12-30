// Dedicated synthetic PostgreSQL fixture; never run against an existing DB.
import assert from 'node:assert/strict';
import {assertExactUtc167History} from './fixtures/assert-utc167-history.mjs';
import {createHash,generateKeyPairSync,sign,randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import pg from 'pg';
import {PrismaPg} from '@prisma/adapter-pg';
import {PrismaClient} from '../src/generated/prisma/client.ts';
import {createUtcPrismaAdapter} from '../src/prisma/utc-prisma-adapter.ts';
import {finalizeVenueStage} from '../src/scripts/finalize-venue-return.ts';
import {planVenueStageImport,applyVenueStageImport,venueUtcPoolConfig} from '../../deploy/venue-lan/import-stage.mjs';
import {planVenueStaff,provisionVenueStaff} from '../../deploy/venue-lan/provision-staff.mjs';
import {applyExistingVenueStaff} from '../../deploy/venue-lan/provision-existing-staff.mjs';
import {collectVenueJournal} from '../../deploy/venue-lan/export-venue-return.mjs';
import {signVenueReturnSnapshot,encryptVenueReturn,openVenueReturn} from '../../deploy/venue-lan/venue-return-package.mjs';
import {applyCompleteVenueJournal} from '../../deploy/venue-lan/full-return-apply.mjs';
import {postgresFullVenueAdapter} from '../scripts/venue-full-adapter.mjs';

const {privateKey,publicKey}=generateKeyPairSync('ed25519');
const publicPem=publicKey.export({type:'spki',format:'pem'}).toString();
const uuid={
 stage:'c510f672-79f7-44eb-8173-2a8ff94b1c0e',
 season:'a510f672-79f7-44eb-8173-2a8ff94b1c0e',
 direction:'b510f672-79f7-44eb-8173-2a8ff94b1c0e',
 cls:'dfe5a37d-4d3c-40d8-a7b4-70b509012346',
 stageClass:'d510f672-79f7-44eb-8173-2a8ff94b1c0e',
 person:'e510f672-79f7-44eb-8173-2a8ff94b1c0e',
 car:'f510f672-79f7-44eb-8173-2a8ff94b1c0e',
 version:'a610f672-79f7-44eb-8173-2a8ff94b1c0e',
 reg:'cf0328c0-609c-4503-b92b-3c058d72372a',
 number:'7f163be4-541f-4f94-a7e0-b5de8b3a6b4e',
 regClass:'5a4b83a1-51f5-4c2f-81c7-a01b78bcb51f',
 result:'b610f672-79f7-44eb-8173-2a8ff94b1c0e',
 inspection:'c610f672-79f7-44eb-8173-2a8ff94b1c0e',
 classInspection:'d610f672-79f7-44eb-8173-2a8ff94b1c0e',
 stageInspection:'e610f672-79f7-44eb-8173-2a8ff94b1c0e',
};
const now=Date.parse('2026-11-11T15:00:00.000Z');
const env={
 USD_VENUE_LAN_MODE:'true',VENUE_STAGE_ID:uuid.stage,
 DATABASE_URL:'postgresql://usd_venue:venue-password@db:5432/usd_venue?schema=public',
 VENUE_DB_NAME:'usd_venue',VENUE_DB_USER:'usd_venue',VENUE_DB_PASSWORD:'venue-password',
 VENUE_SIGNING_KEY_FINGERPRINT:createHash('sha256').update(publicKey.export({type:'spki',format:'der'})).digest('hex'),
};
const stageSnapshot=()=>({
 format:1,purpose:'USD_VENUE_STAGE_READONLY',stageId:uuid.stage,
 generatedAt:new Date(now-60000).toISOString(),expiresAt:new Date(now+7200000).toISOString(),
 stage:{
  id:uuid.stage,seasonId:uuid.season,stageNumber:7,name:'USD Тюмень',city:'Тюмень',
  date:'2026-11-11T00:00:00.000Z',venue:'Площадка',address:null,status:'PUBLISHED',
  registrationOpen:true,registrationStartsAt:null,registrationEndsAt:null,
  resultsPublishedAt:null,rulesSnapshot:{version:'2026'},
  season:{id:uuid.season,year:2026,name:'USD 2026',status:'ACTIVE'},
  stageClasses:[{id:uuid.stageClass,stageId:uuid.stage,classId:uuid.cls,sortOrder:0,
   isActive:true,participantLimit:null,customName:null,description:null,settings:null,
   class:{id:uuid.cls,code:'L20',name:'Limited 2.0',unit:'DB',sortOrder:0,isActive:true,
    direction:{id:uuid.direction,name:'SPL',sortOrder:0,isActive:true}}}],
 },
 disqualifications:[],
 venuePolicy:{
  legal:{legalApproved:true,legalVersion:'7',ipName:'Организатор USD',privacyText:'Опубликованная политика USD',
   consentText:'Опубликованное согласие USD',termsText:'Опубликованные условия USD',
   operatorAddress:'Тестовый адрес',personalDataEmail:'data@example.org',
   documents:{officialProtocolConsent:{targetId:'legal-document-officialProtocolConsent-test',url:'https://example.org/official-protocol.docx',fileName:'Consent.docx',blocks:[{type:'paragraph',text:'Тестовое согласие'}]}}},
  contactEmail:'organizer@example.org',
  rulesPublished:{id:'rules-v7',blocks:[{type:'paragraph',text:'Правила этапа'}]},
 },
 registrations:[{id:uuid.reg,stageId:uuid.stage,participantId:uuid.person,carId:uuid.car,
  configurationVersionId:uuid.version,configurationSnapshot:{venue:true},participantNumber:6,
  source:'ON_SITE',status:'ACTIVE',registeredAt:'2026-11-10T23:30:45.123Z',
  teamIdAtInspection:null,teamNameAtInspection:null,
  participant:{id:uuid.person,firstName:'Иван',lastName:'Иванов',middleName:null,city:'Тюмень',team:null,isPublic:true},
  car:{id:uuid.car,participantId:uuid.person,brand:'Lada',model:'Vesta',registrationCountry:'RU',
   registrationNumber:'А123ВС55',color:null,isPublic:true,isActive:true},
  numbers:[{id:uuid.number,number:6,isPrimary:true}],
  classes:[{id:uuid.regClass,classId:uuid.cls,numberId:uuid.number,
   class:{id:uuid.cls,code:'L20',name:'Limited 2.0',directionId:uuid.direction},
   inspection:{id:uuid.classInspection,status:'PASSED',checkedAt:'2026-11-11T10:00:00Z',notes:null}}],
  inspection:{id:uuid.inspection,status:'PASSED',checkedAt:'2026-11-11T00:15:30.456+01:00',notes:null},
  stageInspection:{id:uuid.stageInspection,participantId:uuid.person,stageId:uuid.stage,
   status:'PASSED',checkedAt:'2026-11-11T00:15:30.456+01:00',notes:null},
  results:[{id:uuid.result,registrationClassId:uuid.regClass,value:'151.750',unit:'DB',
   place:1,isBest:false,verificationStatus:'NOT_REQUIRED'}],
 }],
});
const signed=(data=stageSnapshot())=>{
 const bytes=Buffer.from(JSON.stringify(data));
 const hash=b=>createHash('sha256').update(b).digest('hex');
 return {snapshot:data,integrity:{algorithm:'Ed25519',sha256:hash(bytes),
  signature:sign(null,bytes,privateKey).toString('base64url'),
  publicKeyFingerprint:hash(publicKey.export({type:'spki',format:'der'}))}};
};


const expectedZone=process.env.USD_NATIVE_TEST_ZONE;
const port=process.env.USD_NATIVE_TEST_PORT;
assert.equal(process.env.USD_STANDALONE_UTC_NATIVE_TEST,'1');
assert.ok(['UTC','Europe/Paris'].includes(expectedZone));
assert.match(port,/^45[0-9]{3}$/);
const base='postgresql://usd_venue_root@127.0.0.1:'+port;
const venueRoot=base+'/usd_venue';
const venueUrl='postgresql://usd_venue@127.0.0.1:'+port+'/usd_venue';
const centralUrl=base+'/usd_utc_standalone_test';
assert.equal(process.env.DATABASE_URL,venueRoot);
function newRaw(url){return new pg.Client({connectionString:url});}
const old=()=>new PrismaClient({adapter:new PrismaPg({connectionString:venueUrl})});
const runtimeRequire=createRequire(import.meta.url);
const lan=()=>new PrismaClient({adapter:new PrismaPg(venueUtcPoolConfig(venueUrl,runtimeRequire))});
async function usingRaw(url,work){const client=newRaw(url); await client.connect(); try{return await work(client)}finally{await client.end()}}
async function usingPrisma(make,work){const client=make();try{return await work(client)}finally{await client.$disconnect()}}
const nativeIso=(column)=>`to_char(${column} AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;
async function exactInstant(db,table,column,id,expected){
 // Only constants supplied by this fixture; check the physical stored instant
 // with a different pg connection, not Prisma's potentially symmetric bug.
 const actual=await usingRaw(db,c=>c.query(`SELECT ${nativeIso('"'+column+'"')} AS instant FROM "${table}" WHERE id=$1`,[id]));
 assert.equal(actual.rows.length,1); assert.equal(actual.rows[0].instant,expected);
}
const utc='2026-11-10T23:30:45.123Z';
const previous='2026-11-10T23:15:30.456Z';
const physical=await usingRaw(venueRoot,c=>c.query("SELECT current_database() AS database,pg_catalog.current_setting('TimeZone') AS zone,(SELECT count(*)::int FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL) AS migrations"));
assert.deepEqual(physical.rows[0],{database:'usd_venue',zone:expectedZone,migrations:167});
await usingRaw(venueRoot,assertExactUtc167History);
await usingRaw(venueRoot,async c=>{
 await c.query('GRANT USAGE ON SCHEMA public TO usd_venue');
 await c.query('GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA public TO usd_venue');
 await c.query('GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA public TO usd_venue');
});
// Red differential on the installed client: old session can return the same
// clock text for a physical instant that is one hour wrong under Paris.
let probeId;
await usingPrisma(old,async db=>{
 const role=await db.role.create({data:{key:'utc-old-control',name:'UTC red control',updatedAt:new Date(utc)}});
 probeId=role.id;
 assert.equal(role.updatedAt.toISOString(),utc);
});
await exactInstant(venueRoot,'Role','updatedAt',probeId,expectedZone==='UTC'?utc:'2026-11-10T22:30:45.123Z');
await usingPrisma(lan,async db=>{
 const result=await db.role.update({where:{id:probeId},data:{updatedAt:new Date(utc)}});
 assert.equal(result.updatedAt.toISOString(),utc);
});
await exactInstant(venueRoot,'Role','updatedAt',probeId,utc);
await usingRaw(venueRoot,c=>c.query('DELETE FROM "Role" WHERE id=$1',[probeId]));
console.log('PASS OLD DIFFERENTIAL + FIXED NATIVE INSTANT');
// A disconnected physical connection is replaced and reinitialized before
// its first write. Also preserve other startup parameters (URL opaque).
const reconnect=new PrismaClient({adapter:new PrismaPg(venueUtcPoolConfig(venueUrl+'?options='+encodeURIComponent('-c timezone=Europe/Paris -c application_name=utc-lan-native'),runtimeRequire))});
try{
 const [first]=await reconnect.$queryRawUnsafe("SELECT pg_backend_pid() AS pid,current_setting('TimeZone') AS zone,current_setting('application_name') AS app");
 assert.equal(first.zone,'UTC'); assert.equal(first.app,'utc-lan-native');
 await reconnect.$disconnect();
 const [second]=await reconnect.$queryRawUnsafe("SELECT pg_backend_pid() AS pid,current_setting('TimeZone') AS zone,current_setting('application_name') AS app");
 assert.notEqual(first.pid,second.pid); assert.equal(second.zone,'UTC'); assert.equal(second.app,'utc-lan-native');
 const reconnected=await reconnect.role.create({data:{key:'utc-reconnect-fixture',name:'UTC reconnect fixture',updatedAt:new Date(utc)}});
 await exactInstant(venueRoot,'Role','updatedAt',reconnected.id,utc);
 await reconnect.role.delete({where:{id:reconnected.id}});
}finally{await reconnect.$disconnect()}
console.log('PASS RECONNECTED PHYSICAL UTC SESSION + PRESERVED OPTIONS BEFORE WRITE');
await usingPrisma(lan,async db=>{
 const sessions=await Promise.all(Array.from({length:3},()=>db.$transaction(async tx=>{
  const [row]=await tx.$queryRawUnsafe("SELECT pg_backend_pid() AS pid,pg_catalog.current_setting('TimeZone') AS timezone,rolsuper FROM pg_roles WHERE rolname=current_user");
  await tx.$queryRawUnsafe('SELECT 1 FROM pg_sleep(0.1)');return row;
 })));
 assert.equal(new Set(sessions.map(x=>x.pid)).size,3);
 assert.ok(sessions.every(x=>x.timezone==='UTC'&&x.rolsuper===false));
 const plan=planVenueStageImport(signed(),publicPem,env,now);
 const result=await applyVenueStageImport(plan,db);
 assert.equal(result.registrations,1);
 assert.equal((await applyVenueStageImport(plan,db)).replayed,true);
 assert.equal((await db.registration.findUniqueOrThrow({where:{id:uuid.reg}})).registeredAt.toISOString(),utc);
 assert.equal((await db.inspection.findUniqueOrThrow({where:{id:uuid.inspection}})).checkedAt.toISOString(),previous);
});
await exactInstant(venueRoot,'Registration','registeredAt',uuid.reg,utc);
await exactInstant(venueRoot,'Inspection','checkedAt',uuid.inspection,previous);
console.log('PASS SIGNED IMPORT + REPLAY + THREE RESTRICTED UTC SESSIONS');
await usingPrisma(lan,async db=>{
 const start=Date.now();
 const staff=planVenueStaff('admin','localadmin',env);
 await provisionVenueStaff(staff,'Native-Fixture-Password!42',db,async()=>'$2b$12$'+'A'.repeat(53));
 const user=await db.user.findUniqueOrThrow({where:{email:'localadmin@venue.invalid'}});
 const exact=await usingRaw(venueRoot,c=>c.query('SELECT extract(epoch from "emailVerifiedAt")*1000 AS ms FROM "User" WHERE id=$1',[user.id]));
 assert.ok(Number(exact.rows[0].ms)>=start&&Number(exact.rows[0].ms)<=Date.now());
 const signedStaff=[{id:randomUUID(),email:'native-test@usd.invalid',name:'Synthetic staff',role:'ADMIN',
   passwordHash:'$2b$12$'+'B'.repeat(53),isActive:true,emailVerifiedAt:'2026-11-10T23:30:45.123Z',customRole:null}];
 const installed=await applyExistingVenueStaff(signedStaff,uuid.stage,db,{shared:true});
 assert.equal(installed.staffCount,1);
 assert.equal((await db.user.findUniqueOrThrow({where:{id:user.id}})).isActive,false);
 await exactInstant(venueRoot,'User','emailVerifiedAt',signedStaff[0].id,utc);
});
console.log('PASS LOCAL STAFF AND SIGNED ROSTER PHYSICAL INSTANTS');
// Before installing the LAN-only journal, create a separate synthetic central
// baseline from the disposable fixture, preserving identical imported ids.
await usingRaw(base+'/postgres',c=>c.query('CREATE DATABASE usd_utc_standalone_test TEMPLATE usd_venue'));
const journalSql=await readFile(new URL('../../deploy/venue-lan/install-journal.sql',import.meta.url),'utf8');
await usingRaw(venueRoot,c=>c.query(journalSql));
await usingRaw(venueUrl,async c=>{
 // A historical journal created in a non-UTC session must retain its exact
 // signed JSON and be understood by the new UTC export/central replay path.
 await c.query("SET TIME ZONE 'Europe/Paris'");
 await c.query('UPDATE "Result" SET value=152.125,"updatedAt"=$2::timestamptz WHERE id=$1',[uuid.result,previous]);
});
await usingPrisma(lan,async db=>{
 await db.result.update({where:{id:uuid.result},data:{value:'153.250',updatedAt:new Date(utc)}});
});
await exactInstant(venueRoot,'Result','updatedAt',uuid.result,utc);
const snapshot=await usingPrisma(lan,db=>collectVenueJournal(db,env));
assert.equal(snapshot.eventCount,2);
assert.match(snapshot.events[0].payload.after.updatedAt,/\+01:00$/);
assert.match(snapshot.events[1].payload.after.updatedAt,/\+00:00$/);
assert.equal(Date.parse(snapshot.events[1].payload.after.updatedAt),Date.parse(utc));
const venueKey=privateKey.export({type:'pkcs8',format:'pem'}).toString();
const secret='Native-Return-Fixture!42';
const encrypted=encryptVenueReturn(signVenueReturnSnapshot(snapshot,venueKey),secret);
const opened=openVenueReturn(encrypted,secret,publicPem,{stageId:uuid.stage,baselineSha256:snapshot.baselineSha256,
 trustedFingerprint:env.VENUE_SIGNING_KEY_FINGERPRINT,now:Date.now()});
assert.deepEqual(snapshot,opened);
await usingRaw(centralUrl,async c=>{
 const adapter=postgresFullVenueAdapter(c,uuid.stage,{});
 const options={stageId:uuid.stage,baselineSha256:snapshot.baselineSha256,operator:'Native fixture',apply:false};
 const preview=await applyCompleteVenueJournal(opened,adapter,options);
 assert.equal(preview.readyEvents,2);
 const applied=await applyCompleteVenueJournal(opened,adapter,{...options,apply:true});
 assert.equal(applied.appliedEvents,2);
 const replay=await applyCompleteVenueJournal(opened,adapter,{...options,apply:true});
 assert.equal(replay.alreadyApplied,true);
});
await exactInstant(centralUrl,'Result','updatedAt',uuid.result,utc);
console.log('PASS ACTUAL ROOT-OWNED JOURNAL MIXED OFFSETS, ENCRYPTED EXPORT, CENTRAL DRY/APPLY/REPLAY');
// Derived finalizer is actual entry point (uses new stand-alone UTC adapter).
const finalStart=Date.now();
const result=await finalizeVenueStage(uuid.stage,centralUrl);
assert.equal(result.recalculated,true);
assert.equal(result.resultCount,1);
const audit=await usingRaw(centralUrl,c=>c.query('SELECT extract(epoch from "createdAt")*1000 AS ms FROM "AuditLog" WHERE action=$1 AND "entityId"=$2',['VENUE_RETURN_DERIVED_REBUILT',uuid.stage]));
assert.equal(audit.rows.length,1);
assert.ok(Number(audit.rows[0].ms)>=finalStart&&Number(audit.rows[0].ms)<=Date.now());
console.log('PASS ACTUAL CENTRAL DERIVED FINALIZER');
// Actual create-admin CLI, not an instrumented version or copied function.
const cliStart=Date.now();
const command=spawnSync(process.execPath,['--import','tsx',fileURLToPath(new URL('../src/scripts/create-admin.ts',import.meta.url))],{
 cwd:fileURLToPath(new URL('..',import.meta.url)),env:{...process.env,DATABASE_URL:centralUrl,ADMIN_EMAIL:'utc-native-admin@usd.invalid',ADMIN_PASSWORD:'Native-Fixture-Password!42'},encoding:'utf8'});
assert.equal(command.status,0,command.stderr);
const admin=await usingRaw(centralUrl,c=>c.query('SELECT extract(epoch from "emailVerifiedAt")*1000 AS ms FROM "User" WHERE email=$1',['utc-native-admin@usd.invalid']));
assert.equal(admin.rows.length,1);
assert.ok(Number(admin.rows[0].ms)>=cliStart&&Number(admin.rows[0].ms)<=Date.now());
console.log('PASS ACTUAL ADMIN CLI PHYSICAL VERIFICATION TIME');
// Existing-admin update must preserve the already verified real instant, not
// decode it under the server zone then overwrite it with a shifted Date bind.
const secondAdmin=spawnSync(process.execPath,['--import','tsx',fileURLToPath(new URL('../src/scripts/create-admin.ts',import.meta.url))],{
 cwd:fileURLToPath(new URL('..',import.meta.url)),env:{...process.env,DATABASE_URL:centralUrl,ADMIN_EMAIL:'utc-native-admin@usd.invalid',ADMIN_PASSWORD:'Native-Fixture-Password!42',ADMIN_NAME:'Updated native test administrator'},encoding:'utf8'});
assert.equal(secondAdmin.status,0,secondAdmin.stderr);
const renewed=await usingRaw(centralUrl,c=>c.query('SELECT extract(epoch from "emailVerifiedAt")*1000 AS ms,name FROM "User" WHERE email=$1',['utc-native-admin@usd.invalid']));
assert.equal(renewed.rows[0].ms,admin.rows[0].ms);
assert.equal(renewed.rows[0].name,'Updated native test administrator');
// Actual regular and test seed scripts are run only against our synthetic
// central clone, after return-semantics assertions are complete.
for(const seed of ['seed.ts','test-seed.ts']){
 const started=Date.now();
 const run=spawnSync(process.execPath,['--import','tsx',fileURLToPath(new URL('../prisma/'+seed,import.meta.url))],{
  cwd:fileURLToPath(new URL('..',import.meta.url)),env:{...process.env,DATABASE_URL:centralUrl,TEST_JUDGE_EMAIL:'utc-native-judge@usd.invalid'},encoding:'utf8'});
 assert.equal(run.status,0,run.stderr);
 const sql=seed==='seed.ts'
  ?'SELECT extract(epoch from "updatedAt")*1000 AS ms FROM "Class" WHERE code=$1'
  :'SELECT extract(epoch from "emailVerifiedAt")*1000 AS ms FROM "User" WHERE email=$1';
 const check=await usingRaw(centralUrl,c=>c.query(sql,[seed==='seed.ts'?'LIMITED_2_0':'utc-native-judge@usd.invalid']));
 assert.equal(check.rows.length,1);
 assert.ok(Number(check.rows[0].ms)>=started&&Number(check.rows[0].ms)<=Date.now());
}
console.log('PASS REPEATED ADMIN + ACTUAL REGULAR AND TEST SEEDS');
// Deliberate non-UTC URL options are preserved except for TimeZone itself.
await usingPrisma(()=>new PrismaClient({adapter:createUtcPrismaAdapter(centralUrl+'?options='+encodeURIComponent('-c timezone=Europe/Paris -c application_name=utc-standalone-test'))}),async db=>{
 const [row]=await db.$queryRawUnsafe("SELECT current_setting('TimeZone') AS zone,current_setting('application_name') AS app");
 assert.deepEqual(row,{zone:'UTC',app:'utc-standalone-test'});
});
await usingRaw(venueRoot,c=>c.query('REVOKE EXECUTE ON FUNCTION pg_catalog.set_config(text,text,boolean) FROM PUBLIC'));
try{
 for(const make of [lan,()=>new PrismaClient({adapter:createUtcPrismaAdapter(venueUrl)})]){
  await usingPrisma(make,db=>assert.rejects(db.$queryRawUnsafe('SELECT 1')));
 }
}finally{await usingRaw(venueRoot,c=>c.query('GRANT EXECUTE ON FUNCTION pg_catalog.set_config(text,text,boolean) TO PUBLIC'))}
console.log('PASS BOTH UTC FACTORIES FAIL CLOSED ON DENIED INIT');
