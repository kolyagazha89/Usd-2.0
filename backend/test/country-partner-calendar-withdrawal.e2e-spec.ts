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
import {CountryPartnerCalendarWithdrawalController} from '../src/competition-contexts/country-partner-calendar-withdrawal.controller';
import {COUNTRY_CALENDAR_WITHDRAWAL_GATE,COUNTRY_CALENDAR_WITHDRAWAL_VALUE,COUNTRY_CALENDAR_WITHDRAWAL_SHA} from '../src/competition-contexts/country-partner-calendar-withdrawal-proof';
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
import {CountryJudgeAssignmentV2Controller} from '../src/competition-contexts/country-judge-assignment-v2.controller';
import {COUNTRY_JUDGE_V2_GATE,COUNTRY_JUDGE_V2_GATE_VALUE,COUNTRY_JUDGE_V2_RELEASE_SHA} from '../src/competition-contexts/country-judge-assignment-v2-gate';
import {RecordsService} from '../src/records/records.service';
import {ResultsRankingService} from '../src/results/results-ranking.service';
import {MediaService} from '../src/media/media.service';
import {REGIONAL_STAFF_READ_GATE,REGIONAL_STAFF_READ_GATE_VALUE,REGIONAL_STAFF_READ_RELEASE} from '../src/competition-contexts/regional-staff-active-read';
import {REGIONAL_STAFF_HOLD_GATE,REGIONAL_STAFF_HOLD_GATE_VALUE} from '../src/competition-contexts/regional-staff-activation-hold';
import {regionalStaffPolicyDigest} from '../src/common/regional-staff-activation';
import {PARTNER_EVENT_DRAFT_GATE,PARTNER_EVENT_DRAFT_GATE_VALUE,PARTNER_EVENT_DRAFT_RELEASE_SHA} from '../src/competition-contexts/partner-event-draft';
import type {AuthenticatedRequest} from '../src/auth/authenticated-request';

