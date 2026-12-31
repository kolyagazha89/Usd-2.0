import {randomUUID} from 'node:crypto';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import * as bcrypt from 'bcrypt';
import {jest} from '@jest/globals';
import {INestApplication,ValidationPipe} from '@nestjs/common';
import {Reflector} from '@nestjs/core';
import {JwtService} from '@nestjs/jwt';
import {Test} from '@nestjs/testing';
import request from 'supertest';
import {PrismaService} from '../src/prisma/prisma.service';
import {JwtAuthGuard} from '../src/auth/jwt-auth.guard';
import {RolesGuard} from '../src/auth/roles.guard';
import {AuthController} from '../src/auth/auth.controller';
import {AuthService} from '../src/auth/auth.service';
import {EntryFeeAdminController} from '../src/entry-fees/entry-fee-admin.controller';
import {EntryFeePartnerAdminController} from '../src/entry-fees/entry-fee-partner-admin.controller';
import {EntryFeeAdminService,PARTNER_TARIFF_GATE,PARTNER_TARIFF_GATE_VALUE,PARTNER_TARIFF_RELEASE_SHA} from '../src/entry-fees/entry-fee-admin.service';
import {REGIONAL_STAFF_READ_GATE,REGIONAL_STAFF_READ_GATE_VALUE,REGIONAL_STAFF_READ_RELEASE,readRegionalStaffCalendarAuthority,writeRegionalStaffCalendarAuthority} from '../src/competition-contexts/regional-staff-active-read';
import {REGIONAL_STAFF_HOLD_GATE,REGIONAL_STAFF_HOLD_GATE_VALUE,writeRegionalStaffActivationHold} from '../src/competition-contexts/regional-staff-activation-hold';
import {regionalStaffPolicyDigest} from '../src/common/regional-staff-activation';
import {COUNTRY_PARTNER_ADMIN_GATE,COUNTRY_PARTNER_ADMIN_GATE_VALUE,COUNTRY_PARTNER_ADMIN_RELEASE_SHA,readCountryPartnerAdminAuthority,writeCountryPartnerAdminAuthority} from '../src/competition-contexts/country-partner-admin-authority';

