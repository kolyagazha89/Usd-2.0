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
import {Client} from 'pg';
import {assertExactNativeMigrationHistory} from './fixtures/assert-native-migration-history';
import {PrismaService} from '../src/prisma/prisma.service';
import {JwtAuthGuard} from '../src/auth/jwt-auth.guard';
import {RolesGuard} from '../src/auth/roles.guard';
import {AuthController} from '../src/auth/auth.controller';
import {AuthService} from '../src/auth/auth.service';
import {RegionalStaffActiveReadController} from '../src/competition-contexts/regional-staff-active-read.controller';
import {RegionalStaffActivationHoldController} from '../src/competition-contexts/regional-staff-activation-hold.controller';
import {CountryPartnerStagesController} from '../src/competition-contexts/country-partner-stages.controller';
import {COUNTRY_PARTNER_ADMIN_GATE,COUNTRY_PARTNER_ADMIN_GATE_VALUE,COUNTRY_PARTNER_ADMIN_RELEASE_SHA} from '../src/competition-contexts/country-partner-admin-authority';
import {REGIONAL_STAFF_READ_GATE,REGIONAL_STAFF_READ_GATE_VALUE,REGIONAL_STAFF_READ_RELEASE} from '../src/competition-contexts/regional-staff-active-read';
import {REGIONAL_STAFF_HOLD_GATE,REGIONAL_STAFF_HOLD_GATE_VALUE} from '../src/competition-contexts/regional-staff-activation-hold';
import {regionalStaffPolicyDigest} from '../src/common/regional-staff-activation';
import {RegionalPartnerSeasonsController} from '../src/seasons/regional-partner-seasons.controller';
import {PARTNER_SEASON_OPERATIONS_GATE,PARTNER_SEASON_OPERATIONS_VALUE,PARTNER_SEASON_OPERATIONS_SHA,PARTNER_SEASON_ACTIVATION_GATE} from '../src/seasons/regional-partner-seasons';