jest.setTimeout(30000);
const suite=process.env.USD_COUNTRY_PARTNER_CALENDAR_WITHDRAW_TEST==='1'?describe:describe.skip;
suite('country partner terminal calendar withdrawal actual HTTP / auth / PG18',()=>{
 let db:PrismaService,app:INestApplication,jwt:JwtService,deletion:AdminDeletionService;
 const admin='proposal-admin',admin2='proposal-admin2',a='proposal-partner-a',b='proposal-partner-b',judge='proposal-judge',outsider='proposal-outsider',kz='proposal-partner-kz';
 const season='proposal-season-by',foreign='proposal-season-kz',intSeason='proposal-season-int',stage='proposal-stage-by';
 const revA=randomUUID(),revB=randomUUID(),revJudge=randomUUID(),revKz=randomUUID(),password='Fixture-password-2027!',release='e'.repeat(40),tokens:Record<string,string>={};
 const previousCwd=process.cwd();let metadataDir:string|undefined;
 const gateKeys=[REGIONAL_STAFF_READ_GATE,REGIONAL_STAFF_READ_RELEASE,REGIONAL_STAFF_HOLD_GATE,PARTNER_EVENT_DRAFT_GATE,PARTNER_EVENT_DRAFT_RELEASE_SHA,COUNTRY_PARTNER_ADMIN_GATE,COUNTRY_PARTNER_ADMIN_RELEASE_SHA,'USD_FOREIGN_SEASON_DRAFT_RELEASE',COUNTRY_ZONE_POLICY_GATE,COUNTRY_ZONE_POLICY_SHA,COUNTRY_CALENDAR_PUBLICATION_GATE,COUNTRY_CALENDAR_PUBLICATION_SHA,COUNTRY_CALENDAR_WITHDRAWAL_GATE,COUNTRY_CALENDAR_WITHDRAWAL_SHA,COUNTRY_JUDGE_V2_GATE,COUNTRY_JUDGE_V2_RELEASE_SHA,'USD_PUBLIC_CALENDAR_RELEASE','USD_PUBLIC_CALENDAR_SERIES_CODES'] as const,oldEnv=Object.fromEntries(gateKeys.map(k=>[k,process.env[k]]));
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
 const counts=async()=>({countryAuthorities:await db.countryPartnerAdminAuthority.count(),stageOperations:await db.countryPartnerStageOperation.count(),calendarPublications:await db.countryPartnerStageCalendarPublication.count(),calendarWithdrawals:await db.countryPartnerStageCalendarWithdrawal.count(),zonePolicies:await db.countryPartnerCalendarZonePolicy.count(),proposals:(await db.$queryRaw<{count:number}[]>`SELECT count(*)::int AS count FROM "PartnerEventDraftProposal"`)[0].count,operations:(await db.$queryRaw<{count:number}[]>`SELECT count(*)::int AS count FROM "PartnerEventDraftOperation"`)[0].count,authority:(await db.$queryRaw<{count:number}[]>`SELECT count(*)::int AS count FROM "PartnerEventDraftAuthority"`)[0].count,stage:await db.stage.count(),roles:await db.role.count(),seriesGrants:await db.userSeriesRoleGrant.count(),stageGrants:await db.userStageRoleGrant.count(),fees:await db.entryFeeParticipationCycle.count()});
 const adminRequest={user:{sub:admin2,role:'ADMIN',sportAuthorityMode:'LEGACY_RU'},ip:'isolated-proposal-fixture'} as AuthenticatedRequest;
 beforeAll(async()=>{
  const url=new URL(process.env.DATABASE_URL??'postgresql://invalid');if(!['postgresql:','postgres:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)||url.pathname!=='/usd_country_partner_calendar_withdraw'||url.search||url.hash||process.env.USD_VENUE_LAN_MODE==='true')throw Error('Use an empty disposable central loopback database');
  db=new PrismaService();const [server]=await db.$queryRaw<{database:string;version:number}[]>`SELECT current_database() AS database,current_setting('server_version_num')::int AS version`;if(server.database!=='usd_country_partner_calendar_withdraw'||server.version<180000||server.version>=190000||await db.user.count()||await db.stage.count()||await db.season.count()||await db.country.count({where:{code:'BY'}})||(await counts()).proposals||await db.countryPartnerStageCalendarPublication.count()||await db.countryPartnerCalendarZonePolicy.count()||await db.countryPartnerStageCalendarWithdrawal.count())throw Error('Verified dedicated empty PostgreSQL 18 database required');
  metadataDir=mkdtempSync(join(tmpdir(),'usd-partner-event-release-'));writeFileSync(join(metadataDir,'usd-release.json'),JSON.stringify({revision:release}));process.chdir(metadataDir);
  process.env[REGIONAL_STAFF_READ_GATE]=REGIONAL_STAFF_READ_GATE_VALUE;process.env[REGIONAL_STAFF_READ_RELEASE]=release;process.env[REGIONAL_STAFF_HOLD_GATE]=REGIONAL_STAFF_HOLD_GATE_VALUE;process.env[PARTNER_EVENT_DRAFT_GATE]=PARTNER_EVENT_DRAFT_GATE_VALUE;process.env[PARTNER_EVENT_DRAFT_RELEASE_SHA]=release;process.env[COUNTRY_PARTNER_ADMIN_RELEASE_SHA]=release;process.env[COUNTRY_PARTNER_ADMIN_GATE]=COUNTRY_PARTNER_ADMIN_GATE_VALUE;process.env.USD_FOREIGN_SEASON_DRAFT_RELEASE='POST_CONTRACT_ROLLBACK_RETIRED_V1';process.env[COUNTRY_ZONE_POLICY_SHA]=release;process.env[COUNTRY_CALENDAR_PUBLICATION_SHA]=release;process.env[COUNTRY_CALENDAR_WITHDRAWAL_SHA]=release;delete process.env[COUNTRY_CALENDAR_WITHDRAWAL_GATE];delete process.env[COUNTRY_ZONE_POLICY_GATE];delete process.env[COUNTRY_CALENDAR_PUBLICATION_GATE];delete process.env.USD_PUBLIC_CALENDAR_RELEASE;delete process.env.USD_PUBLIC_CALENDAR_SERIES_CODES;
  await db.country.create({data:{code:'BY',name:'Synthetic BY',currencyCode:'BYN',isEnabled:true}});await db.competitionSeries.create({data:{code:'USD_BY',countryCode:'BY',name:'Synthetic BY',kind:'NATIONAL',isEnabled:true}});await db.country.update({where:{code:'KZ'},data:{isEnabled:true}});await db.competitionSeries.update({where:{code:'KZ'},data:{isEnabled:true}});
  for(const [id,seriesCode,year,status,isActive] of [[season,'USD_BY',2091,'ACTIVE',true],[foreign,'KZ',2092,'ACTIVE',true],[intSeason,'INT',2093,'ACTIVE',true],['proposal-season-draft','USD_BY',2094,'DRAFT',false]] as const)await db.season.create({data:{id,seriesCode,year,name:id,status,isActive}});
  await db.stage.create({data:{id:stage,seasonId:season,name:'Synthetic published stage',stageNumber:1,date:new Date('2091-02-01T12:00:00Z'),status:'PUBLISHED',hostCountryCode:'BY'}});
  const passwordHash=await bcrypt.hash(password,4);for(const id of [admin,admin2,a,b,judge,outsider,kz])await db.user.create({data:{id,email:id+'@example.invalid',passwordHash,role:[admin,admin2].includes(id)?'ADMIN':'PARTICIPANT',emailVerifiedAt:new Date()}});
  for(const [userId,role,stageId,revision] of [[a,'PARTNER',null,revA],[b,'PARTNER',null,revB],[judge,'JUDGE',stage,revJudge]] as const)await db.regionalStaffAssignmentDraft.create({data:{userId,role,countryCode:'BY',seriesCode:'USD_BY',stageId,revision}});
  await db.regionalStaffAssignmentDraft.create({data:{userId:kz,role:'PARTNER',countryCode:'KZ',seriesCode:'KZ',stageId:null,revision:revKz}});
  jwt=new JwtService({secret:'disposable-partner-event-fixture-secret'});const authService=new AuthService(db,jwt,{} as never),never=()=>{throw Error('unauthorized handler was invoked');};
  deletion=new AdminDeletionService(db,new RecordsService(db),new ResultsRankingService(db),new MediaService(db));
  const mod=await Test.createTestingModule({controllers:[CountryJudgeAssignmentV2Controller,CountryPartnerCalendarWithdrawalController,CountryPartnerCalendarPublicationController,PublicCalendarV1Controller,CountryPartnerStagesController,PartnerEventDraftController,RegionalStaffActiveReadController,RegionalStaffActivationHoldController,AuthController,CompetitionContextsController,EntryFeeAdminController,ResultsController],providers:[{provide:PrismaService,useValue:db},{provide:AuthService,useValue:authService},{provide:CompetitionContextsService,useValue:{adminCatalog:never,createScopedStageDraft:never}},{provide:EntryFeeAdminService,useValue:{countries:never}},{provide:ResultsService,useValue:{findByStageAdmin:never,create:never}},{provide:ResultDeletionService,useValue:{}},{provide:BassRaceTextImportService,useValue:{preview:never}}]}).compile();
  app=mod.createNestApplication();const reflector=mod.get(Reflector);app.useGlobalGuards(new JwtAuthGuard(jwt,reflector,db),new RolesGuard(reflector,db));app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));await app.init();await app.listen(0,'127.0.0.1');
  for(const id of [admin,admin2,a,b,judge,outsider,kz])await login(id);
 });
 afterAll(async()=>{for(const k of gateKeys){if(oldEnv[k]===undefined)delete process.env[k];else process.env[k]=oldEnv[k];}if(app)await app.close();else if(db)await db.$disconnect();process.chdir(previousCwd);if(metadataDir)rmSync(metadataDir,{recursive:true,force:true});});


 const policyPath=(country='BY')=>'/competition-contexts/admin/countries/'+country+'/partner-calendar-zone-policy';
 const publishPath=(id:string)=>stages+'/'+id+'/calendar-publication';
 const publicPath='/competition-contexts/public/calendar-v1/stages?seriesCode=USD_BY&seasonId='+season;
 const zoneInput=(zones:string[],expectedRevision:string|null=null,expectedReceiptDigest:string|null=null)=>({operationId:randomUUID(),expectedRevision,expectedReceiptDigest,zones});
 const publishInput=(target:any,policy:any)=>({operationId:randomUUID(),expectedRevision:target.revision,zonePolicyRevision:policy.revision,timeZone:'Europe/Minsk',localTime:'10:00',startsAt:target.calendarDate+'T10:00:00+03:00'});

 const withdrawPath=(id:string)=>stages+'/'+id+'/calendar-withdrawal';
 const withdrawInput=(publication:any,reason='  Отмена по решению организатора  ')=>({operationId:randomUUID(),expectedRevision:publication.revision,publicationReceiptDigest:publication.receiptDigest,reason});
 let policy:any,published:any,withdrawal:any,withdrawBody:any;
 async function configureZones(zones:string[]){
  policy=(await auth(req().post(policyPath())).send(zoneInput(zones,policy?.revision??null,policy?.receiptDigest??null)).expect(200)).body;return policy;
 }
 async function publishNew(name:string,actor=a){
  const draft=(await auth(req().post(stages),actor).send(createInput(name)).expect(200)).body;
  return (await auth(req().post(publishPath(draft.id)),actor).send(publishInput(draft,policy)).expect(200)).body;
 }
 it('exact country assignment and separate withdrawal gate; direct published stage already visible in independently enabled synthetic public calendar',async()=>{
  for(const [actor,role,stageId,revision,countryCode,seriesCode] of [[a,'PARTNER',null,revA,'BY','USD_BY'],[b,'PARTNER',null,revB,'BY','USD_BY'],[kz,'PARTNER',null,revKz,'KZ','KZ']] as const){
   await calendarActivate(actor,role,stageId,revision,countryCode,seriesCode);await auth(req().post(path(actor))).send(await grantInput(actor)).expect(200);await login(actor);
  }
  const [index]=await db.$queryRaw<{present:boolean}[]>`SELECT to_regclass('public."Season_year_key"') IS NOT NULL AS present`;
  if(index.present)await db.$executeRawUnsafe('DROP INDEX public."Season_year_key"');
  process.env[COUNTRY_ZONE_POLICY_GATE]=COUNTRY_ZONE_POLICY_VALUE;process.env[COUNTRY_CALENDAR_PUBLICATION_GATE]=COUNTRY_CALENDAR_PUBLICATION_VALUE;
  await configureZones(['Europe/Minsk']);published=await publishNew('Calendar event to cancel');
  process.env.USD_PUBLIC_CALENDAR_RELEASE='ISOLATED_PUBLIC_CALENDAR_READ_V1';process.env.USD_PUBLIC_CALENDAR_SERIES_CODES='USD_BY';
  expect((await req().get(publicPath).expect(200)).body.items.some((x:any)=>x.id===published.stageId)).toBe(true);
  withdrawBody=withdrawInput(published);
  expect((await auth(req().get(withdrawPath(published.stageId)),b).expect(200)).body).toMatchObject({withdrawAuthorized:false,blocker:'RELEASE_DISABLED'});
  await auth(req().post(withdrawPath(published.stageId)),b).send(withdrawBody).expect(503);
  process.env[COUNTRY_CALENDAR_WITHDRAWAL_GATE]=COUNTRY_CALENDAR_WITHDRAWAL_VALUE;
  const old=process.env[COUNTRY_CALENDAR_WITHDRAWAL_SHA];process.env[COUNTRY_CALENDAR_WITHDRAWAL_SHA]='f'.repeat(40);
  try{await auth(req().post(withdrawPath(published.stageId)),b).send(withdrawBody).expect(503);}finally{process.env[COUNTRY_CALENDAR_WITHDRAWAL_SHA]=old;}
  await auth(req().post(withdrawPath(published.stageId)),kz).send(withdrawBody).expect(404);
  await auth(req().post(withdrawPath(published.stageId))).send(withdrawBody).expect(403);
  expect((await auth(req().get(withdrawPath(published.stageId)),b).expect(200)).body).toMatchObject({withdrawAuthorized:true,blocker:null,publicationReceiptDigest:published.receiptDigest});
 });
 it('same-country second administrator directly withdraws, even after publication gate and approved zones withdrawn; preserve exact schedule and hide from public calendar',async()=>{
  // The trusted zone policy owner may stop future publication without
  // stranding partners who need to withdraw already visible calendar events.
  await configureZones([]);delete process.env[COUNTRY_CALENDAR_PUBLICATION_GATE];
  const before=await counts();
  await auth(req().post(withdrawPath(published.stageId)),b).send({...withdrawBody,registrationOpen:true}).expect(400);
  await auth(req().post(withdrawPath(published.stageId)),b).send({...withdrawBody,reason:' '}).expect(400);
  await auth(req().post(withdrawPath(published.stageId)),b).send({...withdrawBody,publicationReceiptDigest:'f'.repeat(64)}).expect(409);
  await auth(req().post(withdrawPath(published.stageId)),b).send({...withdrawBody,expectedRevision:'2090-01-01T12:00:00.000Z'}).expect(409);
  withdrawal=(await auth(req().post(withdrawPath(published.stageId)),b).send(withdrawBody).expect(200)).body;
  expect(withdrawal).toMatchObject({stageId:published.stageId,status:'CANCELLED',operationId:withdrawBody.operationId,reason:'Отмена по решению организатора',publicationReceiptDigest:published.receiptDigest,replayed:false,registrationOpen:false,registrationAuthorized:false,resultsAuthorized:false,financialAuthority:false});
  expect(withdrawal.revision>published.revision).toBe(true);
  expect((await auth(req().post(withdrawPath(published.stageId)),b).send(withdrawBody).expect(200)).body.replayed).toBe(true);
  await auth(req().post(withdrawPath(published.stageId)),a).send(withdrawBody).expect(409);
  await auth(req().post(withdrawPath(published.stageId)),a).send({...withdrawBody,operationId:randomUUID(),expectedRevision:withdrawal.revision}).expect(409);
  const stageAfter=await db.stage.findUnique({where:{id:published.stageId}}),countsAfter=await counts();
  expect(stageAfter).toMatchObject({status:'CANCELLED',hostCountryCode:'BY',isDeleted:false,registrationOpen:false,eventTimeZone:published.timeZone,startsAt:new Date(published.startsAt),registrationStartsAt:null,registrationEndsAt:null,resultsPublishedAt:null,rulesSnapshot:null});
  expect(countsAfter.stage).toBe(before.stage);expect(countsAfter.calendarPublications).toBe(before.calendarPublications);expect(countsAfter.calendarWithdrawals).toBe(before.calendarWithdrawals+1);expect(countsAfter.fees).toBe(before.fees);expect(countsAfter.proposals).toBe(before.proposals);expect(countsAfter.stageOperations).toBe(before.stageOperations);
  expect((await req().get(publicPath).expect(200)).body.items.some((x:any)=>x.id===published.stageId)).toBe(false);
  const history=(await auth(req().get(publishPath(published.stageId)),a).expect(200)).body;
  expect(history).toMatchObject({status:'CANCELLED',publishAuthorized:false,blocker:'ALREADY_WITHDRAWN',publication:{status:'PUBLISHED',receiptDigest:published.receiptDigest,startsAt:published.startsAt}});
  expect((await auth(req().get(withdrawPath(published.stageId)),a).expect(200)).body).toMatchObject({status:'CANCELLED',withdrawAuthorized:false,blocker:'ALREADY_WITHDRAWN',withdrawal:{receiptDigest:withdrawal.receiptDigest,reason:withdrawal.reason}});
  await auth(req().patch(stages+'/'+published.stageId),a).send({operationId:randomUUID(),expectedRevision:withdrawal.revision,name:'Restore bad',city:null,calendarDate:published.calendarDate}).expect(409);
  await expect(db.stage.delete({where:{id:published.stageId}})).rejects.toThrow();
  await expect(db.$executeRaw`UPDATE "Stage" SET status='PUBLISHED',"updatedAt"=${published.revision}::timestamptz WHERE id=${published.stageId}`).rejects.toThrow('cannot be resurrected');
  await expect(db.$executeRaw`UPDATE "Stage" SET status='DRAFT',"updatedAt"=${published.revision}::timestamptz WHERE id=${published.stageId}`).rejects.toThrow('cannot be resurrected');
  await expect(db.$executeRaw`UPDATE "Stage" SET name='Illegal rewrite' WHERE id=${published.stageId}`).rejects.toThrow('cannot be resurrected');
  expect((await req().get(publicPath).expect(200)).body.items.some((x:any)=>x.id===published.stageId)).toBe(false);

 });
 it('calendar withdrawal refuses a published event with any protected downstream history; raw receipt append also refuses',async()=>{
  process.env[COUNTRY_CALENDAR_PUBLICATION_GATE]=COUNTRY_CALENDAR_PUBLICATION_VALUE;await configureZones(['Europe/Minsk']);
  const operated=await publishNew('History blocks withdrawal');
  await db.stageMetadata.create({data:{stageId:operated.stageId,kind:'REGULAR'}});
  const preview=(await auth(req().get(withdrawPath(operated.stageId)),b).expect(200)).body;
  expect(preview).toMatchObject({withdrawAuthorized:false,blocker:'STAGE_HISTORY_PROTECTED'});
  const before=await counts();
  await auth(req().post(withdrawPath(operated.stageId)),b).send(withdrawInput(operated)).expect(409);
  expect(await counts()).toEqual(before);expect(await db.stage.findUnique({where:{id:operated.stageId}})).toMatchObject({status:'PUBLISHED'});
  await expect(db.$executeRaw`INSERT INTO "CountryPartnerStageCalendarWithdrawal" ("operationId","stageId","actorId","grantOperationId","grantReceiptDigest","seasonId","countryCode","seriesCode","stageNumber","publicationOperationId","publicationReceiptDigest","previousRevision",revision,reason,"releaseSha","requestDigest","receiptDigest") SELECT ${randomUUID()}::uuid,"stageId","actorId","grantOperationId","grantReceiptDigest","seasonId","countryCode","seriesCode","stageNumber","operationId","receiptDigest",revision,revision+interval '1 millisecond','Attempted dependency cancellation',"releaseSha","requestDigest","receiptDigest" FROM "CountryPartnerStageCalendarPublication" WHERE "stageId"=${operated.stageId}`).rejects.toThrow('source or dependency changed');
 });
 it('combined V2 stage judge history blocks direct edit, publish, and terminal withdrawal even after revoke or gate shutdown',async()=>{
  process.env[COUNTRY_JUDGE_V2_GATE]=COUNTRY_JUDGE_V2_GATE_VALUE;process.env[COUNTRY_JUDGE_V2_RELEASE_SHA]=release;
  const legal={legalApproved:true,legalVersion:'1',documents:{photoProfileConsent:{url:'/fixture',targetId:'legal-document-photoProfileConsent-v2fixture'}}},participantId='v2-judge-profile';
  await db.siteSettings.upsert({where:{id:'default'},update:{legal},create:{id:'default',branding:{},homepage:{},stream:{},liveResults:{},navigation:{},contacts:{},social:{},seo:{},legal,footer:{},registration:{}}});
  await db.participant.create({data:{id:participantId,firstName:'Synthetic',lastName:'V2 judge',isPublic:true,publicationConsent:{identity:true},publicationConsentAt:new Date(),publicationConsentVersion:'publication-v1@legal-document-photoProfileConsent-v2fixture'}});
  await db.user.update({where:{id:outsider},data:{participantId}});
  const judgesPath='/competition-contexts/partner/judges/assignments';
  const grant=async(stageId:string)=>(await auth(req().post(judgesPath),a).send({operationId:randomUUID(),participantId,stageId,expectedGeneration:0,previousOperationId:null,previousReceiptDigest:null}).expect(200)).body;
  const revoke=async(row:any)=>(await auth(req().post(judgesPath+'/'+row.assignmentId+'/revoke'),a).send({operationId:randomUUID(),expectedGeneration:row.generation,previousOperationId:row.operationId,previousReceiptDigest:row.receiptDigest}).expect(200)).body;
  const draft=(await auth(req().post(stages),a).send(createInput('V2 judge assigned draft')).expect(200)).body;
  const operated=await publishNew('V2 judge assigned publication');
  const draftGrant=await grant(draft.id),publishedGrant=await grant(operated.stageId);
  expect(draftGrant.status).toBe('ACTIVE_JUDGE_CALENDAR');expect(publishedGrant.status).toBe('ACTIVE_JUDGE_CALENDAR');
  await login(outsider);const own='/competition-contexts/judges/me/assignments';
  expect((await auth(req().get(own+'/'+publishedGrant.assignmentId+'/calendar'),outsider).expect(200)).body.stages.map((x:any)=>x.id)).toEqual([operated.stageId]);
  const checkBlocked=async()=>{
   expect((await auth(req().get(stages+'/'+draft.id),a).expect(200)).body.editable).toBe(false);
   expect((await auth(req().get(publishPath(draft.id)),a).expect(200)).body).toMatchObject({publishAuthorized:false,blocker:'STAGE_HISTORY_PROTECTED'});
   await auth(req().patch(stages+'/'+draft.id),a).send({operationId:randomUUID(),expectedRevision:draft.revision,name:'Blocked V2 edit',city:null,calendarDate:draft.calendarDate}).expect(409);
   await auth(req().post(publishPath(draft.id)),a).send(publishInput(draft,policy)).expect(409);
   expect((await auth(req().get(withdrawPath(operated.stageId)),b).expect(200)).body).toMatchObject({withdrawAuthorized:false,blocker:'STAGE_HISTORY_PROTECTED'});
   await auth(req().post(withdrawPath(operated.stageId)),b).send(withdrawInput(operated)).expect(409);
   await expect(db.$executeRaw`INSERT INTO "CountryPartnerStageCalendarWithdrawal" ("operationId","stageId","actorId","grantOperationId","grantReceiptDigest","seasonId","countryCode","seriesCode","stageNumber","publicationOperationId","publicationReceiptDigest","previousRevision",revision,reason,"releaseSha","requestDigest","receiptDigest") SELECT ${randomUUID()}::uuid,"stageId","actorId","grantOperationId","grantReceiptDigest","seasonId","countryCode","seriesCode","stageNumber","operationId","receiptDigest",revision,revision+interval '1 millisecond','Attempted V2 dependent cancellation',"releaseSha","requestDigest","receiptDigest" FROM "CountryPartnerStageCalendarPublication" WHERE "stageId"=${operated.stageId}`).rejects.toThrow('source or dependency changed');
   await expect(db.$executeRaw`INSERT INTO "CountryPartnerStageOperation" ("operationId","stageId","actorId","grantOperationId","grantReceiptDigest","seasonId","countryCode","seriesCode","stageNumber",generation,kind,"previousRevision","previousReceiptDigest",revision,name,city,"calendarDate","requestDigest","receiptDigest") SELECT ${randomUUID()}::uuid,"stageId","actorId","grantOperationId","grantReceiptDigest","seasonId","countryCode","seriesCode","stageNumber",generation+1,'EDIT',revision,"receiptDigest",revision+interval '1 millisecond','Attempted V2 dependent edit',city,"calendarDate","requestDigest","receiptDigest" FROM "CountryPartnerStageOperation" WHERE "stageId"=${draft.id}`).rejects.toThrow('V2 judge assignment history');
   await expect(db.$executeRaw`INSERT INTO "CountryPartnerStageCalendarPublication" ("operationId","stageId","actorId","grantOperationId","grantReceiptDigest","seasonId","countryCode","seriesCode","stageNumber","sourceStageOperationId","sourceStageReceiptDigest","zonePolicyOperationId","zonePolicyReceiptDigest","previousRevision",revision,name,city,"calendarDate","localTime","timeZone","startsAt","releaseSha","requestDigest","receiptDigest") SELECT ${randomUUID()}::uuid,s."stageId",s."actorId",s."grantOperationId",s."grantReceiptDigest",s."seasonId",s."countryCode",s."seriesCode",s."stageNumber",s."operationId",s."receiptDigest",p."operationId",p."receiptDigest",s.revision,s.revision+interval '1 millisecond',s.name,s.city,s."calendarDate",'10:00','Europe/Minsk',(s."calendarDate"+time '10:00') AT TIME ZONE 'Europe/Minsk',p."releaseSha",s."requestDigest",s."receiptDigest" FROM "CountryPartnerStageOperation" s JOIN "CountryPartnerCalendarZonePolicy" p ON p."operationId"=${policy.revision}::uuid WHERE s."stageId"=${draft.id}`).rejects.toThrow('V2 judge assignment history');
   expect(await db.stage.findUnique({where:{id:draft.id}})).toMatchObject({status:'DRAFT'});
   expect(await db.stage.findUnique({where:{id:operated.stageId}})).toMatchObject({status:'PUBLISHED'});
   expect(await db.countryPartnerStageCalendarWithdrawal.count({where:{stageId:operated.stageId}})).toBe(0);
  };
  await checkBlocked();
  // Actual grant commits first while withdrawal waits on shared authority and
  // Stage locks; the fresh write-side history check must refuse cancellation.
  const competing=await publishNew('V2 grant and withdrawal race');
  await db.$executeRawUnsafe(`CREATE FUNCTION fixture_v2_grant_pause() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action='COUNTRY_JUDGE_V2_GRANTED' THEN PERFORM pg_sleep(0.4); END IF; RETURN NEW; END $$`);
  await db.$executeRawUnsafe('CREATE TRIGGER fixture_v2_grant_pause BEFORE INSERT ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION fixture_v2_grant_pause()');
  try{
   const pending=grant(competing.stageId);
   let observed=false;for(let i=0;i<80;i++){const rows=await db.$queryRaw<{sleeping:boolean}[]>`SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND wait_event='PgSleep' AND query LIKE '%INSERT INTO%AuditLog%') AS sleeping`;if(rows[0]?.sleeping){observed=true;break;}await new Promise(r=>setTimeout(r,10));}
   expect(observed).toBe(true);
   const withdrawalAttempt=auth(req().post(withdrawPath(competing.stageId)),b).send(withdrawInput(competing)).then(r=>r);
   const won=await pending;expect((await withdrawalAttempt).status).toBe(409);
   expect(await db.stage.findUnique({where:{id:competing.stageId}})).toMatchObject({status:'PUBLISHED'});
   expect((await revoke(won)).status).toBe('REVOKED_JUDGE_CALENDAR');
  }finally{await db.$executeRawUnsafe('DROP TRIGGER fixture_v2_grant_pause ON "AuditLog"');await db.$executeRawUnsafe('DROP FUNCTION fixture_v2_grant_pause()');}
  expect((await revoke(draftGrant)).status).toBe('REVOKED_JUDGE_CALENDAR');
  expect((await revoke(publishedGrant)).status).toBe('REVOKED_JUDGE_CALENDAR');
  await auth(req().get(own+'/'+publishedGrant.assignmentId+'/calendar'),outsider).expect(401);
  delete process.env[COUNTRY_JUDGE_V2_GATE];
  await checkBlocked();
 });
 it('concurrent direct withdrawal has exactly one winner; failed audit rolls back terminal transition and receipt',async()=>{
  const competing=await publishNew('Concurrent withdrawal');
  const r1=withdrawInput(competing,'One'),r2=withdrawInput(competing,'Two');
  const result=await Promise.all([auth(req().post(withdrawPath(competing.stageId)),a).send(r1),auth(req().post(withdrawPath(competing.stageId)),b).send(r2)]);
  expect(result.map(r=>r.status).sort((a,b)=>a-b)).toEqual([200,409]);
  await expect(db.$executeRaw`UPDATE "CountryPartnerStageCalendarWithdrawal" SET reason='Illegal' WHERE "stageId"=${competing.stageId}`).rejects.toThrow();
  // A legacy writer starts while the actual withdrawal transaction still
  // holds Stage and has inserted its receipt. It must not resurrect the event
  // after waiting for the terminal transition to commit.
  const interleaved=await publishNew('Legacy writer race');
  await db.$executeRawUnsafe(`CREATE FUNCTION fixture_country_withdraw_pause() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action='COUNTRY_PARTNER_CALENDAR_WITHDRAWN' THEN PERFORM pg_sleep(0.4); END IF; RETURN NEW; END $$`);
  await db.$executeRawUnsafe('CREATE TRIGGER fixture_country_withdraw_pause BEFORE INSERT ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION fixture_country_withdraw_pause()');
  try{
   const pending=auth(req().post(withdrawPath(interleaved.stageId)),a).send(withdrawInput(interleaved)).then(r=>r);
   let observed=false;for(let i=0;i<80;i++){const rows=await db.$queryRaw<{sleeping:boolean}[]>`SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND wait_event='PgSleep' AND query LIKE '%INSERT INTO%AuditLog%') AS sleeping`;if(rows[0]?.sleeping){observed=true;break;}await new Promise(r=>setTimeout(r,10));}
   expect(observed).toBe(true);
   const legacy=db.$executeRaw`UPDATE "Stage" SET status='PUBLISHED',"updatedAt"=${interleaved.revision}::timestamptz WHERE id=${interleaved.stageId}`;
   const legacyProof=expect(legacy).rejects.toThrow('cannot be resurrected');expect((await pending).status).toBe(200);await legacyProof;
   expect(await db.stage.findUnique({where:{id:interleaved.stageId}})).toMatchObject({status:'CANCELLED'});
  }finally{await db.$executeRawUnsafe('DROP TRIGGER fixture_country_withdraw_pause ON "AuditLog"');await db.$executeRawUnsafe('DROP FUNCTION fixture_country_withdraw_pause()');}

  const rollback=await publishNew('Rollback withdrawal');
  const before=await counts();await db.$executeRawUnsafe(`CREATE FUNCTION fixture_country_withdraw_audit_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action='COUNTRY_PARTNER_CALENDAR_WITHDRAWN' THEN RAISE EXCEPTION 'fixture rollback'; END IF; RETURN NEW; END $$`);
  await db.$executeRawUnsafe('CREATE TRIGGER fixture_country_withdraw_audit_failure BEFORE INSERT ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION fixture_country_withdraw_audit_failure()');
  try{await auth(req().post(withdrawPath(rollback.stageId)),b).send(withdrawInput(rollback)).expect(500);expect(await counts()).toEqual(before);expect(await db.stage.findUnique({where:{id:rollback.stageId}})).toMatchObject({status:'PUBLISHED',startsAt:new Date(rollback.startsAt)});}finally{await db.$executeRawUnsafe('DROP TRIGGER fixture_country_withdraw_audit_failure ON "AuditLog"');await db.$executeRawUnsafe('DROP FUNCTION fixture_country_withdraw_audit_failure()');}
 });
 it('confirmed deletion anonymizes withdrawal author, retaining original published and cancelled receipt and exact stage',async()=>{
  delete process.env[COUNTRY_CALENDAR_WITHDRAWAL_GATE];
  expect((await auth(req().get(withdrawPath(published.stageId)),a).expect(200)).body).toMatchObject({blocker:'ALREADY_WITHDRAWN',withdrawal:{receiptDigest:withdrawal.receiptDigest}});
  const preview=await deletion.preview('user',b,adminRequest);expect(preview.counts.countryPartnerCalendarWithdrawActs).toBeGreaterThanOrEqual(1);
  await deletion.remove('user',b,{confirmation:preview.label,fingerprint:preview.fingerprint},adminRequest);
  expect(await db.countryPartnerStageCalendarWithdrawal.findUnique({where:{stageId:published.stageId}})).toMatchObject({actorId:null,receiptDigest:withdrawal.receiptDigest});
  expect(await db.stage.findUnique({where:{id:published.stageId}})).toMatchObject({status:'CANCELLED',registrationOpen:false,startsAt:new Date(published.startsAt)});
  expect((await auth(req().get(publishPath(published.stageId)),a).expect(200)).body).toMatchObject({status:'CANCELLED',blocker:'ALREADY_WITHDRAWN',publication:{receiptDigest:published.receiptDigest}});
  expect((await auth(req().get(withdrawPath(published.stageId)),a).expect(200)).body.withdrawal.receiptDigest).toBe(withdrawal.receiptDigest);
 });
});