jest.setTimeout(30000);
const suite=process.env.USD_PARTNER_COUNTRY_TARIFF_TEST==='1'?describe:describe.skip;
suite('country partner tariffs: actual HTTP, fresh auth, immutable PostgreSQL operations',()=>{
 let db:PrismaService,app:INestApplication,jwt:JwtService;
 const admin='tariff-admin',partner='tariff-partner',calendarOnly='tariff-calendar-only',judge='tariff-judge',outsider='tariff-outsider';
 const national='tariff-kz-season',international='tariff-int-season',foreign='tariff-ru-season',stage='tariff-kz-stage',intStage='tariff-int-stage',foreignStage='tariff-foreign-stage';
 const password='Fixture-password-2027!',release='e'.repeat(40),tokens:Record<string,string>={},draftRevisions:Record<string,string>={};
 const previousCwd=process.cwd();let metadataDir:string|undefined;
 const gateKeys=[REGIONAL_STAFF_READ_GATE,REGIONAL_STAFF_READ_RELEASE,REGIONAL_STAFF_HOLD_GATE,COUNTRY_PARTNER_ADMIN_GATE,COUNTRY_PARTNER_ADMIN_RELEASE_SHA,PARTNER_TARIFF_GATE,PARTNER_TARIFF_RELEASE_SHA] as const;
 const oldEnv=Object.fromEntries(gateKeys.map(k=>[k,process.env[k]]));
 const req=()=>request(app.getHttpServer());const auth=(r:request.Test,id=partner)=>r.set('Authorization','Bearer '+tokens[id]);
 const router='/entry-fees/partner',oldRouter='/entry-fees/admin';
 const login=async(id:string)=>{const response=await req().post('/auth/login').send({email:id+'@example.invalid',password}).expect(201);tokens[id]=response.body.accessToken;};
 const centralCredential=()=>{const token=jwt.verify<{sub:string;fid:string;exp:number}>(tokens[admin]);return {user:{sub:token.sub,role:'ADMIN' as const,sportAuthorityMode:'LEGACY_RU' as const},authenticatedSessionFamilyId:token.fid,authenticatedAccessExpiresAt:token.exp*1000};};
 const countryBody=(patch:Record<string,unknown>={})=>({operationId:randomUUID(),expectedCurrentVersionId:null,mode:'SET',currencyCode:'KZT',currencyExponent:2,enabled:true,baseMinor:'500000',additionalClassMinor:'100000',...patch});
 const stageBody=(patch:Record<string,unknown>={})=>countryBody({expectedHostCountryCode:'KZ',expectedSeasonId:national,expectedSeriesCode:'KZ',...patch});
 const counts=async()=>({operations:await db.entryFeeTariffOperation.count(),countryVersions:await db.countryEntryFeeTariffVersion.count(),stageVersions:await db.stageEntryFeeTariffVersion.count(),fees:await db.entryFeeParticipationCycle.count(),registrations:await db.registration.count()});
 const activateCalendar=async(id:string,role:'PARTNER'|'JUDGE',stageId:string|null)=>{
  const draftRevision=draftRevisions[id],central=centralCredential();
  await writeRegionalStaffActivationHold(db,central.user,id,{kind:'PREPARED_HOLD',operationId:randomUUID(),expectedGeneration:0,previousOperationId:null,previousReceiptDigest:null,role,countryCode:'KZ',seriesCode:'KZ',stageId,draftRevision,policyDigest:regionalStaffPolicyDigest(role,stageId)});
  const current=await readRegionalStaffCalendarAuthority(db,central,id);
  if(!current.preparation)throw Error('Missing fixture calendar preparation');
  const {holdOperationId,holdReceiptDigest,readPolicyDigest}=current.preparation;
  await writeRegionalStaffCalendarAuthority(db,central,id,{kind:'ACTIVE_READ_ONLY',operationId:randomUUID(),expectedGeneration:0,previousOperationId:null,previousReceiptDigest:null,holdOperationId,holdReceiptDigest,draftRevision,readPolicyDigest});
  await login(id);
 };
 let grant:Awaited<ReturnType<typeof writeCountryPartnerAdminAuthority>>;
 beforeAll(async()=>{
  const url=new URL(process.env.DATABASE_URL??'postgresql://invalid');
  if(!['postgresql:','postgres:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)||url.pathname!=='/usd_partner_tariff_test'||url.search||url.hash||process.env.USD_VENUE_LAN_MODE==='true')throw Error('Use an empty disposable central loopback database');
  db=new PrismaService();const [server]=await db.$queryRaw<{database:string;version:number}[]>`SELECT current_database() AS database,current_setting('server_version_num')::int AS version`;
  if(server.database!=='usd_partner_tariff_test'||server.version<180000||server.version>=190000||await db.user.count()||await db.season.count()||await db.stage.count()||await db.entryFeeTariffOperation.count()||await db.entryFeeParticipationCycle.count())throw Error('Verified dedicated empty PostgreSQL 18 database required');
  metadataDir=mkdtempSync(join(tmpdir(),'usd-partner-tariff-release-'));writeFileSync(join(metadataDir,'usd-release.json'),JSON.stringify({revision:release}));process.chdir(metadataDir);
  Object.assign(process.env,{[REGIONAL_STAFF_READ_GATE]:REGIONAL_STAFF_READ_GATE_VALUE,[REGIONAL_STAFF_READ_RELEASE]:release,[REGIONAL_STAFF_HOLD_GATE]:REGIONAL_STAFF_HOLD_GATE_VALUE,[COUNTRY_PARTNER_ADMIN_GATE]:COUNTRY_PARTNER_ADMIN_GATE_VALUE,[COUNTRY_PARTNER_ADMIN_RELEASE_SHA]:release,[PARTNER_TARIFF_GATE]:PARTNER_TARIFF_GATE_VALUE,[PARTNER_TARIFF_RELEASE_SHA]:release});
  await db.country.update({where:{code:'KZ'},data:{isEnabled:true}});await db.competitionSeries.update({where:{code:'KZ'},data:{isEnabled:true}});
  for(const [id,seriesCode,year] of [[national,'KZ',2195],[international,'INT',2196],[foreign,'RU',2197]] as const)await db.season.create({data:{id,seriesCode,year,name:id,status:'ACTIVE',isActive:true}});
  for(const [id,seasonId,stageNumber,hostCountryCode] of [[stage,national,1,'KZ'],[intStage,international,1,'KZ'],[foreignStage,foreign,1,'RU']] as const)await db.stage.create({data:{id,seasonId,stageNumber,name:id,hostCountryCode,date:new Date('2195-06-01T12:00:00Z'),status:'PUBLISHED'}});
  const passwordHash=await bcrypt.hash(password,4);
  for(const id of [admin,partner,calendarOnly,judge,outsider])await db.user.create({data:{id,email:id+'@example.invalid',passwordHash,role:id===admin?'ADMIN':'PARTICIPANT',emailVerifiedAt:new Date()}});
  for(const [userId,role,stageId] of [[partner,'PARTNER',null],[calendarOnly,'PARTNER',null],[judge,'JUDGE',stage]] as const){
    const revision=draftRevisions[userId]=randomUUID();await db.regionalStaffAssignmentDraft.create({data:{userId,role,countryCode:'KZ',seriesCode:'KZ',stageId,revision}});
  }
  jwt=new JwtService({secret:'disposable-country-tariff-fixture-secret'});const authService=new AuthService(db,jwt,{} as never);
  const mod=await Test.createTestingModule({controllers:[AuthController,EntryFeeAdminController,EntryFeePartnerAdminController],providers:[{provide:PrismaService,useValue:db},{provide:AuthService,useValue:authService},EntryFeeAdminService]}).compile();
  app=mod.createNestApplication();const reflector=mod.get(Reflector);app.useGlobalGuards(new JwtAuthGuard(jwt,reflector,db),new RolesGuard(reflector,db));app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));await app.init();await app.listen(0,'127.0.0.1');
  for(const id of [admin,partner,calendarOnly,judge,outsider])await login(id);
  await activateCalendar(partner,'PARTNER',null);await activateCalendar(calendarOnly,'PARTNER',null);await activateCalendar(judge,'JUDGE',stage);
  const current=await readCountryPartnerAdminAuthority(db,centralCredential(),partner);
  if(!current.preparation)throw Error('Missing fixture country admin preparation');
  const {calendarOperationId,calendarReceiptDigest,draftRevision,policyDigest}=current.preparation;
  grant=await writeCountryPartnerAdminAuthority(db,centralCredential(),partner,{kind:'ACTIVE_COUNTRY_ADMIN',operationId:randomUUID(),expectedGeneration:0,previousOperationId:null,previousReceiptDigest:null,calendarOperationId,calendarReceiptDigest,draftRevision,policyDigest});
  await login(partner);
 });
 afterAll(async()=>{
   for(const k of gateKeys){if(oldEnv[k]===undefined)delete process.env[k];else process.env[k]=oldEnv[k];}
   if(app)await app.close();else if(db)await db.$disconnect();process.chdir(previousCwd);if(metadataDir)rmSync(metadataDir,{recursive:true,force:true});
 });
 let centralCountryId:string;
 it('gates tariff operations separately; no global rights or currency initialization',async()=>{
   await req().get(router+'/countries').expect(401);
   for(const id of [admin,calendarOnly,judge,outsider])await auth(req().get(router+'/countries'),id).expect(403);
   await auth(req().get(oldRouter+'/countries')).expect(403);
   process.env[PARTNER_TARIFF_RELEASE_SHA]='f'.repeat(40);
   try{await auth(req().get(router+'/countries')).expect(503);}finally{process.env[PARTNER_TARIFF_RELEASE_SHA]=release;}
   expect((await auth(req().get(router+'/countries')).expect(200)).body.items.map((row:any)=>row.code)).toEqual(['KZ']);
   await auth(req().get(router+'/countries/RU')).expect(403);
   await auth(req().put(router+'/countries/RU')).send(countryBody()).expect(403);
   await auth(req().put(router+'/countries/KZ')).send(countryBody()).expect(409);
   expect((await db.country.findUniqueOrThrow({where:{code:'KZ'}})).currencyExponent).toBeNull();
   expect(await db.entryFeeTariffOperation.count()).toBe(0);
   const body=countryBody();centralCountryId=body.operationId;
   await auth(req().put(oldRouter+'/countries/KZ'),admin).send(body).expect(200);
 });
 it('protects another competition series inheriting physical-host price; own stage read and mutation stay isolated',async()=>{
   const before=await counts();
   const body=countryBody({expectedCurrentVersionId:centralCountryId});
   expect((await auth(req().put(router+'/countries/KZ')).send(body).expect(409)).body.message).toBe('ENTRY_FEE_SHARED_COUNTRY_DEFAULT_CONFLICT');
   expect(await counts()).toEqual(before);
   expect((await auth(req().get(router+'/stages')).expect(200)).body.items.map((row:any)=>row.id)).toEqual([stage]);
   await auth(req().get(router+'/stages/'+intStage)).expect(404);
   await auth(req().get(router+'/stages/'+foreignStage)).expect(404);
   await auth(req().get(router+'/stages?countryCode=RU')).expect(400);
   await auth(req().put(router+'/stages/'+intStage)).send(stageBody({expectedSeriesCode:'INT',expectedSeasonId:international})).expect(403);
   await auth(req().put(router+'/stages/'+intStage)).send(stageBody()).expect(404);
   const override=stageBody({expectedSeriesCode:'INT',expectedSeasonId:international,baseMinor:'700000'});
   await auth(req().put(oldRouter+'/stages/'+intStage),admin).send(override).expect(200);
   const updated=(await auth(req().put(router+'/countries/KZ')).send(body).expect(200)).body;
   expect(updated.version).toMatchObject({revision:2,baseMinor:'500000'});
   expect((await auth(req().put(router+'/countries/KZ')).send(body).expect(200)).body).toEqual(updated);
   expect((await auth(req().get(oldRouter+'/stages/'+intStage),admin).expect(200)).body.stage.effective.id).toBe(override.operationId);
   expect(await db.auditLog.count({where:{entity:'EntryFeeTariff',userId:partner}})).toBe(1);
 });
 let ownStageBody:ReturnType<typeof stageBody>,ownStageReceipt:any;
 it('writes and replays exact stage override, joins immutable provenance and handles stage inheritance',async()=>{
   ownStageBody=stageBody({enabled:false,baseMinor:'0',additionalClassMinor:'0'});
   ownStageReceipt=(await auth(req().put(router+'/stages/'+stage)).send(ownStageBody).expect(200)).body;
   expect(ownStageReceipt.version).toMatchObject({enabled:false,stageId:stage,countryCode:'KZ'});
   const view=(await auth(req().get(router+'/stages/'+stage)).expect(200)).body;
   expect(view.stage.override.id).toBe(ownStageBody.operationId);expect(view.history.items.map((row:any)=>row.id)).toEqual([ownStageBody.operationId]);
   const {baseMinor:_baseMinor,additionalClassMinor:_additionalClassMinor,enabled:_enabled,...other}=ownStageBody;
   const inherit={...other,operationId:randomUUID(),expectedCurrentVersionId:ownStageBody.operationId,mode:'INHERIT'};
   await auth(req().put(router+'/stages/'+stage)).send(inherit).expect(200);
   expect((await auth(req().get(router+'/stages/'+stage)).expect(200)).body.stage.override).toBeNull();
   expect((await auth(req().put(router+'/stages/'+stage)).send(ownStageBody).expect(200)).body).toEqual(ownStageReceipt);
   expect((await auth(req().get(router+'/stages/'+stage)).expect(200)).body.stage.override).toBeNull();
 });
 it('isolates malformed historical cross-series stage provenance instead of exposing or replacing it',async()=>{
   const migrated='tariff-historical-stage';
   await db.stage.create({data:{id:migrated,seasonId:international,stageNumber:2,name:migrated,hostCountryCode:'KZ',date:new Date('2196-06-02T12:00:00Z'),status:'DRAFT'}});
   const old=stageBody({expectedSeriesCode:'INT',expectedSeasonId:international});
   await auth(req().put(oldRouter+'/stages/'+migrated),admin).send(old).expect(200);
   // Deliberately corrupt a disposable fixture using raw SQL (not a supported
   // product operation). Same host alone must not expose old INT tariff data.
   await db.$executeRaw`UPDATE "Stage" SET "seasonId"=${national} WHERE id=${migrated}`;
   await auth(req().get(router+'/stages/'+migrated)).expect(409);
   await auth(req().put(router+'/stages/'+migrated)).send(stageBody({expectedCurrentVersionId:old.operationId})).expect(409);
   expect((await db.stageEntryFeeTariffCurrent.findUniqueOrThrow({where:{stageId:migrated}})).versionId).toBe(old.operationId);
   await db.$executeRaw`UPDATE "Stage" SET "seasonId"=${international} WHERE id=${migrated}`;
   const {baseMinor:_baseMinor,additionalClassMinor:_additionalClassMinor,enabled:_enabled,...rest}=old;
   await auth(req().put(oldRouter+'/stages/'+migrated),admin).send({...rest,mode:'INHERIT',operationId:randomUUID(),expectedCurrentVersionId:old.operationId}).expect(200);
   await db.$executeRaw`UPDATE "Stage" SET "seasonId"=${national} WHERE id=${migrated}`;
   expect((await auth(req().get(router+'/stages/'+migrated)).expect(200)).body.history.items).toEqual([]);
   const local=stageBody();
   await auth(req().put(router+'/stages/'+migrated)).send(local).expect(200);
   expect((await auth(req().get(router+'/stages/'+migrated)).expect(200)).body.history.items.map((row:any)=>row.id)).toEqual([local.operationId]);
 });
 it('serializes competing real partner requests with the same expected revision',async()=>{
   const current=await db.countryEntryFeeTariffCurrent.findUniqueOrThrow({where:{countryCode:'KZ'}});
   const before=await counts();
   const requests=['1','2'].map(baseMinor=>auth(req().put(router+'/countries/KZ')).send(countryBody({expectedCurrentVersionId:current.versionId,baseMinor})));
   const responses=await Promise.all(requests);expect(responses.map(r=>r.status).sort((a,b)=>a-b)).toEqual([200,409]);
   const now=await counts();expect(now).toEqual({...before,operations:before.operations+1,countryVersions:before.countryVersions+1});
 });
 it('blocks concurrent host/series/current predicate changes, never changes price or grants on lock conflict',async()=>{
   const before=await counts(),current=await db.countryEntryFeeTariffCurrent.findUniqueOrThrow({where:{countryCode:'KZ'}});
   let unlock!:()=>void,locked!:()=>void;
   const entered=new Promise<void>(r=>locked=r),releaseTx=new Promise<void>(r=>unlock=r);
   const competing=db.$transaction(async tx=>{await tx.$executeRaw`UPDATE "Stage" SET name=name WHERE id=${intStage}`;locked();await releaseTx;});
   await entered;
   try{await auth(req().put(router+'/countries/KZ')).send(countryBody({expectedCurrentVersionId:current.versionId})).expect(409);}
   finally{unlock();await competing;}
   expect(await counts()).toEqual(before);
   expect((await db.countryEntryFeeTariffCurrent.findUniqueOrThrow({where:{countryCode:'KZ'}})).versionId).toBe(current.versionId);
 });
 it('revoke denies historic replay and new writes even after fresh login; no fee or registration activation',async()=>{
   const before=await counts();
   const {calendarOperationId,calendarReceiptDigest,draftRevision,policyDigest}=grant;
   await writeCountryPartnerAdminAuthority(db,centralCredential(),partner,{kind:'REVOKED_COUNTRY_ADMIN',operationId:randomUUID(),expectedGeneration:grant.generation,previousOperationId:grant.operationId,previousReceiptDigest:grant.receiptDigest,calendarOperationId,calendarReceiptDigest,draftRevision,policyDigest});
   await auth(req().get(router+'/countries')).expect(401);await login(partner);
   await auth(req().put(router+'/stages/'+stage)).send(ownStageBody).expect(403);
   await auth(req().get(router+'/countries')).expect(403);
   expect(await counts()).toEqual(before);expect(before.fees).toBe(0);expect(before.registrations).toBe(0);
 });
});
