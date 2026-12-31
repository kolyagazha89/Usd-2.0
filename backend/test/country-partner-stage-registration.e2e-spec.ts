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
import {RegionalStaffActiveReadController} from '../src/competition-contexts/regional-staff-active-read.controller';
import {RegionalStaffActivationHoldController} from '../src/competition-contexts/regional-staff-activation-hold.controller';
import {CountryPartnerCalendarPublicationController} from '../src/competition-contexts/country-partner-calendar-publication.controller';
import {PublicCalendarV1Controller} from '../src/competition-contexts/public-calendar-v1.controller';
import {COUNTRY_ZONE_POLICY_GATE,COUNTRY_ZONE_POLICY_VALUE,COUNTRY_ZONE_POLICY_SHA,COUNTRY_CALENDAR_PUBLICATION_GATE,COUNTRY_CALENDAR_PUBLICATION_VALUE,COUNTRY_CALENDAR_PUBLICATION_SHA} from '../src/competition-contexts/country-partner-calendar-zone-policy';
import {CountryPartnerStagesController} from '../src/competition-contexts/country-partner-stages.controller';
import {COUNTRY_PARTNER_ADMIN_GATE,COUNTRY_PARTNER_ADMIN_GATE_VALUE,COUNTRY_PARTNER_ADMIN_RELEASE_SHA} from '../src/competition-contexts/country-partner-admin-authority';
import {PartnerEventDraftController} from '../src/competition-contexts/partner-event-draft.controller';
import {CompetitionContextsController} from '../src/competition-contexts/competition-contexts.controller';
import {CompetitionContextsService} from '../src/competition-contexts/competition-contexts.service';
import {EntryFeeAdminController} from '../src/entry-fees/entry-fee-admin.controller';
import {EntryFeeAdminService} from '../src/entry-fees/entry-fee-admin.service';
import {ResultsController} from '../src/results/results.controller';
import {ResultsService} from '../src/results/results.service';
import {ResultDeletionService} from '../src/results/result-deletion.service';
import {BassRaceTextImportService} from '../src/results/bassrace-text-import.service';
import {AdminDeletionService} from '../src/admin-deletion/admin-deletion.service';
import {RecordsService} from '../src/records/records.service';
import {ResultsRankingService} from '../src/results/results-ranking.service';
import {MediaService} from '../src/media/media.service';
import {REGIONAL_STAFF_READ_GATE,REGIONAL_STAFF_READ_GATE_VALUE,REGIONAL_STAFF_READ_RELEASE} from '../src/competition-contexts/regional-staff-active-read';
import {REGIONAL_STAFF_HOLD_GATE,REGIONAL_STAFF_HOLD_GATE_VALUE} from '../src/competition-contexts/regional-staff-activation-hold';
import {regionalStaffPolicyDigest} from '../src/common/regional-staff-activation';
import {PARTNER_EVENT_DRAFT_GATE,PARTNER_EVENT_DRAFT_GATE_VALUE,PARTNER_EVENT_DRAFT_RELEASE_SHA} from '../src/competition-contexts/partner-event-draft';
import type {AuthenticatedRequest} from '../src/auth/authenticated-request';