jest.setTimeout(30000);
const suite=process.env.USD_COUNTRY_PARTNER_SEASONS_TEST==='1'?describe:describe.skip;
suite('direct country partner seasons actual HTTP / auth / PG18 after season retirement',()=>{
 let db:PrismaService,app:INestApplication;
 const admin='country-season-admin',partner='country-season-partner',judge='country-season-judge',outsider='country-season-outsider';
 const revPartner=randomUUID(),revJudge=randomUUID(),password='Fixture-password-2027!',release='e'.repeat(40),tokens:Record<string,string>={};
 const path='/competition-contexts/partner/seasons',adminPath=(id:string)=>'/competition-contexts/admin/regional-staff/users/'+id;
 const initialCwd=process.cwd();let metadataDir:string|undefined;
 const keys=[REGIONAL_STAFF_READ_GATE,REGIONAL_STAFF_READ_RELEASE,REGIONAL_STAFF_HOLD_GATE,COUNTRY_PARTNER_ADMIN_GATE,COUNTRY_PARTNER_ADMIN_RELEASE_SHA,PARTNER_SEASON_OPERATIONS_GATE,PARTNER_SEASON_OPERATIONS_SHA,PARTNER_SEASON_ACTIVATION_GATE,'USD_FOREIGN_SEASON_DRAFT_RELEASE'];
 const oldEnv=Object.fromEntries(keys.map(k=>[k,process.env[k]]));
 const req=()=>request(app.getHttpServer());const auth=(r:request.Test,id=partner)=>r.set('Authorization','Bearer '+tokens[id]);
 const login=async(id:string)=>{const response=await req().post('/auth/login').send({email:id+'@example.invalid',password}).expect(201);tokens[id]=response.body.accessToken;};
 const calendarActivate=async(id:string,role:'PARTNER'|'JUDGE',stageId:string|null,rev:string)=>{
  await auth(req().post(adminPath(id)+'/activation-hold'),admin).send({kind:'PREPARED_HOLD',operationId:randomUUID(),expectedGeneration:0,previousOperationId:null,previousReceiptDigest:null,role,countryCode:'BY',seriesCode:'USD_BY',stageId,draftRevision:rev,policyDigest:regionalStaffPolicyDigest(role,stageId)}).expect(200);
  const {body}=await auth(req().get(adminPath(id)+'/calendar-authority'),admin).expect(200);const {holdOperationId,holdReceiptDigest,draftRevision,readPolicyDigest}=body.preparation;
  await auth(req().post(adminPath(id)+'/calendar-authority'),admin).send({kind:'ACTIVE_READ_ONLY',operationId:randomUUID(),expectedGeneration:0,previousOperationId:null,previousReceiptDigest:null,holdOperationId,holdReceiptDigest,draftRevision,readPolicyDigest}).expect(200);
  await login(id);
 };
 const create=(year=2091)=>({operationId:randomUUID(),year,name:'Synthetic BY '+year,description:'Synthetic description'});
 const writes=()=>db.auditLog.count({where:{action:{in:['COUNTRY_PARTNER_SEASON_CREATED','COUNTRY_PARTNER_SEASON_UPDATED','COUNTRY_PARTNER_SEASON_ACTIVATED','COUNTRY_PARTNER_SEASON_CLOSED']}}});
 const guard=async()=>{
  const url=new URL(process.env.DATABASE_URL??'postgresql://invalid');
  const manual=process.env.USD_COUNTRY_PARTNER_SEASONS_MANUAL_SQL_FIXTURE==='1',name=manual?'usd_partner_base167':'usd_partner_seasons_test';
  if(!['postgresql:','postgres:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)||url.pathname!=='/'+name||url.search||url.hash||process.env.USD_VENUE_LAN_MODE==='true')throw Error('Explicit disposable baseline clone loopback database required');
  const [server]=await db.$queryRaw<{database:string;version:number;old:boolean;normalized:boolean;authority:boolean;history:number}[]>`
   SELECT current_database() AS database,current_setting('server_version_num')::int AS version,
   to_regclass('public."Season_year_key"') IS NOT NULL AS old,
   to_regclass('public."Season_effectiveSeries_year_key"') IS NOT NULL AS normalized,
   to_regclass('public."CountryPartnerAdminAuthority"') IS NOT NULL AS authority,
   (SELECT count(*)::int FROM public."_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL) AS history`;
  if(server.database!==name||server.version<180000||server.version>=190000||server.old||!server.normalized||!server.authority||(manual?server.history!==167:server.history<169)||await db.user.count()||await db.stage.count()||await db.season.count()||await db.auditLog.count())throw Error('Expected fresh isolated postcontract database');
  // Normal CI must attest every exact installed migration; the manual private
  // clone path explicitly tests SQL composition, not the ordered release history.
  if(!manual){const raw=new Client({connectionString:url.toString()});await raw.connect();try{expect(server.history).toBe(await assertExactNativeMigrationHistory(raw));}finally{await raw.end();}}
 };
 beforeAll(async()=>{
  db=new PrismaService();await guard();
  metadataDir=mkdtempSync(join(tmpdir(),'usd-country-season-release-'));writeFileSync(join(metadataDir,'usd-release.json'),JSON.stringify({revision:release}));process.chdir(metadataDir);
  process.env[REGIONAL_STAFF_READ_GATE]=REGIONAL_STAFF_READ_GATE_VALUE;process.env[REGIONAL_STAFF_READ_RELEASE]=release;process.env[REGIONAL_STAFF_HOLD_GATE]=REGIONAL_STAFF_HOLD_GATE_VALUE;
  process.env[COUNTRY_PARTNER_ADMIN_GATE]=COUNTRY_PARTNER_ADMIN_GATE_VALUE;process.env[COUNTRY_PARTNER_ADMIN_RELEASE_SHA]=release;
  process.env[PARTNER_SEASON_OPERATIONS_GATE]=PARTNER_SEASON_OPERATIONS_VALUE;process.env[PARTNER_SEASON_OPERATIONS_SHA]=release;delete process.env[PARTNER_SEASON_ACTIVATION_GATE];process.env.USD_FOREIGN_SEASON_DRAFT_RELEASE='POST_CONTRACT_ROLLBACK_RETIRED_V1';
  await db.country.create({data:{code:'BY',name:'Synthetic BY',currencyCode:'BYN',isEnabled:true}});await db.competitionSeries.create({data:{code:'USD_BY',countryCode:'BY',name:'Synthetic BY',kind:'NATIONAL',isEnabled:true}});
  await db.country.update({where:{code:'KZ'},data:{isEnabled:true}});await db.competitionSeries.update({where:{code:'KZ'},data:{isEnabled:true}});
  for(const [id,seriesCode,year,status,isActive] of [['legacy-ru',null,2091,'DRAFT',false],['foreign-kz','KZ',2091,'DRAFT',false],['international-int','INT',2091,'DRAFT',false],['judge-season','USD_BY',2089,'ACTIVE',true]] as const)await db.season.create({data:{id,seriesCode,year,name:id,status,isActive}});
  await db.stage.create({data:{id:'judge-stage',seasonId:'judge-season',hostCountryCode:'BY',stageNumber:1,name:'Synthetic judge stage',date:new Date('2089-06-01T12:00:00Z'),status:'PUBLISHED'}});
  const passwordHash=await bcrypt.hash(password,4);for(const id of [admin,partner,judge,outsider])await db.user.create({data:{id,email:id+'@example.invalid',passwordHash,role:id===admin?'ADMIN':'PARTICIPANT',emailVerifiedAt:new Date()}});
  for(const [userId,role,stageId,revision] of [[partner,'PARTNER',null,revPartner],[judge,'JUDGE','judge-stage',revJudge]] as const)await db.regionalStaffAssignmentDraft.create({data:{userId,role,countryCode:'BY',seriesCode:'USD_BY',stageId,revision}});
  const jwt=new JwtService({secret:'disposable-country-season-fixture-secret'}),authService=new AuthService(db,jwt,{} as never);
  const mod=await Test.createTestingModule({controllers:[AuthController,RegionalStaffActiveReadController,RegionalStaffActivationHoldController,CountryPartnerStagesController,RegionalPartnerSeasonsController],providers:[{provide:PrismaService,useValue:db},{provide:AuthService,useValue:authService}]}).compile();
  app=mod.createNestApplication();const reflector=mod.get(Reflector);app.useGlobalGuards(new JwtAuthGuard(jwt,reflector,db),new RolesGuard(reflector,db));app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));await app.init();await app.listen(0,'127.0.0.1');
  for(const id of [admin,partner,judge,outsider])await login(id);
 });
 afterAll(async()=>{
  for(const k of keys){const v=oldEnv[k];if(v===undefined)delete process.env[k];else process.env[k]=v;}
  if(app)await app.close();else if(db)await db.$disconnect();process.chdir(initialCwd);if(metadataDir)rmSync(metadataDir,{recursive:true,force:true});
 });
 let grant:any,season:any,createInput:ReturnType<typeof create>;
 it('calendar or judge grants are not country-admin authority; actual central issue revokes old access token',async()=>{
  await req().get(path).expect(401);await auth(req().get(path),outsider).expect(403);await auth(req().post(path),admin).send(create()).expect(403);
  await calendarActivate(partner,'PARTNER',null,revPartner);await calendarActivate(judge,'JUDGE','judge-stage',revJudge);
  await auth(req().get(path),partner).expect(403);await auth(req().post(path),judge).send(create()).expect(403);
  const grantPath=adminPath(partner)+'/national-stage-admin-authority';
  const prepared=(await auth(req().get(grantPath),admin).expect(200)).body.preparation;
  expect(prepared.countryCode).toBe('BY');const {calendarOperationId,calendarReceiptDigest,draftRevision,policyDigest}=prepared;
  grant=(await auth(req().post(grantPath),admin).send({kind:'ACTIVE_COUNTRY_ADMIN',operationId:randomUUID(),expectedGeneration:0,previousOperationId:null,previousReceiptDigest:null,calendarOperationId,calendarReceiptDigest,draftRevision,policyDigest}).expect(200)).body;
  expect(grant.status).toBe('ACTIVE_COUNTRY_ADMIN');
  await auth(req().get(path)).expect(401);await login(partner);
  const own=(await auth(req().get(path)).expect(200)).body;expect(own).toMatchObject({countryCode:'BY',schemaContractObserved:true,operationsEnabled:true,activationReleaseEnabled:false,closureRequiresEmptySeason:true});expect(own.items.map((row:any)=>row.id)).toEqual(['judge-season']);expect(own.items[0]).toMatchObject({historyEmpty:false,canClose:false});
  await auth(req().get('/auth/admin/users')).expect(403);await auth(req().get(grantPath)).expect(403);expect(await writes()).toBe(0);
 });
 it('default-off exact per-operation release; same year in RU/KZ/BY/INT without proposal or global authority',async()=>{
  createInput=create();const old=process.env[PARTNER_SEASON_OPERATIONS_SHA];delete process.env[PARTNER_SEASON_OPERATIONS_SHA];
  await auth(req().post(path)).send(createInput).expect(503);expect((await auth(req().get(path)).expect(200)).body.operationsEnabled).toBe(false);process.env[PARTNER_SEASON_OPERATIONS_SHA]=old;
  await auth(req().post(path+'?scope=KZ')).send(createInput).expect(400);
  await auth(req().post(path)).send({...createInput,status:'ACTIVE'}).expect(400);
  season=(await auth(req().post(path)).send(createInput).expect(200)).body;
  expect(season).toMatchObject({operationId:createInput.operationId,year:2091,countryCode:'BY',seriesCode:'USD_BY',status:'DRAFT',isActive:false,historyEmpty:true,canEdit:true,canActivate:false,canClose:true,registrationAuthorized:false,resultsAuthorized:false,globalAuthority:false});
  expect(await db.season.count({where:{year:2091}})).toBe(4);
  expect((await auth(req().post(path)).send(createInput).expect(200)).body).toMatchObject({id:season.id,revision:season.revision,replayed:true});
  await auth(req().post(path)).send(create(2091)).expect(409);
  expect(await writes()).toBe(1);expect(await db.partnerEventDraftProposal.count()).toBe(0);expect(await db.partnerEventDraftReview.count()).toBe(0);
 });
 it('cross-country IDOR and stale revisions cannot mutate; direct metadata edit and exact replay',async()=>{
  for(const other of ['legacy-ru','foreign-kz','international-int']){
   await auth(req().get(path+'/'+other)).expect(404);
   await auth(req().patch(path+'/'+other)).send({operationId:randomUUID(),expectedRevision:season.revision,name:'Wrong country',description:null}).expect(404);
  }
  const input={operationId:randomUUID(),expectedRevision:season.revision,name:'New own name',description:'New own description'};
  season=(await auth(req().patch(path+'/'+season.id)).send(input).expect(200)).body;expect(season.operationId).toBe(input.operationId);expect(season.name).toBe('New own name');expect(season.year).toBe(2091);
  expect((await auth(req().patch(path+'/'+season.id)).send(input).expect(200)).body).toMatchObject({revision:season.revision,replayed:true});
  await auth(req().patch(path+'/'+season.id)).send({...input,operationId:randomUUID()}).expect(409);
  await auth(req().post(path)).send(createInput).expect(409);expect(await writes()).toBe(2);
 });
 it('explicit activation gate only, no automatic stage/results/fee admission; nonempty closure refuses history',async()=>{
  const a={operationId:randomUUID(),expectedRevision:season.revision};await auth(req().post(path+'/'+season.id+'/activate')).send(a).expect(503);
  process.env[PARTNER_SEASON_ACTIVATION_GATE]=release;
  season=(await auth(req().post(path+'/'+season.id+'/activate')).send(a).expect(200)).body;expect(season).toMatchObject({status:'ACTIVE',isActive:true,registrationAuthorized:false,resultsAuthorized:false});
  await db.stage.create({data:{seasonId:season.id,hostCountryCode:'BY',stageNumber:1,name:'Synthetic historical stage',date:new Date('2091-02-01T12:00:00Z'),status:'CANCELLED',registrationOpen:false,isDeleted:true}});
  const blocked=await auth(req().post(path+'/'+season.id+'/close')).send({operationId:randomUUID(),expectedRevision:season.revision}).expect(409);expect(blocked.body.code).toBe('COUNTRY_PARTNER_SEASON_HISTORY_HOLD');
  expect((await auth(req().get(path+'/'+season.id)).expect(200)).body).toMatchObject({status:'ACTIVE',historyEmpty:false,canClose:false});expect(await writes()).toBe(3);
 });
 it('racing creates one draft per national year and empty closure is explicit and terminal',async()=>{
  const pair=await Promise.all([auth(req().post(path)).send(create(2092)),auth(req().post(path)).send(create(2092))]);
  expect(pair.map(x=>x.status).sort((a,b)=>a-b)).toEqual([200,409]);expect(await db.season.count({where:{year:2092,seriesCode:'USD_BY'}})).toBe(1);
  const second=pair.find(x=>x.status===200)!.body;
  const close={operationId:randomUUID(),expectedRevision:second.revision};const archived=(await auth(req().post(path+'/'+second.id+'/close')).send(close).expect(200)).body;
  expect(archived).toMatchObject({status:'ARCHIVED',isActive:false});expect((await auth(req().post(path+'/'+second.id+'/close')).send(close).expect(200)).body.replayed).toBe(true);
  await auth(req().patch(path+'/'+second.id)).send({operationId:randomUUID(),expectedRevision:archived.revision,name:'No',description:null}).expect(409);
  expect(await writes()).toBe(5);
 });
 it('audit failure rolls back the direct Season insert in the real transaction',async()=>{
  await db.$executeRaw`CREATE FUNCTION public.usd_partner_season_fixture_audit_refuse() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
   IF NEW.action='COUNTRY_PARTNER_SEASON_CREATED' AND NEW.metadata->>'year'='2094' THEN RAISE EXCEPTION 'synthetic audit failure'; END IF; RETURN NEW; END $$`;
  await db.$executeRaw`CREATE TRIGGER usd_partner_season_fixture_audit_refuse BEFORE INSERT ON public."AuditLog" FOR EACH ROW EXECUTE FUNCTION public.usd_partner_season_fixture_audit_refuse()`;
  try{await auth(req().post(path)).send(create(2094)).expect(500);}
  finally{await db.$executeRaw`DROP TRIGGER usd_partner_season_fixture_audit_refuse ON public."AuditLog"`;await db.$executeRaw`DROP FUNCTION public.usd_partner_season_fixture_audit_refuse()`;}
  expect(await db.season.count({where:{seriesCode:'USD_BY',year:2094}})).toBe(0);
  expect(await writes()).toBe(5);
 });
 it('revocation invalidates session, relogin cannot re-enter; stale requests have no writes',async()=>{
  const revoke={kind:'REVOKED_COUNTRY_ADMIN',operationId:randomUUID(),expectedGeneration:grant.generation,previousOperationId:grant.operationId,previousReceiptDigest:grant.receiptDigest,calendarOperationId:grant.calendarOperationId,calendarReceiptDigest:grant.calendarReceiptDigest,draftRevision:grant.draftRevision,policyDigest:grant.policyDigest};
  await auth(req().post(adminPath(partner)+'/national-stage-admin-authority'),admin).send(revoke).expect(200);
  await auth(req().get(path)).expect(401);await login(partner);await auth(req().get(path)).expect(403);await auth(req().post(path)).send(create(2093)).expect(403);
  expect(await writes()).toBe(5);expect(await db.season.count({where:{seriesCode:'USD_BY',year:2093}})).toBe(0);
 });
});