jest.setTimeout(30000);
const suite=process.env.USD_COUNTRY_STAGE_REGISTRATION_TEST==='1'?describe:describe.skip;
suite('country partner stage registration actual HTTP / auth / PG18',()=>{
 let db:PrismaService,app:INestApplication,jwt:JwtService,deletion:AdminDeletionService;
 const admin='proposal-admin',admin2='proposal-admin2',a='proposal-partner-a',b='proposal-partner-b',judge='proposal-judge',outsider='proposal-outsider',kz='proposal-partner-kz';
 const season='proposal-season-by',foreign='proposal-season-kz',intSeason='proposal-season-int',stage='proposal-stage-by';
 const revA=randomUUID(),revB=randomUUID(),revJudge=randomUUID(),revKz=randomUUID(),password='Fixture-password-2027!',release='e'.repeat(40),tokens:Record<string,string>={};
 const previousCwd=process.cwd();let metadataDir:string|undefined;
 const gateKeys=[REGIONAL_STAFF_READ_GATE,REGIONAL_STAFF_READ_RELEASE,REGIONAL_STAFF_HOLD_GATE,PARTNER_EVENT_DRAFT_GATE,PARTNER_EVENT_DRAFT_RELEASE_SHA,COUNTRY_PARTNER_ADMIN_GATE,COUNTRY_PARTNER_ADMIN_RELEASE_SHA,'USD_FOREIGN_SEASON_DRAFT_RELEASE',COUNTRY_ZONE_POLICY_GATE,COUNTRY_ZONE_POLICY_SHA,COUNTRY_CALENDAR_PUBLICATION_GATE,COUNTRY_CALENDAR_PUBLICATION_SHA,'USD_PUBLIC_CALENDAR_RELEASE','USD_PUBLIC_CALENDAR_SERIES_CODES','USD_COUNTRY_STAGE_REGISTRATION','USD_COUNTRY_STAGE_REGISTRATION_RELEASE_SHA'] as const,oldEnv=Object.fromEntries(gateKeys.map(k=>[k,process.env[k]]));
 const path=(id:string)=>`/competition-contexts/admin/regional-staff/users/${id}/national-stage-admin-authority`,calendarPath=(id:string)=>`/competition-contexts/admin/regional-staff/users/${id}/calendar-authority`,holdPath=(id:string)=>`/competition-contexts/admin/regional-staff/users/${id}/activation-hold`,stages='/competition-contexts/partner/stages';
 const req=()=>request(app.getHttpServer());const auth=(r:request.Test,id=admin)=>r.set('Authorization','Bearer '+tokens[id]);
 const login=async(id:string)=>{const response=await req().post('/auth/login').send({email:id+'@example.invalid',password}).expect(201);tokens[id]=response.body.accessToken;return response.body;};
 const grantInput=async(id:string)=>{const {body}=await auth(req().get(path(id))).expect(200);expect(body.status).toBe('NONE');expect(body.preparation).not.toBeNull();const {calendarOperationId,calendarReceiptDigest,draftRevision,policyDigest}=body.preparation;return {kind:'ACTIVE_COUNTRY_ADMIN',operationId:randomUUID(),expectedGeneration:0,previousOperationId:null,previousReceiptDigest:null,calendarOperationId,calendarReceiptDigest,draftRevision,policyDigest};};
 const calendarActivate=async(id:string,role:'PARTNER'|'JUDGE',stageId:string|null,rev:string,countryCode='BY',seriesCode='USD_BY')=>{
  await auth(req().post(holdPath(id))).send({kind:'PREPARED_HOLD',operationId:randomUUID(),expectedGeneration:0,previousOperationId:null,previousReceiptDigest:null,role,countryCode,seriesCode,stageId,draftRevision:rev,policyDigest:regionalStaffPolicyDigest(role,stageId)}).expect(200);
  const {body}=await auth(req().get(calendarPath(id))).expect(200);const {holdOperationId,holdReceiptDigest,draftRevision,readPolicyDigest}=body.preparation;
  await auth(req().post(calendarPath(id))).send({kind:'ACTIVE_READ_ONLY',operationId:randomUUID(),expectedGeneration:0,previousOperationId:null,previousReceiptDigest:null,holdOperationId,holdReceiptDigest,draftRevision,readPolicyDigest}).expect(200);await login(id);
 };
 const createInput=(name='Synthetic event')=>({operationId:randomUUID(),seasonId:season,name,city:'Synthetic city',calendarDate:'2091-06-01'});
 const counts=async()=>({countryAuthorities:await db.countryPartnerAdminAuthority.count(),stageOperations:await db.countryPartnerStageOperation.count(),calendarPublications:await db.countryPartnerStageCalendarPublication.count(),zonePolicies:await db.countryPartnerCalendarZonePolicy.count(),proposals:(await db.$queryRaw<{count:number}[]>`SELECT count(*)::int AS count FROM "PartnerEventDraftProposal"`)[0].count,operations:(await db.$queryRaw<{count:number}[]>`SELECT count(*)::int AS count FROM "PartnerEventDraftOperation"`)[0].count,authority:(await db.$queryRaw<{count:number}[]>`SELECT count(*)::int AS count FROM "PartnerEventDraftAuthority"`)[0].count,stage:await db.stage.count(),roles:await db.role.count(),seriesGrants:await db.userSeriesRoleGrant.count(),stageGrants:await db.userStageRoleGrant.count(),fees:await db.entryFeeParticipationCycle.count()});
 const adminRequest={user:{sub:admin2,role:'ADMIN',sportAuthorityMode:'LEGACY_RU'},ip:'isolated-proposal-fixture'} as AuthenticatedRequest;
 beforeAll(async()=>{
  const url=new URL(process.env.DATABASE_URL??'postgresql://invalid');if(!['postgresql:','postgres:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)||url.pathname!=='/usd_country_stage_registration'||url.search||url.hash||process.env.USD_VENUE_LAN_MODE==='true')throw Error('Use an empty disposable central loopback database');
  db=new PrismaService();const [server]=await db.$queryRaw<{database:string;version:number}[]>`SELECT current_database() AS database,current_setting('server_version_num')::int AS version`;if(server.database!=='usd_country_stage_registration'||server.version<180000||server.version>=190000||await db.user.count()||await db.stage.count()||await db.season.count()||await db.country.count({where:{code:'BY'}})||(await counts()).proposals||await db.countryPartnerStageCalendarPublication.count()||await db.countryPartnerCalendarZonePolicy.count())throw Error('Verified dedicated empty PostgreSQL 18 database required');
  metadataDir=mkdtempSync(join(tmpdir(),'usd-partner-event-release-'));writeFileSync(join(metadataDir,'usd-release.json'),JSON.stringify({revision:release}));process.chdir(metadataDir);
  process.env[REGIONAL_STAFF_READ_GATE]=REGIONAL_STAFF_READ_GATE_VALUE;process.env[REGIONAL_STAFF_READ_RELEASE]=release;process.env[REGIONAL_STAFF_HOLD_GATE]=REGIONAL_STAFF_HOLD_GATE_VALUE;process.env[PARTNER_EVENT_DRAFT_GATE]=PARTNER_EVENT_DRAFT_GATE_VALUE;process.env[PARTNER_EVENT_DRAFT_RELEASE_SHA]=release;process.env[COUNTRY_PARTNER_ADMIN_RELEASE_SHA]=release;process.env[COUNTRY_PARTNER_ADMIN_GATE]=COUNTRY_PARTNER_ADMIN_GATE_VALUE;process.env.USD_FOREIGN_SEASON_DRAFT_RELEASE='POST_CONTRACT_ROLLBACK_RETIRED_V1';process.env[COUNTRY_ZONE_POLICY_SHA]=release;process.env[COUNTRY_CALENDAR_PUBLICATION_SHA]=release;delete process.env[COUNTRY_ZONE_POLICY_GATE];delete process.env[COUNTRY_CALENDAR_PUBLICATION_GATE];delete process.env.USD_PUBLIC_CALENDAR_RELEASE;delete process.env.USD_PUBLIC_CALENDAR_SERIES_CODES;
  await db.country.create({data:{code:'BY',name:'Synthetic BY',currencyCode:'BYN',isEnabled:true}});await db.competitionSeries.create({data:{code:'USD_BY',countryCode:'BY',name:'Synthetic BY',kind:'NATIONAL',isEnabled:true}});await db.country.update({where:{code:'KZ'},data:{isEnabled:true}});await db.competitionSeries.update({where:{code:'KZ'},data:{isEnabled:true}});
  for(const [id,seriesCode,year,status,isActive] of [[season,'USD_BY',2091,'ACTIVE',true],[foreign,'KZ',2092,'ACTIVE',true],[intSeason,'INT',2093,'ACTIVE',true],['proposal-season-draft','USD_BY',2094,'DRAFT',false]] as const)await db.season.create({data:{id,seriesCode,year,name:id,status,isActive}});
  await db.stage.create({data:{id:stage,seasonId:season,name:'Synthetic published stage',stageNumber:1,date:new Date('2091-02-01T12:00:00Z'),status:'PUBLISHED',hostCountryCode:'BY'}});
  const passwordHash=await bcrypt.hash(password,4);for(const id of [admin,admin2,a,b,judge,outsider,kz])await db.user.create({data:{id,email:id+'@example.invalid',passwordHash,role:[admin,admin2].includes(id)?'ADMIN':'PARTICIPANT',emailVerifiedAt:new Date()}});
  for(const [userId,role,stageId,revision] of [[a,'PARTNER',null,revA],[b,'PARTNER',null,revB],[judge,'JUDGE',stage,revJudge]] as const)await db.regionalStaffAssignmentDraft.create({data:{userId,role,countryCode:'BY',seriesCode:'USD_BY',stageId,revision}});
  await db.regionalStaffAssignmentDraft.create({data:{userId:kz,role:'PARTNER',countryCode:'KZ',seriesCode:'KZ',stageId:null,revision:revKz}});
  jwt=new JwtService({secret:'disposable-partner-event-fixture-secret'});const authService=new AuthService(db,jwt,{} as never),never=()=>{throw Error('unauthorized handler was invoked');};
  deletion=new AdminDeletionService(db,new RecordsService(db),new ResultsRankingService(db),new MediaService(db));
  const mod=await Test.createTestingModule({controllers:[CountryPartnerCalendarPublicationController,PublicCalendarV1Controller,CountryPartnerStagesController,PartnerEventDraftController,RegionalStaffActiveReadController,RegionalStaffActivationHoldController,AuthController,CompetitionContextsController,EntryFeeAdminController,ResultsController],providers:[{provide:PrismaService,useValue:db},{provide:AuthService,useValue:authService},{provide:CompetitionContextsService,useValue:{adminCatalog:never,createScopedStageDraft:never}},{provide:EntryFeeAdminService,useValue:{countries:never}},{provide:ResultsService,useValue:{findByStageAdmin:never,create:never}},{provide:ResultDeletionService,useValue:{}},{provide:BassRaceTextImportService,useValue:{preview:never}}]}).compile();
  app=mod.createNestApplication();const reflector=mod.get(Reflector);app.useGlobalGuards(new JwtAuthGuard(jwt,reflector,db),new RolesGuard(reflector,db));app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));await app.init();await app.listen(0,'127.0.0.1');
  for(const id of [admin,admin2,a,b,judge,outsider,kz])await login(id);
 });
 afterAll(async()=>{for(const k of gateKeys){if(oldEnv[k]===undefined)delete process.env[k];else process.env[k]=oldEnv[k];}if(app)await app.close();else if(db)await db.$disconnect();process.chdir(previousCwd);if(metadataDir)rmSync(metadataDir,{recursive:true,force:true});});


 const policyPath=(country='BY')=>'/competition-contexts/admin/countries/'+country+'/partner-calendar-zone-policy';
 const publishPath=(id:string)=>stages+'/'+id+'/calendar-publication';
 const publicPath='/competition-contexts/public/calendar-v1/stages?seriesCode=USD_BY&seasonId='+season;
 const zoneInput=(zones:string[],expectedRevision:string|null=null,expectedReceiptDigest:string|null=null)=>({operationId:randomUUID(),expectedRevision,expectedReceiptDigest,zones});
 const publishInput=(target:any,policy:any)=>({operationId:randomUUID(),expectedRevision:target.revision,zonePolicyRevision:policy.revision,timeZone:'Europe/Minsk',localTime:'10:00',startsAt:target.calendarDate+'T10:00:00+03:00'});
 let policy:any,draft:any,published:any,publishBody:any;
 it('central country policy is explicit, versioned and independent of a direct stage; no partner may administer it',async()=>{
  for(const [actor,role,stageId,revision,countryCode,seriesCode] of [[a,'PARTNER',null,revA,'BY','USD_BY'],[b,'PARTNER',null,revB,'BY','USD_BY'],[kz,'PARTNER',null,revKz,'KZ','KZ']] as const){
   await calendarActivate(actor,role,stageId,revision,countryCode,seriesCode);await auth(req().post(path(actor))).send(await grantInput(actor)).expect(200);await login(actor);
  }
  const [index]=await db.$queryRaw<{present:boolean}[]>`SELECT to_regclass('public."Season_year_key"') IS NOT NULL AS present`;
  if(index.present)await db.$executeRawUnsafe('DROP INDEX public."Season_year_key"');
  draft=(await auth(req().post(stages),a).send(createInput('Calendar only')).expect(200)).body;
  expect((await auth(req().get(publishPath(draft.id)),a).expect(200)).body).toMatchObject({publishAuthorized:false,blocker:'RELEASE_DISABLED',calendarOnly:true,registrationAuthorized:false});
  const first=zoneInput(['Europe/Minsk','Europe/Berlin']);
  await auth(req().post(policyPath())).send(first).expect(503);
  process.env[COUNTRY_ZONE_POLICY_GATE]=COUNTRY_ZONE_POLICY_VALUE;
  await auth(req().post(policyPath()),a).send(first).expect(403);
  await auth(req().post(policyPath('RU'))).send(first).expect(400);
  await auth(req().post(policyPath())).send(zoneInput(['Europe/NoSuchCity'])).expect(400);
  await auth(req().post(policyPath())).send(zoneInput(['Europe/Minsk','Europe/Minsk'])).expect(400);
  await auth(req().post(policyPath())).send({...first,seriesCode:'INT'}).expect(400);
  policy=(await auth(req().post(policyPath())).send(first).expect(200)).body;
  expect(policy).toMatchObject({countryCode:'BY',seriesCode:'USD_BY',revision:first.operationId,zones:['Europe/Berlin','Europe/Minsk'],generation:1,replayed:false});
  expect((await auth(req().post(policyPath())).send(first).expect(200)).body.replayed).toBe(true);
  await auth(req().post(policyPath())).send(zoneInput(['Europe/Minsk','UTC'])).expect(409);
  expect((await auth(req().get(policyPath('KZ'))).expect(200)).body.zones).toEqual([]);
  await auth(req().post(publishPath(draft.id)),a).send(publishInput(draft,policy)).expect(503);
 });
 it('direct publication explicitly validates the civil minute and exact policy, never opens registration or public gate',async()=>{
  process.env[COUNTRY_CALENDAR_PUBLICATION_GATE]=COUNTRY_CALENDAR_PUBLICATION_VALUE;
  const old=process.env[COUNTRY_CALENDAR_PUBLICATION_SHA];process.env[COUNTRY_CALENDAR_PUBLICATION_SHA]='f'.repeat(40);
  try{await auth(req().post(publishPath(draft.id)),a).send(publishInput(draft,policy)).expect(503);}finally{process.env[COUNTRY_CALENDAR_PUBLICATION_SHA]=old;}
  const ready=(await auth(req().get(publishPath(draft.id)),b).expect(200)).body;
  expect(ready).toMatchObject({publishAuthorized:true,zonePolicyRevision:policy.revision,zones:['Europe/Berlin','Europe/Minsk'],calendarOnly:true});
  await auth(req().get(publishPath(draft.id)),kz).expect(404);
  publishBody=publishInput(draft,policy);
  const {expectedRevision,zonePolicyRevision,timeZone,localTime}=publishBody,optionBody={expectedRevision,zonePolicyRevision,timeZone,localTime};
  await auth(req().post(publishPath(draft.id)+'/options'),kz).send(optionBody).expect(404);
  const options=(await auth(req().post(publishPath(draft.id)+'/options'),b).send(optionBody).expect(200)).body;
  expect(options).toMatchObject({stageId:draft.id,revision:draft.revision,zonePolicyRevision:policy.revision,timeZone:'Europe/Minsk',calendarDate:draft.calendarDate,localTime:'10:00',options:[{startsAt:publishBody.startsAt,utcInstant:draft.calendarDate+'T07:00:00.000Z',utcOffsetSeconds:10800}],calendarOnly:true,registrationAuthorized:false});
  // Approved synthetic Berlin zone gives complete server-derived gap/fold
  // candidates in both independent tzdb implementations, without WebKit.
  const lastSunday=(month:number)=>{const d=new Date(Date.UTC(2091,month+1,0));d.setUTCDate(d.getUTCDate()-d.getUTCDay());return d.toISOString().slice(0,10);};
  for(const [name,day,count] of [['DST gap',lastSunday(2),0],['DST fold',lastSunday(9),2]] as const){
   const dst=(await auth(req().post(stages),b).send({...createInput(name),calendarDate:day}).expect(200)).body;
   const candidate=(await auth(req().post(publishPath(dst.id)+'/options'),b).send({expectedRevision:dst.revision,zonePolicyRevision:policy.revision,timeZone:'Europe/Berlin',localTime:'02:30'}).expect(200)).body;
   expect(candidate.options).toHaveLength(count);
   if(count===2)expect(candidate.options.map((x:any)=>x.utcOffsetSeconds)).toEqual([7200,3600]);
  }


  await auth(req().post(publishPath(draft.id)),kz).send(publishBody).expect(404);
  await auth(req().post(publishPath(draft.id)),a).send({...publishBody,timeZone:'UTC'}).expect(409);
  await auth(req().post(publishPath(draft.id)),a).send({...publishBody,zonePolicyRevision:randomUUID()}).expect(409);
  await auth(req().post(publishPath(draft.id)),a).send({...publishBody,startsAt:draft.calendarDate+'T10:00:00+05:00'}).expect(400);
  await auth(req().post(publishPath(draft.id)),a).send({...publishBody,registrationOpen:true}).expect(400);
  const before=await counts();
  published=(await auth(req().post(publishPath(draft.id)),a).send(publishBody).expect(200)).body;
  expect(published).toMatchObject({stageId:draft.id,status:'PUBLISHED',operationId:publishBody.operationId,calendarDate:draft.calendarDate,localTime:'10:00',timeZone:'Europe/Minsk',startsAt:draft.calendarDate+'T07:00:00.000Z',registrationOpen:false,registrationAuthorized:false,financialAuthority:false,resultsAuthorized:false,replayed:false});
  expect((await auth(req().post(publishPath(draft.id)),a).send(publishBody).expect(200)).body.replayed).toBe(true);
  await auth(req().post(publishPath(draft.id)),b).send({...publishBody,operationId:randomUUID()}).expect(409);
  const actual=await db.stage.findUnique({where:{id:draft.id}});expect(actual).toMatchObject({status:'PUBLISHED',hostCountryCode:'BY',registrationOpen:false,registrationStartsAt:null,registrationEndsAt:null,resultsPublishedAt:null,startTimeMsk:null,eventTimeZone:'Europe/Minsk',startsAt:new Date(draft.calendarDate+'T07:00:00.000Z'),rulesSnapshot:null});
  const after=await counts();expect(after.calendarPublications).toBe(before.calendarPublications+1);expect(after.stage).toBe(before.stage);expect(after.stageOperations).toBe(before.stageOperations);expect(after.fees).toBe(before.fees);expect(after.proposals).toBe(before.proposals);
  expect(await db.registration.count({where:{stageId:draft.id}})).toBe(0);
  expect(await db.stageClass.count({where:{stageId:draft.id}})).toBe(0);
  expect(await db.result.count({where:{registration:{stageId:draft.id}}})).toBe(0);
  await req().get(publicPath).expect(404);
  process.env.USD_PUBLIC_CALENDAR_RELEASE='ISOLATED_PUBLIC_CALENDAR_READ_V1';process.env.USD_PUBLIC_CALENDAR_SERIES_CODES='USD_BY';
  const visible=(await req().get(publicPath).expect(200)).body;
  expect(visible.registrationAuthorized).toBe(false);expect(visible.publicActivationAuthorized).toBe(false);
  const actualPublic=visible.items.find((s:any)=>s.id===draft.id);
  expect(actualPublic).toMatchObject({id:draft.id,schedule:{status:'ZONED',timeZone:'Europe/Minsk',localTime:'10:00',startsAt:published.startsAt,utcOffsetSeconds:10800}});
  expect(actualPublic).not.toHaveProperty('registrationOpen');expect(actualPublic).not.toHaveProperty('rulesSnapshot');
  await req().get('/competition-contexts/public/calendar-v1/stages?seriesCode=KZ&seasonId='+foreign).expect(404);
  await auth(req().patch(stages+'/'+draft.id),a).send({operationId:randomUUID(),expectedRevision:published.revision,name:'After publication',city:null,calendarDate:draft.calendarDate}).expect(409);
  // Even an older application/rollback image reverting status and exact stamp
  // cannot make the now published stage a never-published draft again.
  await db.$executeRaw`UPDATE "Stage" SET status='DRAFT',"eventTimeZone"=NULL,"startsAt"=NULL,"updatedAt"=${draft.revision}::timestamptz WHERE id=${draft.id}`;
  try{
   expect((await auth(req().get(stages+'/'+draft.id),b).expect(200)).body.editable).toBe(false);
   await auth(req().patch(stages+'/'+draft.id),b).send({operationId:randomUUID(),expectedRevision:draft.revision,name:'Reverted but historically published',city:null,calendarDate:draft.calendarDate}).expect(409);
   await expect(db.$executeRaw`INSERT INTO "CountryPartnerStageOperation" ("operationId","stageId","actorId","grantOperationId","grantReceiptDigest","seasonId","countryCode","seriesCode","stageNumber",generation,kind,"previousRevision","previousReceiptDigest",revision,name,city,"calendarDate","requestDigest","receiptDigest") SELECT ${randomUUID()}::uuid,"stageId","actorId","grantOperationId","grantReceiptDigest","seasonId","countryCode","seriesCode","stageNumber",generation+1,'EDIT',revision,"receiptDigest",revision+interval '1 millisecond','Attempted revived draft',city,"calendarDate","requestDigest","receiptDigest" FROM "CountryPartnerStageOperation" WHERE "stageId"=${draft.id} ORDER BY generation DESC LIMIT 1`).rejects.toThrow('published calendar stage');
  }finally{await db.$executeRaw`UPDATE "Stage" SET status='PUBLISHED',"eventTimeZone"=${published.timeZone},"startsAt"=${published.startsAt}::timestamptz,"updatedAt"=${published.revision}::timestamptz WHERE id=${draft.id}`;}

 });
 it('concurrent publication, audit rollback and immutable receipt remain exact',async()=>{
  const newDraft=(await auth(req().post(stages),b).send(createInput('Concurrent calendar')).expect(200)).body;
  const one=publishInput(newDraft,policy),two={...one,operationId:randomUUID()};
  const result=await Promise.all([auth(req().post(publishPath(newDraft.id)),a).send(one),auth(req().post(publishPath(newDraft.id)),b).send(two)]);
  expect(result.map(r=>r.status).sort((a,b)=>a-b)).toEqual([200,409]);
  await expect(db.$executeRaw`UPDATE "CountryPartnerStageCalendarPublication" SET name='Illegal' WHERE "stageId"=${newDraft.id}`).rejects.toThrow();
  await expect(db.$executeRaw`UPDATE "CountryPartnerCalendarZonePolicy" SET zones=ARRAY['UTC'] WHERE "operationId"=${policy.revision}::uuid`).rejects.toThrow();
  const rollbackDraft=(await auth(req().post(stages),b).send(createInput('Rollback calendar')).expect(200)).body;
  const before=await counts();
  await db.$executeRawUnsafe(`CREATE FUNCTION fixture_country_publish_audit_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action='COUNTRY_PARTNER_CALENDAR_PUBLISHED' THEN RAISE EXCEPTION 'fixture rollback'; END IF; RETURN NEW; END $$`);
  await db.$executeRawUnsafe('CREATE TRIGGER fixture_country_publish_audit_failure BEFORE INSERT ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION fixture_country_publish_audit_failure()');
  try{await auth(req().post(publishPath(rollbackDraft.id)),b).send(publishInput(rollbackDraft,policy)).expect(500);expect(await counts()).toEqual(before);expect(await db.stage.findUnique({where:{id:rollbackDraft.id}})).toMatchObject({status:'DRAFT',eventTimeZone:null,startsAt:null});}finally{await db.$executeRawUnsafe('DROP TRIGGER fixture_country_publish_audit_failure ON "AuditLog"');await db.$executeRawUnsafe('DROP FUNCTION fixture_country_publish_audit_failure()');}
 });
 it('opens and closes exact stage with approved rules, immutable classes and no online payment',async()=>{
  const setup=(id:string)=>stages+'/'+id+'/registration-setup',target=(await auth(req().post(stages),a).send(createInput('Registration operation')).expect(200)).body;
  const pub=(await auth(req().post(publishPath(target.id)),a).send(publishInput(target,policy)).expect(200)).body;
  const d=await db.direction.create({data:{name:'Synthetic direction'}}),c=await db.class.create({data:{name:'Synthetic class',code:'REG_SETUP_TEST',directionId:d.id}});
  const body={operationId:randomUUID(),expectedRevision:pub.revision,action:'OPEN',classes:[{classId:c.id,participantLimit:12}],registrationStartsAt:'2091-05-01T00:00:00.000Z',registrationEndsAt:'2091-06-01T00:00:00.000Z'};
  expect((await auth(req().get(setup(target.id)),a).expect(200)).body).toMatchObject({status:'UNCONFIGURED',canOpen:false});
  await auth(req().post(setup(target.id)),a).send(body).expect(503);
  await expect(db.$executeRaw`UPDATE "Stage" SET "registrationOpen"=true WHERE id=${target.id}`).rejects.toThrow();
  await expect(db.stageClass.create({data:{stageId:target.id,classId:c.id}})).rejects.toThrow();
  process.env.USD_COUNTRY_STAGE_REGISTRATION='country-stage-registration-v1';process.env.USD_COUNTRY_STAGE_REGISTRATION_RELEASE_SHA=release;
  await auth(req().post(setup(target.id)),a).send(body).expect(409);
  await auth(req().post(setup(target.id)),kz).send(body).expect(404);
  const targetId='legal-document-officialProtocolConsent-fixture',legal={legalApproved:true,legalVersion:'fixture-v1',ipName:'Synthetic owner',privacyText:'Synthetic privacy',consentText:'Synthetic consent',termsText:'Synthetic terms',documents:{officialProtocolConsent:{targetId,url:'/synthetic.docx'}}};
  await db.siteSettings.upsert({where:{id:'default'},create:{id:'default',branding:{},homepage:{},stream:{},liveResults:{},navigation:{},contacts:{email:'test@example.invalid'},social:{},seo:{},legal,footer:{},registration:{rulesDocument:{published:{id:'fixture-rules',blocks:[{type:'text',text:'Synthetic rules'}]}}}},update:{legal,contacts:{email:'test@example.invalid'},registration:{rulesDocument:{published:{id:'fixture-rules',blocks:[{type:'text',text:'Synthetic rules'}]}}}}});
  writeFileSync(join(metadataDir!,'usd-national-intake-preview-policy.json'),JSON.stringify({releaseRevision:release,countries:[{countryCode:'BY',seriesCode:'USD_BY',legalVersion:'fixture-v1',protocolVersion:'fixture-v1@'+targetId,rulesRevision:'fixture-rules',legalEvidenceDigest:'a'.repeat(64)}]}));
  const open=(await auth(req().post(setup(target.id)),a).send(body).expect(200)).body;expect(open).toMatchObject({status:'OPEN',onlinePayment:false,replayed:false});
  expect((await auth(req().post(setup(target.id)),a).send(body).expect(200)).body.replayed).toBe(true);
  expect(await db.stage.findUnique({where:{id:target.id}})).toMatchObject({registrationOpen:true,rulesSnapshot:{revisionId:'fixture-rules'}});
  expect(await db.stageClass.findMany({where:{stageId:target.id}})).toMatchObject([{classId:c.id,participantLimit:12}]);
  expect((await auth(req().get(publishPath(target.id)),a).expect(200)).body.blocker).toBe('ALREADY_PUBLISHED');
  await expect(db.stageClass.updateMany({where:{stageId:target.id},data:{participantLimit:99}})).rejects.toThrow();
  await expect(db.$executeRaw`UPDATE "Stage" SET "registrationOpen"=false WHERE id=${target.id}`).rejects.toThrow();
  const closeBody={operationId:randomUUID(),expectedRevision:open.revision,action:'CLOSE'};
  const close=(await auth(req().post(setup(target.id)),b).send(closeBody).expect(200)).body;expect(close).toMatchObject({status:'CLOSE',replayed:false});
  expect((await auth(req().post(setup(target.id)),b).send(closeBody).expect(200)).body.replayed).toBe(true);
  await auth(req().post(setup(target.id)),a).send({...body,operationId:randomUUID(),expectedRevision:close.revision}).expect(409);
  await expect(db.$executeRaw`UPDATE "Stage" SET "registrationOpen"=true WHERE id=${target.id}`).rejects.toThrow();
  expect(await db.stage.findUnique({where:{id:target.id}})).toMatchObject({registrationOpen:false,rulesSnapshot:{revisionId:'fixture-rules'}});
  expect(await db.stageClass.count({where:{stageId:target.id}})).toBe(1);
 });
 it('country policy revocation disables new publication, preserves the existing calendar and confirmed actor erasure anonymizes immutable history',async()=>{
  const old=policy;
  policy=(await auth(req().post(policyPath())).send(zoneInput([],old.revision,old.receiptDigest)).expect(200)).body;
  const newDraft=(await auth(req().post(stages),b).send(createInput('No policy')).expect(200)).body;
  expect((await auth(req().get(publishPath(newDraft.id)),b).expect(200)).body).toMatchObject({publishAuthorized:false,blocker:'COUNTRY_ZONE_POLICY_UNAVAILABLE'});
  await auth(req().post(publishPath(newDraft.id)),b).send(publishInput(newDraft,policy)).expect(503);
  expect((await auth(req().get(publishPath(draft.id)),b).expect(200)).body.publication).toMatchObject({status:'PUBLISHED',startsAt:published.startsAt,registrationAuthorized:false});
  const preview=await deletion.preview('user',a,adminRequest);expect(preview.counts.countryPartnerCalendarPublishActs).toBeGreaterThanOrEqual(1);
  await deletion.remove('user',a,{confirmation:preview.label,fingerprint:preview.fingerprint},adminRequest);
  expect(await db.countryPartnerStageCalendarPublication.findUnique({where:{stageId:draft.id}})).toMatchObject({actorId:null,receiptDigest:published.receiptDigest});
  expect(await db.stage.findUnique({where:{id:draft.id}})).toMatchObject({status:'PUBLISHED',registrationOpen:false});
  const central=await deletion.preview('user',admin,adminRequest);expect(central.counts.countryPartnerCalendarZoneActs).toBe(2);
  await deletion.remove('user',admin,{confirmation:central.label,fingerprint:central.fingerprint},adminRequest);
  expect(await db.countryPartnerCalendarZonePolicy.count({where:{actorId:null}})).toBe(2);
  expect((await auth(req().get(publishPath(draft.id)),b).expect(200)).body.publication).toMatchObject({receiptDigest:published.receiptDigest});
 });
});
