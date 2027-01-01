import type {Prisma} from '../src/generated/prisma/client';
import {registerNationalSelfWithRepresentationEvidence,readHistoricalRegistrationRepresentation,readStageRegistrationRepresentationEvidence} from '../src/competition-contexts/athlete-registration-representation';
import {readInternationalFinalRepresentationLinkEvidence} from '../src/competition-contexts/final-representation-link-evidence';
import {readStageCancellationReconciliation} from '../src/competition-contexts/stage-cancellation-reconciliation';
import {readCountryNationalCancellationEvidence} from '../src/competition-contexts/country-national-cancellation-evidence';
import {readNationalFeeSportReconciliationHold} from '../src/entry-fees/national-fee-sport-reconciliation';
import {recordNationalFeeMutation} from '../src/entry-fees/national-fee-correction-writer';
import {readNationalFeeCorrectionPreview,planNationalFeeCorrectionPreview} from '../src/entry-fees/national-fee-correction-snapshot';
import type {NationalFeeRequest} from '../src/entry-fees/national-fee-correction-plan';
import {NationalIntakeV2Controller,NationalIntakeSelfV2Controller} from '../src/competition-contexts/national-intake-v2.controller';
import {createHash,randomUUID} from 'node:crypto';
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
const suite=process.env.USD_NATIONAL_INTAKE_V2_TEST==='1'?describe:describe.skip;
suite('national intake v2 actual HTTP/auth/PG18',()=>{
 let db:PrismaService,app:INestApplication,jwt:JwtService,deletion:AdminDeletionService;
 const admin='proposal-admin',admin2='proposal-admin2',a='proposal-partner-a',b='proposal-partner-b',judge='proposal-judge',outsider='proposal-outsider',kz='proposal-partner-kz';
 const owner='intake-owner',person='intake-person',car='intake-car';
 const season='proposal-season-by',foreign='proposal-season-kz',intSeason='proposal-season-int',stage='proposal-stage-by';
 const revA=randomUUID(),revB=randomUUID(),revJudge=randomUUID(),revKz=randomUUID(),password='Fixture-password-2027!',release='e'.repeat(40),tokens:Record<string,string>={};
 const previousCwd=process.cwd();let metadataDir:string|undefined;
 const gateKeys=[REGIONAL_STAFF_READ_GATE,REGIONAL_STAFF_READ_RELEASE,REGIONAL_STAFF_HOLD_GATE,PARTNER_EVENT_DRAFT_GATE,PARTNER_EVENT_DRAFT_RELEASE_SHA,COUNTRY_PARTNER_ADMIN_GATE,COUNTRY_PARTNER_ADMIN_RELEASE_SHA,'USD_FOREIGN_SEASON_DRAFT_RELEASE',COUNTRY_ZONE_POLICY_GATE,COUNTRY_ZONE_POLICY_SHA,COUNTRY_CALENDAR_PUBLICATION_GATE,COUNTRY_CALENDAR_PUBLICATION_SHA,'USD_PUBLIC_CALENDAR_RELEASE','USD_PUBLIC_CALENDAR_SERIES_CODES','USD_COUNTRY_STAGE_REGISTRATION','USD_COUNTRY_STAGE_REGISTRATION_RELEASE_SHA','USD_NATIONAL_INTAKE_V2','USD_NATIONAL_INTAKE_V2_RELEASE_SHA','USD_ENTRY_FEES_ENABLED','USD_NATIONAL_FEE_CORRECTION_PREVIEW','USD_NATIONAL_FEE_CORRECTION_PREVIEW_SHA','USD_NATIONAL_FEE_CORRECTION_WRITE','USD_NATIONAL_FEE_CORRECTION_WRITE_SHA'] as const,oldEnv=Object.fromEntries(gateKeys.map(k=>[k,process.env[k]]));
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
  const url=new URL(process.env.DATABASE_URL??'postgresql://invalid');if(!['postgresql:','postgres:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)||url.pathname!=='/usd_national_intake_v2'||url.search||url.hash||process.env.USD_VENUE_LAN_MODE==='true')throw Error('Use an empty disposable central loopback database');
  db=new PrismaService();const [server]=await db.$queryRaw<{database:string;version:number}[]>`SELECT current_database() AS database,current_setting('server_version_num')::int AS version`;if(server.database!=='usd_national_intake_v2'||server.version<180000||server.version>=190000||await db.user.count()||await db.stage.count()||await db.season.count()||await db.country.count({where:{code:'BY'}})||(await counts()).proposals||await db.countryPartnerStageCalendarPublication.count()||await db.countryPartnerCalendarZonePolicy.count())throw Error('Verified dedicated empty PostgreSQL 18 database required');
  metadataDir=mkdtempSync(join(tmpdir(),'usd-partner-event-release-'));writeFileSync(join(metadataDir,'usd-release.json'),JSON.stringify({revision:release}));process.chdir(metadataDir);
  process.env[REGIONAL_STAFF_READ_GATE]=REGIONAL_STAFF_READ_GATE_VALUE;process.env[REGIONAL_STAFF_READ_RELEASE]=release;process.env[REGIONAL_STAFF_HOLD_GATE]=REGIONAL_STAFF_HOLD_GATE_VALUE;process.env[PARTNER_EVENT_DRAFT_GATE]=PARTNER_EVENT_DRAFT_GATE_VALUE;process.env[PARTNER_EVENT_DRAFT_RELEASE_SHA]=release;process.env[COUNTRY_PARTNER_ADMIN_RELEASE_SHA]=release;process.env[COUNTRY_PARTNER_ADMIN_GATE]=COUNTRY_PARTNER_ADMIN_GATE_VALUE;process.env.USD_FOREIGN_SEASON_DRAFT_RELEASE='POST_CONTRACT_ROLLBACK_RETIRED_V1';process.env[COUNTRY_ZONE_POLICY_SHA]=release;process.env[COUNTRY_CALENDAR_PUBLICATION_SHA]=release;delete process.env[COUNTRY_ZONE_POLICY_GATE];delete process.env[COUNTRY_CALENDAR_PUBLICATION_GATE];delete process.env.USD_PUBLIC_CALENDAR_RELEASE;delete process.env.USD_PUBLIC_CALENDAR_SERIES_CODES;
  await db.country.create({data:{code:'BY',name:'Synthetic BY',currencyCode:'BYN',currencyExponent:2,isEnabled:true}});await db.competitionSeries.create({data:{code:'USD_BY',countryCode:'BY',name:'Synthetic BY',kind:'NATIONAL',isEnabled:true}});await db.country.update({where:{code:'KZ'},data:{isEnabled:true}});await db.competitionSeries.update({where:{code:'KZ'},data:{isEnabled:true}});
  for(const [id,seriesCode,year,status,isActive] of [[season,'USD_BY',new Date().getUTCFullYear(),'ACTIVE',true],[foreign,'KZ',2092,'ACTIVE',true],[intSeason,'INT',2093,'ACTIVE',true],['proposal-season-draft','USD_BY',2094,'DRAFT',false]] as const)await db.season.create({data:{id,seriesCode,year,name:id,status,isActive}});
  await db.stage.create({data:{id:stage,seasonId:season,name:'Synthetic published stage',stageNumber:1,date:new Date(Date.UTC(new Date().getUTCFullYear(),1,1,12)),status:'PUBLISHED',hostCountryCode:'BY'}});
  const passwordHash=await bcrypt.hash(password,4);for(const id of [admin,admin2,a,b,judge,outsider,kz])await db.user.create({data:{id,email:id+'@example.invalid',passwordHash,role:[admin,admin2].includes(id)?'ADMIN':'PARTICIPANT',emailVerifiedAt:new Date()}});
  for(const [userId,role,stageId,revision] of [[a,'PARTNER',null,revA],[b,'PARTNER',null,revB],[judge,'JUDGE',stage,revJudge]] as const)await db.regionalStaffAssignmentDraft.create({data:{userId,role,countryCode:'BY',seriesCode:'USD_BY',stageId,revision}});
  await db.regionalStaffAssignmentDraft.create({data:{userId:kz,role:'PARTNER',countryCode:'KZ',seriesCode:'KZ',stageId:null,revision:revKz}});
  jwt=new JwtService({secret:'disposable-partner-event-fixture-secret'});const authService=new AuthService(db,jwt,{} as never),never=()=>{throw Error('unauthorized handler was invoked');};
  deletion=new AdminDeletionService(db,new RecordsService(db),new ResultsRankingService(db),new MediaService(db));
  const mod=await Test.createTestingModule({controllers:[NationalIntakeV2Controller,NationalIntakeSelfV2Controller,CountryPartnerCalendarPublicationController,PublicCalendarV1Controller,CountryPartnerStagesController,PartnerEventDraftController,RegionalStaffActiveReadController,RegionalStaffActivationHoldController,AuthController,CompetitionContextsController,EntryFeeAdminController,ResultsController],providers:[{provide:PrismaService,useValue:db},{provide:AuthService,useValue:authService},{provide:CompetitionContextsService,useValue:{adminCatalog:never,createScopedStageDraft:never}},{provide:EntryFeeAdminService,useValue:{countries:never}},{provide:ResultsService,useValue:{findByStageAdmin:never,create:never}},{provide:ResultDeletionService,useValue:{}},{provide:BassRaceTextImportService,useValue:{preview:never}}]}).compile();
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

 const pathV2='/competition-contexts/partner/national-intake',self='/competition-contexts/national-intake/me';
 let event:string,openRevision:string,quoteBody:any,quote:any,payment:any,payment2:any;let extraBassClasses:string[]=[];const op=randomUUID(),op2=randomUUID();
 const correctionCred=(uid:string)=>{const p=jwt.verify<{sub:string;fid:string;exp:number}>(tokens[uid]);return {user:{sub:p.sub,role:'PARTICIPANT' as const,sportAuthorityMode:'SCOPED' as const},authenticatedSessionFamilyId:p.fid,authenticatedAccessExpiresAt:p.exp*1000};};
 let previewBefore:NationalFeeRequest;
 const created=async()=>({registrations:await db.registration.count(),numbers:await db.registrationNumber.count(),classes:await db.registrationClass.count(),cycles:await db.entryFeeParticipationCycle.count(),receipts:await db.entryFeeReceipt.count()});
 it('sets up an exact published national stage with explicit rules, active country partner and real configuration',async()=>{
   await calendarActivate(a,'PARTNER',null,revA);await auth(req().post(path(a))).send(await grantInput(a)).expect(200);await login(a);
   await calendarActivate(kz,'PARTNER',null,revKz,'KZ','KZ');await auth(req().post(path(kz))).send(await grantInput(kz)).expect(200);await login(kz);
   process.env[COUNTRY_ZONE_POLICY_GATE]=COUNTRY_ZONE_POLICY_VALUE;process.env[COUNTRY_CALENDAR_PUBLICATION_GATE]=COUNTRY_CALENDAR_PUBLICATION_VALUE;
   const zone=(await auth(req().post(policyPath())).send(zoneInput(['UTC'])).expect(200)).body;
   const day=new Date().toISOString().slice(0,10),target=(await auth(req().post(stages),a).send({...createInput('National intake today'),calendarDate:day}).expect(200)).body;event=target.id;
   const published=(await auth(req().post(publishPath(event)),a).send({operationId:randomUUID(),expectedRevision:target.revision,zonePolicyRevision:zone.revision,timeZone:'UTC',localTime:'23:59',startsAt:day+'T23:59:00Z'}).expect(200)).body;
   const targetId='legal-document-officialProtocolConsent-fixture',legal={legalApproved:true,legalVersion:'fixture-v1',ipName:'Synthetic owner',privacyText:'Synthetic privacy',consentText:'Synthetic consent',termsText:'Synthetic terms',documents:{officialProtocolConsent:{targetId,url:'/synthetic.docx'}}};
   const rules={id:'fixture-rules',blocks:[{type:'text',text:'Synthetic rules'}]};
   await db.siteSettings.upsert({where:{id:'default'},create:{id:'default',branding:{},homepage:{},stream:{},liveResults:{},navigation:{},contacts:{email:'test@example.invalid'},social:{},seo:{},legal,footer:{},registration:{rulesDocument:{published:rules}}},update:{legal,contacts:{email:'test@example.invalid'},registration:{rulesDocument:{published:rules}}}});
   writeFileSync(join(metadataDir!,'usd-national-intake-preview-policy.json'),JSON.stringify({releaseRevision:release,countries:[{countryCode:'BY',seriesCode:'USD_BY',legalVersion:'fixture-v1',protocolVersion:'fixture-v1@'+targetId,rulesRevision:'fixture-rules',legalEvidenceDigest:'a'.repeat(64)}]}));
   process.env.USD_COUNTRY_STAGE_REGISTRATION='country-stage-registration-v1';process.env.USD_COUNTRY_STAGE_REGISTRATION_RELEASE_SHA=release;
   const d=await db.direction.create({data:{name:'Synthetic direction'}}),c=await db.class.create({data:{name:'Synthetic class',code:'INTAKE_V2_TEST',directionId:d.id}});
   const d2=await db.direction.create({data:{name:'Second synthetic direction'}}),c2=await db.class.create({data:{name:'Second class',code:'INTAKE_V2_TEST2',directionId:d2.id}});
   if(process.env.USD_NATIONAL_BASSRACE_NUMBER_TEST==='1'){
    const brName=await db.class.create({data:{name:'Басс-рейс 139.9',code:'INTAKE_CYRILLIC',directionId:d.id}});
    const brCode=await db.class.create({data:{name:'129.9',code:'INTAKE_BASS_RACE_129',directionId:d.id}});
    extraBassClasses=[brName.id,brCode.id];
   }
   const opened=(await auth(req().post(stages+'/'+event+'/registration-setup'),a).send({operationId:randomUUID(),expectedRevision:published.revision,action:'OPEN',classes:[{classId:c.id,participantLimit:12},{classId:c2.id,participantLimit:12},...extraBassClasses.map(classId=>({classId,participantLimit:12}))],registrationStartsAt:new Date(Date.now()-86400000).toISOString(),registrationEndsAt:day+'T23:59:00.000Z'}).expect(200)).body;openRevision=opened.revision;
   await db.participant.create({data:{id:person,firstName:'Synthetic',lastName:'Athlete',usdIdToken:'f'.repeat(48),birthDate:new Date('1990-01-01')}});
   const now=new Date(),passwordHash=await bcrypt.hash(password,4);
   await db.user.create({data:{id:owner,email:owner+'@example.invalid',passwordHash,role:'PARTICIPANT',participantId:person,emailVerifiedAt:now,privacyConsentAt:now,privacyConsentVersion:'privacy-vfixture-v1',termsAcceptedAt:now,termsVersion:'terms-vfixture-v1',protocolConsentAt:now,protocolConsentVersion:'protocol-vfixture-v1@'+targetId}});
   await login(owner);await db.car.create({data:{id:car,participantId:person,brand:'Synthetic',model:'Car',registrationNumber:'PRIVATE-1'}});
   const config=await db.carConfiguration.create({data:{carId:car,name:'Synthetic real config',versions:{create:{version:1}}},include:{versions:true}});
   await db.countryEntryFeeTariffVersion.create({data:{id:'intake-v2-tariff',countryCode:'BY',currencyCode:'BYN',currencyExponent:2,revision:1,enabled:true,baseMinor:200000n,additionalClassMinor:100000n}});
   await db.countryEntryFeeTariffCurrent.create({data:{countryCode:'BY',currencyCode:'BYN',currencyExponent:2,versionId:'intake-v2-tariff'}});
   quoteBody={stageId:event,participantId:person,carId:car,classIds:[c.id,c2.id],configurationVersionId:config.versions[0].id};
 });
 it('fails closed until release gate, refuses another country and foreign owner, no reservation on quote',async()=>{
   const before=await created();await auth(req().post(pathV2+'/quote'),a).send(quoteBody).expect(503);
   process.env.USD_ENTRY_FEES_ENABLED='1';process.env.USD_NATIONAL_INTAKE_V2='national-intake-v2';process.env.USD_NATIONAL_INTAKE_V2_RELEASE_SHA=release;
   await auth(req().post(pathV2+'/quote'),kz).send(quoteBody).expect(404);await auth(req().post(self+'/quote'),outsider).send(quoteBody).expect(403);
   const options=(await auth(req().get(self+'/options?stageId='+event),owner).expect(200)).body;expect(options).toMatchObject({participant:{id:person},registrationAuthorized:true,paymentAuthorized:false});
   quote=(await auth(req().post(self+'/quote'),owner).send(quoteBody).expect(200)).body;expect(quote).toMatchObject({totalMinor:'300000',currencyCode:'BYN',seriesCode:'USD_BY'});
   expect((await auth(req().post(pathV2+'/lookup'),a).send({stageId:event,query:'f'.repeat(48)}).expect(200)).body).toMatchObject({participant:{id:person},registrations:[]});
   expect(await created()).toEqual(before);
 });
 it('self registration creates real fee snapshot and number once, no cash receipt, stale and cross-user attempts fail',async()=>{
   const body={...quoteBody,operationId:op,quoteDigest:quote.quoteDigest,rulesAccepted:true};
   await auth(req().post(self+'/register'),owner).send({...body,quoteDigest:'a'.repeat(64)}).expect(409);
   const registered=(await auth(req().post(self+'/register'),owner).send(body).expect(200)).body;
   expect(registered).toMatchObject({registrationId:op,participantNumber:1,totalMinor:'300000',paidMinor:'0',dueMinor:'300000',paymentAuthorized:false,replayed:false});
   expect((await auth(req().post(self+'/register'),owner).send(body).expect(200)).body.replayed).toBe(true);
   await auth(req().post(self+'/register'),owner).send({...body,operationId:randomUUID()}).expect(409);
   expect(await db.entryFeeReceipt.count()).toBe(0);
   expect(await db.registration.findUnique({where:{id:op}})).toMatchObject({source:'PRE_REGISTRATION',rulesAcceptedAt:expect.any(Date)});
   payment={stageId:event,registrationId:op,operationId:randomUUID(),assessmentRevision:registered.assessmentRevision,quoteDigest:registered.quoteDigest,tender:'CASH',amountMinor:'300000',confirmed:true};
 });
 it('on-site partner uses actual configuration and frozen local price; tariff edits require a fresh quote',async()=>{
   const car2='intake-car-two';await db.car.create({data:{id:car2,participantId:person,brand:'Synthetic',model:'Second Car',registrationNumber:'PRIVATE-2'}});
   const config=await db.carConfiguration.create({data:{carId:car2,name:'Second real config',versions:{create:{version:1}}},include:{versions:true}});
   const input={...quoteBody,carId:car2,configurationVersionId:config.versions[0].id};
   await auth(req().post(pathV2+'/quote'),a).send({...input,configurationVersionId:null}).expect(400);
   const quoted=(await auth(req().post(pathV2+'/quote'),a).send(input).expect(200)).body;expect(quoted.totalMinor).toBe('300000');
   await db.countryEntryFeeTariffVersion.create({data:{id:'intake-v2-new-tariff',countryCode:'BY',currencyCode:'BYN',currencyExponent:2,revision:2,enabled:true,baseMinor:250000n,additionalClassMinor:100000n}});
   await db.countryEntryFeeTariffCurrent.update({where:{countryCode:'BY'},data:{versionId:'intake-v2-new-tariff'}});
   await auth(req().post(pathV2+'/register'),a).send({...input,operationId:op2,quoteDigest:quoted.quoteDigest,rulesAccepted:true}).expect(409);
   const updated=(await auth(req().post(pathV2+'/quote'),a).send(input).expect(200)).body;expect(updated.totalMinor).toBe('350000');
   const registered=(await auth(req().post(pathV2+'/register'),a).send({...input,operationId:op2,quoteDigest:updated.quoteDigest,rulesAccepted:true}).expect(200)).body;
   expect(registered).toMatchObject({registrationId:op2,participantNumber:2,paidMinor:'0',dueMinor:'350000',paymentAuthorized:true});
   const original=(await auth(req().post(pathV2+'/details'),a).send({stageId:event,registrationId:op}).expect(200)).body;
   expect(original).toMatchObject({totalMinor:'300000',paidMinor:'0'});
   expect(await db.registration.findUnique({where:{id:op2}})).toMatchObject({source:'ON_SITE'});
   payment2={stageId:event,registrationId:op2,operationId:randomUUID(),assessmentRevision:registered.assessmentRevision,quoteDigest:registered.quoteDigest,tender:'BANK_TRANSFER',amountMinor:'350000',confirmed:true};
 });
 if(process.env.USD_NATIONAL_BASSRACE_NUMBER_TEST==='1')it('real national registration with Cyrillic and code-only BassRace uses independent numbers even in a generic shared direction',async()=>{
   const mixedCar=await db.car.create({data:{participantId:person,brand:'Synthetic',model:'Mixed classes',registrationNumber:'PRIVATE-MIXED'}});
   const config=await db.carConfiguration.create({data:{carId:mixedCar.id,name:'Synthetic mixed config',versions:{create:{version:1,audioComponents:{create:{direction:'SUB',type:'SUBWOOFER',brand:'Synthetic',model:'Sub',quantity:1}}}}},include:{versions:true}});
   const input={...quoteBody,carId:mixedCar.id,configurationVersionId:config.versions[0].id,classIds:[...quoteBody.classIds,...extraBassClasses]};
   const q=(await auth(req().post(pathV2+'/quote'),a).send(input).expect(200)).body;
   expect(q.totalMinor).toBe('550000');const operationId=randomUUID();
   await auth(req().post(pathV2+'/register'),a).send({...input,operationId,quoteDigest:q.quoteDigest,rulesAccepted:true}).expect(200);
   const actual=await db.registrationClass.findMany({where:{registrationId:operationId},include:{number:true}});
   expect(actual).toHaveLength(4);expect(actual.find(x=>x.classId===extraBassClasses[0])?.number.isPrimary).toBe(true);
   expect(actual.find(x=>x.classId===extraBassClasses[1])?.number.isPrimary).toBe(false);
   expect(new Set(actual.map(x=>x.numberId)).size).toBe(2);expect(await db.entryFeeReceipt.count()).toBe(0);
 });
 const representationTest=process.env.USD_ATHLETE_REPRESENTATION_CAPTURE_TEST==='1'?it:it.skip;
 representationTest('captures explicit future national self representation from the exact registration insert; no retroactive or public authority',async()=>{
   const keys=['USD_ATHLETE_REPRESENTATION_CAPTURE','USD_ATHLETE_REPRESENTATION_CAPTURE_RELEASE_SHA','USD_ATHLETE_REPRESENTATION_CAPTURE_POLICY_SHA256'] as const;
   const priorEnv=Object.fromEntries(keys.map(k=>[k,process.env[k]]));
   const repPerson='representation-fixture-private-person',repOwner='representation-fixture-private-owner';
   const now=new Date(),declRev=randomUUID();
   await db.participant.create({data:{id:repPerson,firstName:'Synthetic',lastName:'Rep',birthDate:new Date('1991-01-01')}});
   await db.user.create({data:{id:repOwner,email:repOwner+'@example.invalid',passwordHash:await bcrypt.hash(password,4),role:'PARTICIPANT',participantId:repPerson,emailVerifiedAt:now,privacyConsentAt:now,privacyConsentVersion:'privacy-vfixture-v1',termsAcceptedAt:now,termsVersion:'terms-vfixture-v1',protocolConsentAt:now,protocolConsentVersion:'protocol-vfixture-v1@legal-document-officialProtocolConsent-fixture'}});
   await db.athleteCountryRepresentation.create({data:{participantId:repPerson,userId:repOwner,countryCode:'KZ',revision:declRev,declaredAt:new Date(now.getTime()-2000)}});
   await login(repOwner);
   const cred={...correctionCred(repOwner),user:{...correctionCred(repOwner).user,participantId:repPerson}};
   const makeInput=async(id:string)=>{
    await db.car.create({data:{id,participantId:repPerson,brand:'Synthetic',model:'Rep car',registrationNumber:'PRIVATE-REP-'+id}});
    const cfg=await db.carConfiguration.create({data:{carId:id,name:'Synthetic rep configuration',versions:{create:{version:1}}},include:{versions:true}});
    const input={...quoteBody,participantId:repPerson,carId:id,classIds:[quoteBody.classIds[0]],configurationVersionId:cfg.versions[0].id};
    const q=(await auth(req().post(self+'/quote'),repOwner).send(input).expect(200)).body;
    return {...input,operationId:randomUUID(),quoteDigest:q.quoteDigest,rulesAccepted:true};
   };
   const ordinary=await makeInput('rep-ordinary-car'),captured=await makeInput('rep-captured-car');
   const scope=(registrationId:string)=>({registrationId,stageId:event,seasonId:season,seriesCode:'USD_BY',hostCountryCode:'BY',year:new Date().getUTCFullYear()});
   const read=(target=scope(captured.operationId))=>db.$transaction(async tx=>{await tx.$executeRaw`SET TRANSACTION READ ONLY`;return readHistoricalRegistrationRepresentation(tx,target);},{isolationLevel:'RepeatableRead'});
   const policyFile=join(metadataDir!,'usd-athlete-representation-capture-policy.json');
   const policy={version:1,releaseRevision:release,purpose:'PRIVATE_EVENT_REPRESENTATION_CAPTURE_ONLY',decision:'APPROVED',stageId:event,seasonId:season,seasonYear:new Date().getUTCFullYear(),seriesCode:'USD_BY',hostCountryCode:'BY',captureConsentVersion:'synthetic-event-representation-v1',privacyConsentVersion:'privacy-vfixture-v1',retentionPolicyDigest:'d'.repeat(64)};
   const bytes=JSON.stringify(policy),policyDigest=createHash('sha256').update(bytes).digest('hex');
   const affirmation={affirmed:true,representedCountryCode:'KZ',expectedDeclarationRevision:declRev,expectedPolicyDigest:policyDigest,captureConsentVersion:policy.captureConsentVersion};
   try{
    for(const k of keys)delete process.env[k];
    await expect(registerNationalSelfWithRepresentationEvidence(db,cred,captured,affirmation)).rejects.toMatchObject({status:503});
    expect(await db.registration.findUnique({where:{id:captured.operationId}})).toBeNull();
    writeFileSync(policyFile,bytes);process.env[keys[0]]='national-self-registration-v1';process.env[keys[1]]=release;process.env[keys[2]]=policyDigest;
    // Ordinary HTTP remains ordinary even when an independent dormant capture
    // policy exists and the owner has a current declaration.
    await auth(req().post(self+'/register'),repOwner).send(ordinary).expect(200);
    expect(await read(scope(ordinary.operationId))).toMatchObject({status:'HOLD_NO_EVENT_REPRESENTATION_RECEIPT',evidence:null});
    await expect(registerNationalSelfWithRepresentationEvidence(db,cred,ordinary,affirmation)).rejects.toMatchObject({status:409});
    expect(await db.athleteRegistrationRepresentationReceipt.count()).toBe(0);
    await expect(registerNationalSelfWithRepresentationEvidence(db,cred,captured,{...affirmation,affirmed:false})).rejects.toMatchObject({status:400});
    await expect(registerNationalSelfWithRepresentationEvidence(db,cred,captured,{...affirmation,expectedPolicyDigest:'f'.repeat(64)})).rejects.toMatchObject({status:409});
    await expect(registerNationalSelfWithRepresentationEvidence(db,correctionCred(a),captured,affirmation)).rejects.toMatchObject({status:403});
    await expect(registerNationalSelfWithRepresentationEvidence(db,cred,captured,{...affirmation,expectedDeclarationRevision:randomUUID()})).rejects.toBeDefined();
    expect(await db.registration.findUnique({where:{id:captured.operationId}})).toBeNull();
    expect(await db.athleteRegistrationRepresentationPending.count()).toBe(0);
    const result=await registerNationalSelfWithRepresentationEvidence(db,cred,captured,affirmation);
    expect(result.registration).toMatchObject({registrationId:captured.operationId,replayed:false,paymentAuthorized:false});
    expect(result.representationReceipt).toMatchObject({status:'EVIDENCE_RECORDED',capturePolicyPinnedAtWrite:true,qualificationAuthorized:false,publicRepresentationAuthorized:false,awardAuthorized:false});
    const history=await read();expect(history).toMatchObject({status:'EVENT_REPRESENTATION_EVIDENCE_VERIFIED',evidence:{representedCountryCode:'KZ',declarationRevision:declRev,capturePolicyDigest:policyDigest,receiptDigest:result.representationReceipt.receiptDigest},capturePolicyApprovalProven:false,actualEventParticipationProven:false,identityOrCitizenshipProven:false,qualificationAuthorized:false,publicRepresentationAuthorized:false,awardAuthorized:false});
    const admission=await db.countryNationalAdmissionWitness.findUniqueOrThrow({where:{registrationId:captured.operationId}});
    expect(history.evidence?.admissionReceiptDigest).toBe(admission.receiptDigest);
    expect(JSON.stringify(history)).not.toContain(repOwner);expect(JSON.stringify(history)).not.toContain(repPerson);
    expect(await db.athleteRegistrationRepresentationPending.count()).toBe(0);expect(await db.athleteRegistrationRepresentationReceipt.count()).toBe(1);
    const readCoverage=()=>db.$transaction(async tx=>{await tx.$executeRaw`SET TRANSACTION READ ONLY`;return readStageRegistrationRepresentationEvidence(tx,{stageId:event,seasonId:season,seriesCode:'USD_BY',hostCountryCode:'BY',countryCode:'BY',year:policy.seasonYear});},{isolationLevel:'RepeatableRead'});
    const coverage=await readCoverage();
    expect(coverage).toMatchObject({status:'HOLD_POLICY_ARCHIVE_AND_QUALIFICATION_RULES',activeRegistrationReceiptEvidence:1,activeRegistrationsWithoutReceipt:coverage.activeRegistrations-1,capturePolicyApprovalProven:false,actualEventParticipationProven:false,qualificationAuthorized:false});
    expect(JSON.stringify(coverage)).not.toContain(captured.operationId);expect(JSON.stringify(coverage)).not.toContain(repOwner);
    // Transaction-local markers are cleared before an unrelated ordinary V2
    // admission, even while the independently pinned test policy stays set.
    const laterOrdinary=await makeInput('rep-later-ordinary-car');
    await auth(req().post(self+'/register'),repOwner).send(laterOrdinary).expect(200);
    expect(await read(scope(laterOrdinary.operationId))).toMatchObject({status:'HOLD_NO_EVENT_REPRESENTATION_RECEIPT'});
    expect((await readCoverage()).activeRegistrationReceiptEvidence).toBe(1);
    // If the actual V2 intake transaction aborts after finalizing the receipt,
    // both the registration/admission and representation evidence roll back.
    const abort=await makeInput('rep-rollback-car');
    const failingTransaction=async<T>(run:(tx:Prisma.TransactionClient)=>Promise<T>,options?:{maxWait?:number;timeout?:number;isolationLevel?:Prisma.TransactionIsolationLevel})=>db.$transaction(async tx=>{
     await run(tx);
     expect(await tx.athleteRegistrationRepresentationReceipt.findUnique({where:{registrationId:abort.operationId}})).not.toBeNull();
     throw Error('fixture rollback after actual representation capture');
    },options);
    await expect(registerNationalSelfWithRepresentationEvidence({$transaction:failingTransaction as PrismaService['$transaction']},cred,abort,affirmation)).rejects.toThrow('fixture rollback after actual representation capture');
    expect(await db.registration.findUnique({where:{id:abort.operationId}})).toBeNull();
    expect(await db.countryNationalAdmissionWitness.findUnique({where:{registrationId:abort.operationId}})).toBeNull();
    expect(await db.athleteRegistrationRepresentationReceipt.count()).toBe(1);
    expect(await db.athleteRegistrationRepresentationPending.count()).toBe(0);
    // A forged raw intent alone can neither finish a historical receipt nor
    // leave a pending marker behind: the actual new admission is mandatory.
    const unfinished=await makeInput('rep-unfinished-car');
    const original=await db.registration.findUniqueOrThrow({where:{id:captured.operationId}});
    const intent={version:1,registrationId:unfinished.operationId,participantId:repPerson,actorId:repOwner,stageId:event,seasonId:season,seasonYear:policy.seasonYear,seriesCode:'USD_BY',hostCountryCode:'BY',representedCountryCode:'KZ',declarationRevision:declRev,capturePolicyDigest:'e'.repeat(64),retentionPolicyDigest:policy.retentionPolicyDigest,captureConsentVersion:policy.captureConsentVersion,privacyConsentVersion:policy.privacyConsentVersion,releaseSha:release};
    await expect(db.$transaction(async tx=>{
     await tx.$queryRaw`SELECT set_config('usd.athlete_rep_capture_intent',${JSON.stringify(intent)},true)`;
     await tx.registration.create({data:{id:unfinished.operationId,stageId:event,participantId:repPerson,carId:unfinished.carId,configurationVersionId:unfinished.configurationVersionId,configurationSnapshot:{},participantNumber:999,source:'PRE_REGISTRATION',rulesAcceptedAt:new Date(),rulesVersion:original.rulesVersion,privacyConsentAt:original.privacyConsentAt,privacyConsentVersion:original.privacyConsentVersion,termsAcceptedAt:original.termsAcceptedAt,termsVersion:original.termsVersion,protocolConsentAt:original.protocolConsentAt,protocolConsentVersion:original.protocolConsentVersion,consentCapturedByUserId:repOwner}});
     expect(await tx.athleteRegistrationRepresentationPending.findUnique({where:{registrationId:unfinished.operationId}})).not.toBeNull();
    },{isolationLevel:'ReadCommitted'})).rejects.toBeDefined();
    expect(await db.registration.findUnique({where:{id:unfinished.operationId}})).toBeNull();
    expect(await db.athleteRegistrationRepresentationPending.count()).toBe(0);
    await expect(read({...scope(captured.operationId),hostCountryCode:'KZ'})).rejects.toMatchObject({status:409});
    await expect(read({...scope(captured.operationId),year:policy.seasonYear+1})).rejects.toMatchObject({status:409});
    await expect(db.$transaction(tx=>readHistoricalRegistrationRepresentation(tx,scope(captured.operationId)),{isolationLevel:'RepeatableRead'})).rejects.toMatchObject({status:409});
    const coverageBeforeMutable=await readCoverage();
    await db.athleteCountryRepresentation.update({where:{participantId:repPerson},data:{countryCode:'RU',revision:randomUUID(),declaredAt:new Date()}});
    expect(await read()).toEqual(history);expect(await readCoverage()).toEqual(coverageBeforeMutable);
    expect((await registerNationalSelfWithRepresentationEvidence(db,cred,captured,affirmation)).registration.replayed).toBe(true);
    await db.athleteCountryRepresentation.delete({where:{participantId:repPerson}});expect(await read()).toEqual(history);expect(await readCoverage()).toEqual(coverageBeforeMutable);
    // Direct pending/receipt SQL cannot manufacture a late historical capture.
    await expect(db.$executeRaw`INSERT INTO "AthleteRegistrationRepresentationPending"("registrationId") VALUES (${ordinary.operationId})`).rejects.toThrow('representation capture pending state is internal only');
    await expect(db.$executeRaw`INSERT INTO "AthleteRegistrationRepresentationReceipt"("registrationId") VALUES (${ordinary.operationId})`).rejects.toThrow('representation receipt requires actual admission insert');
    await expect(db.athleteRegistrationRepresentationReceipt.update({where:{registrationId:captured.operationId},data:{representedCountryCode:'RU'}})).rejects.toBeDefined();
    await expect(db.athleteRegistrationRepresentationReceipt.delete({where:{registrationId:captured.operationId}})).rejects.toBeDefined();
    await expect(db.$transaction(async tx=>{await tx.$executeRawUnsafe('TRUNCATE TABLE "AthleteRegistrationRepresentationReceipt"');throw Error('unexpected truncate');})).rejects.toThrow('historical representation receipt immutable');
    expect(await read()).toEqual(history);
   }finally{for(const k of keys){if(priorEnv[k]===undefined)delete process.env[k];else process.env[k]=priorEnv[k];}rmSync(policyFile,{force:true});}
 });

 it('close blocks new intake; partner lookup recovers existing registration and exact unpaid balance; concurrent cash/transfer records only once',async()=>{
   await auth(req().post(stages+'/'+event+'/registration-setup'),a).send({operationId:randomUUID(),expectedRevision:openRevision,action:'CLOSE'}).expect(200);
   const lookup=(await auth(req().post(pathV2+'/lookup'),a).send({stageId:event,query:'f'.repeat(48)}).expect(200)).body;
   expect(lookup.registrations).toEqual(expect.arrayContaining([expect.objectContaining({registrationId:op,paidMinor:'0',dueMinor:'300000',paymentAuthorized:true}),expect.objectContaining({registrationId:op2,paidMinor:'0',dueMinor:'350000',paymentAuthorized:true})]));
   const loc={stageId:event,registrationId:op,operationId:randomUUID()};
   await expect(readNationalFeeCorrectionPreview(db,correctionCred(a),loc)).rejects.toMatchObject({status:503});
   process.env.USD_NATIONAL_FEE_CORRECTION_PREVIEW='national-fee-correction-preview-v1';process.env.USD_NATIONAL_FEE_CORRECTION_PREVIEW_SHA=release;
   const before=await readNationalFeeCorrectionPreview(db,correctionCred(a),loc);
   expect(before).toMatchObject({status:'HOLD',collections:[],moneyMovementAuthorized:false,mutationAuthorized:false});
   previewBefore={...before,kind:'CANCEL'} as NationalFeeRequest;
   await expect(readNationalFeeCorrectionPreview(db,correctionCred(kz),loc)).rejects.toMatchObject({status:404});
   await expect(readNationalFeeCorrectionPreview(db,correctionCred(a),{...loc,stageId:stage})).rejects.toBeDefined();
   await auth(req().post(pathV2+'/payment'),kz).send(payment).expect(404);
   await auth(req().post(pathV2+'/payment'),owner).send(payment).expect(403);
   await auth(req().post(pathV2+'/payment'),a).send({...payment,amountMinor:'1'}).expect(409);
   const responses=await Promise.all([auth(req().post(pathV2+'/payment'),a).send(payment),auth(req().post(pathV2+'/payment'),a).send({...payment,operationId:randomUUID(),tender:'BANK_TRANSFER'})]);expect(responses.map(r=>r.status).sort()).toEqual([200,409]);
   expect(await db.entryFeeReceipt.count()).toBe(1);
   const details=(await auth(req().post(pathV2+'/details'),a).send({stageId:event,registrationId:op}).expect(200)).body;
   expect(details).toMatchObject({paidMinor:'300000',dueMinor:'0',paymentAuthorized:false});
   const winner=(await db.entryFeeReceipt.findFirst())!;
   if(winner.operationId===payment.operationId)expect((await auth(req().post(pathV2+'/payment'),a).send(payment).expect(200)).body.replayed).toBe(true);
   expect(await db.entryFeeReceipt.count()).toBe(1);
   const bank=(await auth(req().post(pathV2+'/payment'),a).send(payment2).expect(200)).body;expect(bank).toMatchObject({registrationId:op2,paidMinor:'350000',dueMinor:'0',paymentAuthorized:false});
   expect((await db.entryFeeReceipt.findUnique({where:{operationId:payment2.operationId}}))?.tender).toBe('BANK_TRANSFER');
   expect((await auth(req().post(pathV2+'/payment'),a).send(payment2).expect(200)).body.replayed).toBe(true);expect(await db.entryFeeReceipt.count()).toBe(2);
 });
 it('unmounted correction snapshot uses real ledger, exact scoped grant, duplicate UUID and stale protection; no writes',async()=>{
   const before=await created(), auditBefore=await db.auditLog.count();
   expect(await planNationalFeeCorrectionPreview(db,correctionCred(a),previewBefore)).toMatchObject({status:'DENIED',reason:'STALE_SNAPSHOT'});
   const loc={stageId:event,registrationId:op2,operationId:randomUUID()};
   const p=await readNationalFeeCorrectionPreview(db,correctionCred(a),loc);
   expect(p).toMatchObject({status:'HOLD',moneyMovementAuthorized:false,mutationAuthorized:false,cancellation:{reason:'PAID_CANCELLATION_HOLD'},collections:[{id:payment2.operationId,amountMinor:'350000',tender:'BANK_TRANSFER'}]});
   const q={...p,kind:'REFUND',originalCollectionId:payment2.operationId,amountMinor:'350000',tender:'BANK_TRANSFER'} as NationalFeeRequest;
   expect(await planNationalFeeCorrectionPreview(db,correctionCred(a),q)).toMatchObject({status:'HOLD',maxAdjustableMinor:'350000',moneyMovementAuthorized:false,mutationAuthorized:false});
   expect(await planNationalFeeCorrectionPreview(db,correctionCred(a),{...q,amountMinor:'350001'} as NationalFeeRequest)).toMatchObject({status:'DENIED',reason:'ADJUSTMENT_EXCEEDS_BALANCE'});
   const duplicate=await readNationalFeeCorrectionPreview(db,correctionCred(a),{...loc,operationId:payment2.operationId});
   expect(duplicate).toMatchObject({status:'DENIED',reason:'DUPLICATE_OPERATION'});
   const foreignOp=(await db.entryFeeReceipt.findFirst({where:{operationId:{not:payment2.operationId}}}))!.operationId;
   expect(await readNationalFeeCorrectionPreview(db,correctionCred(a),{...loc,operationId:foreignOp})).toMatchObject({status:'DENIED',reason:'DUPLICATE_OPERATION'});
   await expect(readNationalFeeCorrectionPreview(db,correctionCred(kz),loc)).rejects.toMatchObject({status:404});
   await expect(readNationalFeeCorrectionPreview(db,correctionCred(a),{...loc,registrationId:'missing-registration'})).rejects.toMatchObject({status:404});
   expect(await created()).toEqual(before);expect(await db.auditLog.count()).toBe(auditBefore);
 });
 const feeMutationTest=process.env.USD_NATIONAL_FEE_MUTATION_TEST==='1'?it:it.skip;
 const mutationInput=(p:any,extra:Record<string,unknown>)=>({
   stageId:p.stageId,seasonId:p.seasonId,countryCode:p.countryCode,seriesCode:p.seriesCode,registrationId:p.registrationId,currencyCode:p.currencyCode,currencyExponent:p.currencyExponent,cycleId:p.cycleId,assessmentId:p.assessmentId,assessmentRevision:p.assessmentRevision,admissionReceiptDigest:p.admissionReceiptDigest,expectedSnapshotDigest:p.expectedSnapshotDigest,operationId:p.operationId,reason:'Synthetic accounting correction',confirmed:true,...extra,
 });
 const correctionPolicy=(operations:string[])=>writeFileSync(join(metadataDir!,'usd-national-fee-correction-policy.json'),JSON.stringify({releaseRevision:release,countries:[{countryCode:'BY',seriesCode:'USD_BY',legalEvidenceDigest:'a'.repeat(64),operationPolicyDigest:'b'.repeat(64),operations}]}));
 let reversal:Record<string,unknown>,refund:Record<string,unknown>,cancellation:Record<string,unknown>;
 feeMutationTest('fee writer disabled, exact separate policy, raw unversioned adjustment refused and rollback on audit failure',async()=>{
   const before=await created(),mutations=await db.countryNationalFeeMutation.count();
   const loc={stageId:event,registrationId:op2,operationId:randomUUID()},p=await readNationalFeeCorrectionPreview(db,correctionCred(a),loc);
   reversal=mutationInput(p,{kind:'CORRECTION_REVERSAL',originalCollectionId:payment2.operationId,amountMinor:'100000',evidenceRef:'fixture-correction'});
   await expect(recordNationalFeeMutation(db,correctionCred(a),reversal)).rejects.toMatchObject({status:503});
   process.env.USD_NATIONAL_FEE_CORRECTION_WRITE='national-fee-correction-write-v1';process.env.USD_NATIONAL_FEE_CORRECTION_WRITE_SHA=release;
   await expect(recordNationalFeeMutation(db,correctionCred(a),reversal)).rejects.toMatchObject({status:409});
   correctionPolicy(['REFUND']);
   await expect(recordNationalFeeMutation(db,correctionCred(a),reversal)).rejects.toMatchObject({status:409});
   correctionPolicy(['REFUND','CORRECTION_REVERSAL','CANCEL']);
   await expect(recordNationalFeeMutation(db,correctionCred(kz),reversal)).rejects.toMatchObject({status:404});
   await expect(recordNationalFeeMutation(db,correctionCred(a),{...reversal,amountMinor:'350001'})).rejects.toMatchObject({status:409});
   await expect(recordNationalFeeMutation(db,correctionCred(a),{...reversal,confirmed:false})).rejects.toMatchObject({status:400});
   const original=await db.entryFeeReceipt.findUniqueOrThrow({where:{operationId:payment2.operationId}});
   const rawOp=randomUUID();
   await expect(db.entryFeeReceipt.create({data:{id:rawOp,operationId:rawOp,requestDigest:'a'.repeat(64),cycleId:original.cycleId,assessmentId:original.assessmentId,assessmentRevision:1,kind:'CORRECTION_REVERSAL',amountMinor:1n,actorId:a,evidenceRef:'raw-fixture',reason:'raw bypass',originalCollectionId:original.id,originalKind:'COLLECTION'}})).rejects.toBeDefined();
   for(const tender of ['CASH','CARD'] as const){
    const untracked=randomUUID();
    await expect(db.entryFeeReceipt.create({data:{id:untracked,operationId:untracked,requestDigest:'a'.repeat(64),cycleId:original.cycleId,assessmentId:original.assessmentId,assessmentRevision:1,kind:'COLLECTION',amountMinor:1n,actorId:a,tender,occurredAt:new Date(),evidenceRef:untracked}})).rejects.toBeDefined();
   }
   await expect(db.registration.update({where:{id:op2},data:{status:'CANCELLED'}})).rejects.toBeDefined();
   // An actual transaction failure after receipt + mutation insertion must
   // roll everything back, not leave a partial version or accounting change.
   await db.$executeRawUnsafe(`CREATE FUNCTION usd_fixture_fee_audit_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action='NATIONAL_FEE_CORRECTION_REVERSAL' THEN RAISE EXCEPTION 'synthetic rollback fixture'; END IF; RETURN NEW; END $$`);
   await db.$executeRawUnsafe(`CREATE TRIGGER "usd_fixture_fee_audit_fail" BEFORE INSERT ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION usd_fixture_fee_audit_fail()`);
   try{await expect(recordNationalFeeMutation(db,correctionCred(a),reversal)).rejects.toBeDefined();}
   finally{await db.$executeRawUnsafe('DROP TRIGGER "usd_fixture_fee_audit_fail" ON "AuditLog"');await db.$executeRawUnsafe('DROP FUNCTION usd_fixture_fee_audit_fail()');}
   expect(await db.countryNationalFeeMutation.count()).toBe(mutations);expect(await created()).toEqual(before);
 });
 feeMutationTest('concurrent accounting reversal records once; immutable replay, stale snapshot, wrong tender and duplicate UUID denied',async()=>{
   const raw2={...reversal,operationId:randomUUID(),evidenceRef:'fixture-other-reversal'};
   const settled=await Promise.allSettled([recordNationalFeeMutation(db,correctionCred(a),reversal),recordNationalFeeMutation(db,correctionCred(a),raw2)]);
   expect(settled.filter(x=>x.status==='fulfilled')).toHaveLength(1);
   const winner=settled[0].status==='fulfilled'?reversal:raw2,loser=settled[0].status==='fulfilled'?raw2:reversal;
   reversal=winner;
   expect(await recordNationalFeeMutation(db,correctionCred(a),winner)).toMatchObject({status:'RECORDED',generation:1,replayed:true,beforeNetMinor:'350000',afterNetMinor:'250000',moneyMovementAuthorized:false});
   await expect(recordNationalFeeMutation(db,correctionCred(a),loser)).rejects.toMatchObject({status:409});
   await expect(recordNationalFeeMutation(db,correctionCred(a),{...winner,reason:'changed intent'})).rejects.toMatchObject({status:409});
   const original=await db.entryFeeReceipt.findUniqueOrThrow({where:{operationId:payment2.operationId}});expect(original.amountMinor).toBe(350000n);
   const row=await db.countryNationalFeeMutation.findUniqueOrThrow({where:{operationId:String(winner.operationId)}});
   expect(row).toMatchObject({generation:1,previousOperationId:null,version:1});
   await expect(db.countryNationalFeeMutation.update({where:{operationId:row.operationId},data:{afterNetMinor:1n}})).rejects.toBeDefined();
   await expect(db.countryNationalFeeMutation.delete({where:{operationId:row.operationId}})).rejects.toBeDefined();
   const next=await readNationalFeeCorrectionPreview(db,correctionCred(a),{stageId:event,registrationId:op2,operationId:randomUUID()});
   refund=mutationInput(next,{kind:'REFUND',originalCollectionId:payment2.operationId,amountMinor:'100000',evidenceRef:'fixture-bank-refund',tender:'BANK_TRANSFER',occurredAt:new Date().toISOString()});
   await expect(recordNationalFeeMutation(db,correctionCred(a),{...refund,tender:'CASH'})).rejects.toMatchObject({status:409});
   await expect(recordNationalFeeMutation(db,correctionCred(a),{...refund,occurredAt:'2000-01-01T00:00:00.000Z'})).rejects.toMatchObject({status:400});
   await expect(recordNationalFeeMutation(db,correctionCred(a),mutationInput(next,{kind:'CANCEL'}))).rejects.toMatchObject({status:409});
   const result=await recordNationalFeeMutation(db,correctionCred(a),refund);
   expect(result).toMatchObject({status:'RECORDED',generation:2,replayed:false,afterNetMinor:'150000',moneyMovementAuthorized:false});
   expect(await db.countryNationalFeeMutation.findUnique({where:{operationId:String(refund.operationId)}})).toMatchObject({previousOperationId:row.operationId,previousReceiptDigest:row.receiptDigest});
   expect(await db.entryFeeReceipt.findUnique({where:{operationId:String(refund.operationId)}})).toMatchObject({kind:'REFUND',tender:'BANK_TRANSFER',amountMinor:100000n});
   const nextRefund=await readNationalFeeCorrectionPreview(db,correctionCred(a),{stageId:event,registrationId:op2,operationId:randomUUID()});
   const remaining=mutationInput(nextRefund,{kind:'REFUND',originalCollectionId:payment2.operationId,amountMinor:'150000',evidenceRef:'FIXTURE-BANK-REFUND',tender:'BANK_TRANSFER',occurredAt:new Date().toISOString()});
   await expect(recordNationalFeeMutation(db,correctionCred(a),remaining)).rejects.toMatchObject({status:409});
   expect(await recordNationalFeeMutation(db,correctionCred(a),{...remaining,evidenceRef:'fixture-bank-refund-remainder'})).toMatchObject({generation:3,afterNetMinor:'0'});

 });
 feeMutationTest('unpaid cancellation preserves numbers and witness, exact retry without active registration; no reopening',async()=>{
   const p=await readNationalFeeCorrectionPreview(db,correctionCred(a),{stageId:event,registrationId:op2,operationId:randomUUID()});
   const before=await db.countryNationalAdmissionWitness.findUniqueOrThrow({where:{registrationId:op2}});
   const oldReg=await db.registration.findUniqueOrThrow({where:{id:op2}});
   const numbers=await db.registrationNumber.findMany({where:{registrationId:op2},orderBy:{id:'asc'}});
   cancellation=mutationInput(p,{kind:'CANCEL'});
   const unrelated=await db.entryFeeReceipt.findFirstOrThrow({where:{cycleId:{not:before.cycleId},kind:'COLLECTION'}});
   const collision={id:String(cancellation.operationId),operationId:String(cancellation.operationId),requestDigest:'a'.repeat(64),cycleId:unrelated.cycleId,assessmentId:unrelated.assessmentId,assessmentRevision:1,kind:'COLLECTION' as const,amountMinor:1n,actorId:a,tender:'CASH' as const,occurredAt:new Date(),evidenceRef:'collision-fixture'};
   let snapshotReady!:()=>void,continueStale!:()=>void;
   const ready=new Promise<void>(resolve=>{snapshotReady=resolve;}),resume=new Promise<void>(resolve=>{continueStale=resolve;});
   const stale= db.$transaction(async tx=>{await tx.$queryRaw`SELECT count(*) FROM "CountryNationalFeeMutation"`;snapshotReady();await resume;await tx.entryFeeReceipt.create({data:collision});},{isolationLevel:'RepeatableRead',timeout:15000});
   // Attach rejection handler now, before allowing the stale writer to run.
   const staleRejected=expect(stale).rejects.toBeDefined();await ready;
   let graphReady!:()=>void,continueGraph!:()=>void,graphRejected:Promise<void>|undefined;
   let truncReady!:()=>void,continueTrunc!:()=>void,truncRejected:Promise<void>|undefined;
   if(process.env.USD_NATIONAL_CANCELLATION_EVIDENCE_TEST==='1'){
    const graphStarted=new Promise<void>(resolve=>{graphReady=resolve;}),graphResume=new Promise<void>(resolve=>{continueGraph=resolve;});
    const oldNumber=numbers[0];
    const rawGraph=db.$transaction(async tx=>{await tx.registration.findUniqueOrThrow({where:{id:op2}});graphReady();await graphResume;await tx.registrationNumber.update({where:{id:oldNumber.id},data:{number:999}});},{isolationLevel:'RepeatableRead',timeout:15000});
    graphRejected=expect(rawGraph).rejects.toBeDefined();await graphStarted;
    const truncStarted=new Promise<void>(resolve=>{truncReady=resolve;}),truncResume=new Promise<void>(resolve=>{continueTrunc=resolve;});
    const rawTrunc=db.$transaction(async tx=>{await tx.$queryRaw`SELECT count(*) FROM "CountryNationalFeeMutation"`;truncReady();await truncResume;await tx.$executeRawUnsafe('TRUNCATE TABLE "RegistrationClassInspection"');throw Error('test-only rollback because truncate unexpectedly succeeded');},{isolationLevel:'RepeatableRead',timeout:15000});
    truncRejected=expect(rawTrunc).rejects.toThrow('country cancelled graph truncate requires read committed');await truncStarted;
   }
   const result=await recordNationalFeeMutation(db,correctionCred(a),cancellation).finally(()=>{continueStale();continueGraph?.();continueTrunc?.();});await staleRejected;await graphRejected;await truncRejected;
   await expect(db.entryFeeReceipt.create({data:collision})).rejects.toBeDefined();
   expect(result).toMatchObject({kind:'CANCEL',generation:4,beforeNetMinor:'0',afterNetMinor:'0',replayed:false,moneyMovementAuthorized:false});
   expect(await recordNationalFeeMutation(db,correctionCred(a),cancellation)).toMatchObject({receiptDigest:result.receiptDigest,replayed:true});
   expect(await db.registration.findUnique({where:{id:op2}})).toEqual({...oldReg,status:'CANCELLED'});
   expect(await db.entryFeeCycleState.findUnique({where:{cycleId:before.cycleId}})).toMatchObject({status:'CANCELLED',currentRevision:1,currentAssessmentId:before.assessmentId});
   expect(await db.countryNationalAdmissionWitness.findUnique({where:{registrationId:op2}})).toEqual(before);
   expect(await db.registrationNumber.findMany({where:{registrationId:op2},orderBy:{id:'asc'}})).toEqual(numbers);
   expect(await db.entryFeeReceipt.findUnique({where:{operationId:String(cancellation.operationId)}})).toBeNull();
   await expect(db.registration.update({where:{id:op2},data:{status:'ACTIVE'}})).rejects.toBeDefined();
   await expect(recordNationalFeeMutation(db,correctionCred(kz),cancellation)).rejects.toMatchObject({status:404});
   expect(await readNationalFeeCorrectionPreview(db,correctionCred(a),{stageId:event,registrationId:op,operationId:String(cancellation.operationId)})).toMatchObject({status:'DENIED',reason:'DUPLICATE_OPERATION'});
 });
 feeMutationTest('inspection or measurement history cannot be reconciled by this pre-sport writer',async()=>{
   const p:any=await readNationalFeeCorrectionPreview(db,correctionCred(a),{stageId:event,registrationId:op,operationId:randomUUID()});
   const original=p.collections[0];
   const q=mutationInput(p,{kind:'CORRECTION_REVERSAL',originalCollectionId:original.id,amountMinor:'1',evidenceRef:'fixture-after-inspection'});
   // Synthetic pre-existing sport artifact. The writer must refuse regardless
   // of PASS vs FAILED and regardless of the previous accounting balance.
   await db.inspection.create({data:{registrationId:op,status:'FAILED'}});
   const count=await db.countryNationalFeeMutation.count(),receiptCount=await db.entryFeeReceipt.count();
   await expect(recordNationalFeeMutation(db,correctionCred(a),q)).rejects.toMatchObject({status:409});
   expect(await db.countryNationalFeeMutation.count()).toBe(count);expect(await db.entryFeeReceipt.count()).toBe(receiptCount);

 });

 const cancellationEvidenceTest=process.env.USD_NATIONAL_CANCELLATION_EVIDENCE_TEST==='1'?it:it.skip;
 cancellationEvidenceTest('verifies complete cancelled admission history without allowing its published exclusion',async()=>{
   const before=await db.countryNationalAdmissionWitness.findUniqueOrThrow({where:{registrationId:op2}});
   const m=await db.countryNationalFeeMutation.findUniqueOrThrow({where:{operationId:String(cancellation.operationId)}});
   const scope={stageId:event,seasonId:season,countryCode:'BY',seriesCode:'USD_BY'};
   const read=(target=scope)=>db.$transaction(async tx=>{await tx.$executeRaw`SET TRANSACTION READ ONLY`;return readCountryNationalCancellationEvidence(tx,target);},{isolationLevel:'RepeatableRead'});
   const proof=await read();
   expect(proof).toMatchObject({status:'EVIDENCE_VERIFIED',receipts:[{registrationId:op2,operationId:m.operationId,receiptDigest:m.receiptDigest,admissionReceiptDigest:before.receiptDigest}],publicationAuthorized:false,exclusionAuthorized:false,moneyMovementAuthorized:false});
   expect(await read()).toEqual(proof);
   expect(JSON.stringify(proof)).not.toContain('fixture-bank-refund');
   // The aggregate readiness layer must bind the actual #183 proof, not a
   // shape-only legacy cancellation, and expose neither receipt IDs nor money.
   const exactScope={...scope,year:new Date().getUTCFullYear(),hostCountryCode:'BY'};
   const readReconciliation=(target=exactScope)=>db.$transaction(async tx=>{await tx.$executeRaw`SET TRANSACTION READ ONLY`;return readStageCancellationReconciliation(tx,target);},{isolationLevel:'RepeatableRead'});
   const reconciliation=await readReconciliation();
   expect(reconciliation).toMatchObject({status:'VERIFIED_VERSIONED_NATIONAL_CANCELLATIONS',localCancelledCount:1,provenanceTargetCount:1,unexpectedProvenanceTargets:0,verifiedCancelledCount:1,nativeProofDigest:proof.proofDigest,exclusionPolicyApproved:false,publicationAuthorized:false,exclusionAuthorized:false,moneyMovementAuthorized:false});
   expect(await readReconciliation()).toEqual(reconciliation);
   expect(JSON.stringify(reconciliation)).not.toContain(op2);
   expect(JSON.stringify(reconciliation)).not.toContain(m.operationId);
   expect(JSON.stringify(reconciliation)).not.toContain('fixture-bank-refund');
   await expect(readReconciliation({...exactScope,year:exactScope.year+1})).rejects.toMatchObject({status:409});
   await expect(readReconciliation({...exactScope,stageId:stage})).resolves.toMatchObject({status:'NO_CANCELLED_EVIDENCE_IN_SNAPSHOT'});
   await expect(read({...scope,countryCode:'KZ'})).rejects.toMatchObject({status:409});
   await expect(db.$transaction(tx=>readCountryNationalCancellationEvidence(tx,scope),{isolationLevel:'ReadCommitted'})).rejects.toMatchObject({status:409});
   // Another still-active car of the same participant may receive a shared
   // inspection after cancellation. That does not rewrite the cancelled car.
   await db.participantStageInspection.create({data:{participantId:person,stageId:event,status:'FAILED'}});
   expect(await read()).toEqual(proof);
   const originalNumbers=await db.registrationNumber.findMany({where:{registrationId:op2},orderBy:{id:'asc'}});
   const originalClasses=await db.registrationClass.findMany({where:{registrationId:op2},orderBy:{id:'asc'}});
   await expect(db.registration.update({where:{id:op2},data:{participantNumber:999}})).rejects.toBeDefined();
   await expect(db.registrationNumber.update({where:{id:originalNumbers[0].id},data:{number:999}})).rejects.toBeDefined();
   await expect(db.registrationNumber.create({data:{id:randomUUID(),registrationId:op2,stageId:event,number:999,isPrimary:false}})).rejects.toBeDefined();
   await expect(db.registrationClass.delete({where:{id:originalClasses[0].id}})).rejects.toBeDefined();
   await expect(db.inspection.create({data:{registrationId:op2,status:'FAILED'}})).rejects.toBeDefined();
   await expect(db.registrationClassInspection.create({data:{registrationClassId:originalClasses[0].id,status:'FAILED'}})).rejects.toBeDefined();
   await expect(db.$transaction(async tx=>{await tx.$executeRawUnsafe('TRUNCATE TABLE "RegistrationClassInspection"');throw Error('test-only rollback because truncate unexpectedly succeeded');},{isolationLevel:'ReadCommitted'})).rejects.toThrow('country cancelled registration history retained');
   const activeClass=await db.registrationClass.findFirstOrThrow({where:{registrationId:op}});
   await expect(db.registrationClass.update({where:{id:activeClass.id},data:{numberId:originalNumbers[0].id}})).rejects.toBeDefined();
   expect(await db.registrationNumber.findMany({where:{registrationId:op2},orderBy:{id:'asc'}})).toEqual(originalNumbers);
   expect(await db.registrationClass.findMany({where:{registrationId:op2},orderBy:{id:'asc'}})).toEqual(originalClasses);
   expect(await read()).toEqual(proof);
   // A legacy cancelled row without any admission witness is not silently
   // treated as a verified empty/omittable set. This old synthetic stage
   // has never received the operational national publication receipt.
   const active=await db.registration.findUniqueOrThrow({where:{id:op}});
   await db.registration.create({data:{id:randomUUID(),stageId:stage,participantId:active.participantId,carId:active.carId,configurationVersionId:active.configurationVersionId,configurationSnapshot:active.configurationSnapshot as any,participantNumber:-777,source:active.source,status:'CANCELLED'}});
   await expect(read({...scope,stageId:stage})).rejects.toMatchObject({status:409});
   await expect(readReconciliation({...exactScope,stageId:stage})).resolves.toMatchObject({status:'HOLD_UNPROVEN_CANCELLATIONS',localCancelledCount:1,verifiedCancelledCount:0,nativeProofDigest:null});
   expect(await readReconciliation()).toEqual(reconciliation);
 });
 cancellationEvidenceTest('diagnoses actual inspected registration and stale/cross-country financial request without sport or fee mutation',async()=>{
   const p:any=await readNationalFeeCorrectionPreview(db,correctionCred(a),{stageId:event,registrationId:op,operationId:randomUUID()});
   const original=p.collections[0];
   const q={...p,kind:'CORRECTION_REVERSAL',originalCollectionId:original.id,amountMinor:'1'} as NationalFeeRequest;
   const prior=await created(),mutations=await db.countryNationalFeeMutation.count(),audit=await db.auditLog.count();
   const status=await readNationalFeeSportReconciliationHold(db,correctionCred(a),q);
   expect(status).toEqual({status:'HOLD',reason:'FAILED_INSPECTION_REFUND_POLICY_REQUIRED',moneyMovementAuthorized:false,mutationAuthorized:false,sportMutationAuthorized:false});
   await expect(readNationalFeeSportReconciliationHold(db,correctionCred(kz),q)).rejects.toMatchObject({status:404});
   expect(await readNationalFeeSportReconciliationHold(db,correctionCred(a),{...q,expectedSnapshotDigest:'0'.repeat(64)})).toMatchObject({status:'DENIED',reason:'STALE_SNAPSHOT',sportMutationAuthorized:false});
   expect(await created()).toEqual(prior);expect(await db.countryNationalFeeMutation.count()).toBe(mutations);expect(await db.auditLog.count()).toBe(audit);
   // Synthetic persisted PASS with matching shared status still does not
   // authorize an adjustment that would invalidate its paid prerequisite.
   await db.inspection.update({where:{registrationId:op},data:{status:'PASSED'}});
   expect(await readNationalFeeSportReconciliationHold(db,correctionCred(a),q)).toMatchObject({status:'HOLD',reason:'INCONSISTENT_SPORT_HISTORY'});
   await db.participantStageInspection.update({where:{participantId_stageId:{participantId:person,stageId:event}},data:{status:'PASSED'}});
   expect(await readNationalFeeSportReconciliationHold(db,correctionCred(a),q)).toMatchObject({status:'HOLD',reason:'PAID_INSPECTION_INVALIDATION_REQUIRES_VERSIONED_DECISION',moneyMovementAuthorized:false});
   expect(await db.countryNationalFeeMutation.count()).toBe(mutations);
 });



 representationTest('links a real national receipt to the exact shared participant row in an international final without authorizing qualification',async()=>{
   const saved=await db.athleteRegistrationRepresentationReceipt.findFirstOrThrow({where:{stageId:event}});
   const sourceReg=await db.registration.findUniqueOrThrow({where:{id:saved.registrationId}});
   const ordinary=await db.registration.findFirstOrThrow({where:{stageId:event,participantId:sourceReg.participantId,id:{not:saved.registrationId}}});
   const otherReg=await db.registration.findUniqueOrThrow({where:{id:op}});
   const sourceScope={stageId:event,seasonId:season,seriesCode:'USD_BY',countryCode:'BY',hostCountryCode:'BY',year:saved.seasonYear};
   const finalScope={stageId:'rep-link-final',seasonId:intSeason,seriesCode:'INT',countryCode:null,hostCountryCode:'RU',year:2093} as const;
   await db.stage.create({data:{id:finalScope.stageId,seasonId:finalScope.seasonId,stageNumber:1,name:'Synthetic international final',date:new Date('2093-08-01T12:00:00Z'),hostCountryCode:finalScope.hostCountryCode,status:'DRAFT',metadata:{create:{kind:'FINAL'}}}});
   await db.seasonEligibleCountry.create({data:{seasonId:finalScope.seasonId,countryCode:'KZ'}});
   const classId=quoteBody.classIds[0] as string;
   await db.stageClass.create({data:{stageId:finalScope.stageId,classId}});
   const addFinal=async(id:string,number:number,source:Pick<typeof sourceReg,'participantId'|'carId'|'configurationVersionId'>,registeredAt=new Date(saved.capturedAt.getTime()+1000))=>{
    await db.registration.create({data:{id,stageId:finalScope.stageId,participantId:source.participantId,carId:source.carId,configurationVersionId:source.configurationVersionId,configurationSnapshot:{},participantNumber:number,registeredAt,source:'PRE_REGISTRATION'}});
    await db.registrationNumber.create({data:{id,registrationId:id,stageId:finalScope.stageId,number,isPrimary:true}});
    await db.registrationClass.create({data:{id,registrationId:id,classId,numberId:id}});
   };
   const same='rep-link-final-private-same',other='rep-link-final-private-other',alias='rep-link-final-private-alias';
   await addFinal(same,11,sourceReg);await addFinal(other,12,otherReg);
   await db.participant.create({data:{id:'rep-link-alias-participant',firstName:'Synthetic alias',lastName:'Fixture'}});
   await db.car.create({data:{id:'rep-link-alias-car',participantId:'rep-link-alias-participant',brand:'Synthetic',model:'Aliased car',registrationNumber:'PRIVATE-REP-ALIAS'}});
   const cfg=await db.carConfiguration.create({data:{carId:'rep-link-alias-car',name:'Synthetic alias configuration',versions:{create:{version:1}}},include:{versions:true}});
   await addFinal(alias,13,{participantId:'rep-link-alias-participant',carId:'rep-link-alias-car',configurationVersionId:cfg.versions[0].id});
   await db.participantMergeRedirect.create({data:{sourceId:'rep-link-alias-participant',targetId:sourceReg.participantId,mergedByUserId:admin,recovery:{}}});
   const input={final:finalScope,source:sourceScope,finalRegistrationId:same,sourceRegistrationId:saved.registrationId};
   const read=(target:unknown=input)=>db.$transaction(async tx=>{await tx.$executeRaw`SET TRANSACTION READ ONLY`;return readInternationalFinalRepresentationLinkEvidence(tx,target);},{isolationLevel:'RepeatableRead'});
   const frozen=await read();
   expect(frozen).toMatchObject({status:'HOLD',capability:'INTERNAL_INTERNATIONAL_FINAL_REPRESENTATION_LINK_EVIDENCE',
    linkage:'EXACT_SHARED_PARTICIPANT_ROW',finalRegistrationStatus:'ACTIVE',sourceRegistrationStatus:'ACTIVE',
    sourceReceiptStatus:'EVENT_REPRESENTATION_EVIDENCE_VERIFIED',sourceReceiptCountryCoverage:'CONFIGURED_REGISTRY_READY',
    chronology:'CAPTURE_NO_LATER_THAN_FINAL_REGISTRATION',sourceAndFinalSeasonYearMatch:saved.seasonYear===finalScope.year,
    sourceCapturePolicyApprovalProven:false,sourceSportParticipationProven:false,finalHistoricalRepresentationProven:false,crossEventIdentityProven:false,aliasIdentityResolutionPerformed:false,sourceSelectionCompletenessProven:false,
    qualificationAuthorized:false,admissionAuthorized:false,publishAuthorized:false,awardAuthorized:false,exclusionAuthorized:false,moneyMovementAuthorized:false});
   expect(frozen.contextDigest).toMatch(/^[a-f0-9]{64}$/);expect(await read()).toEqual(frozen);
   expect(frozen.blockingReasons).toEqual(expect.arrayContaining(['FINAL_REPRESENTATION_HISTORY_MISSING','SOURCE_CAPTURE_POLICY_ARCHIVE_REQUIRED','SOURCE_SPORT_PARTICIPATION_NOT_PROVEN','CROSS_EVENT_IDENTITY_POLICY_MISSING','APPROVED_QUALIFICATION_RULES_MISSING','FINAL_OPERATION_AUTHORITY_MISSING']));
   for(const secret of [saved.registrationId,saved.receiptDigest,saved.admissionReceiptDigest,sourceReg.participantId,same,alias,other])expect(JSON.stringify(frozen)).not.toContain(secret);
   const noReceipt=await read({...input,sourceRegistrationId:ordinary.id});
   expect(noReceipt).toMatchObject({linkage:'EXACT_SHARED_PARTICIPANT_ROW',sourceReceiptStatus:'HOLD_NO_EVENT_REPRESENTATION_RECEIPT',sourceReceiptCountryCoverage:'UNKNOWN',chronology:'UNKNOWN'});
   expect(noReceipt.contextDigest).not.toBe(frozen.contextDigest);
   const unrelated=await read({...input,finalRegistrationId:other});
   expect(unrelated).toMatchObject({linkage:'DIFFERENT_PARTICIPANT_ROWS',sourceReceiptCountryCoverage:'UNKNOWN',crossEventIdentityProven:false});
   const merged=await read({...input,finalRegistrationId:alias});
   expect(merged).toMatchObject({linkage:'MERGED_SOURCE_ROW_REQUIRES_RECONCILIATION',sourceReceiptCountryCoverage:'UNKNOWN',crossEventIdentityProven:false});
   await expect(read({...input,finalRegistrationId:ordinary.id})).rejects.toMatchObject({status:409});
   await expect(read({...input,sourceRegistrationId:other})).rejects.toMatchObject({status:409});
   await expect(read({...input,finalRegistrationId:sourceReg.id})).rejects.toMatchObject({status:400});
   await expect(read({...input,source:{...sourceScope,seriesCode:'KZ',countryCode:'KZ',hostCountryCode:'KZ'}})).rejects.toMatchObject({status:409});
   await expect(read({...input,final:{...finalScope,seriesCode:'KZ',countryCode:'KZ',hostCountryCode:'KZ'}})).rejects.toMatchObject({status:400});
   await expect(read({...input,qualificationAuthorized:true})).rejects.toMatchObject({status:400});
   await expect(db.$transaction(tx=>readInternationalFinalRepresentationLinkEvidence(tx,input),{isolationLevel:'RepeatableRead'})).rejects.toMatchObject({status:409});
   await expect(db.$transaction(async tx=>{await tx.$executeRaw`SET TRANSACTION READ ONLY`;return readInternationalFinalRepresentationLinkEvidence(tx,input);},{isolationLevel:'ReadCommitted'})).rejects.toMatchObject({status:409});
   // The actual capture declared KZ during a BY-hosted stage and the final is
   // RU-hosted. Only the captured country matters, never either host or a
   // subsequent current declaration.
   const owner=await db.user.findFirstOrThrow({where:{participantId:sourceReg.participantId}});
   await db.athleteCountryRepresentation.create({data:{participantId:sourceReg.participantId,userId:owner.id,countryCode:'BY',revision:randomUUID(),declaredAt:new Date()}});
   const changed=await read();expect(changed).toMatchObject({sourceReceiptCountryCoverage:'CONFIGURED_REGISTRY_READY',finalHistoricalRepresentationProven:false});
   expect(changed.contextDigest).not.toBe(frozen.contextDigest);
   await db.athleteCountryRepresentation.delete({where:{participantId:sourceReg.participantId}});
   expect(await read()).toEqual(frozen);
   await db.seasonEligibleCountry.delete({where:{seasonId_countryCode:{seasonId:finalScope.seasonId,countryCode:'KZ'}}});
   await db.seasonEligibleCountry.create({data:{seasonId:finalScope.seasonId,countryCode:'BY'}});
   expect(await read()).toMatchObject({sourceReceiptCountryCoverage:'OUTSIDE_CONFIGURED_COUNTRIES',qualificationAuthorized:false});
   await db.seasonEligibleCountry.delete({where:{seasonId_countryCode:{seasonId:finalScope.seasonId,countryCode:'BY'}}});
   await db.seasonEligibleCountry.create({data:{seasonId:finalScope.seasonId,countryCode:'KZ'}});
   await db.country.update({where:{code:'KZ'},data:{isEnabled:false}});
   expect(await read()).toMatchObject({sourceReceiptCountryCoverage:'CONFIGURED_REGISTRY_NOT_READY',qualificationAuthorized:false});
   await db.country.update({where:{code:'KZ'},data:{isEnabled:true}});
   await db.registration.update({where:{id:same},data:{registeredAt:new Date(saved.capturedAt.getTime()-1000)}});
   expect(await read()).toMatchObject({chronology:'FINAL_REGISTRATION_PRECEDES_CAPTURE',qualificationAuthorized:false});
   await db.registration.update({where:{id:same},data:{registeredAt:new Date(saved.capturedAt.getTime()+1000),status:'CANCELLED',participantNumber:-11}});
   expect(await read()).toMatchObject({finalRegistrationStatus:'CANCELLED',sourceReceiptStatus:'EVENT_REPRESENTATION_EVIDENCE_VERIFIED',qualificationAuthorized:false});
   await db.registration.update({where:{id:same},data:{status:'ACTIVE',participantNumber:11}});
   expect(await read()).toEqual(frozen);
   const before=await created(),mutations=await db.countryNationalFeeMutation.count(),audit=await db.auditLog.count();
   await read();expect(await created()).toEqual(before);expect(await db.countryNationalFeeMutation.count()).toBe(mutations);expect(await db.auditLog.count()).toBe(audit);
   expect(await db.athleteRegistrationRepresentationReceipt.count()).toBe(1);
   expect(await db.athleteRegistrationRepresentationPending.count()).toBe(0);
   expect(await db.result.count()).toBe(0);expect(await db.record.count()).toBe(0);expect(await db.seasonClassification.count()).toBe(0);
   if(process.env.USD_NATIONAL_FEE_MUTATION_TEST==='1'){
    // A real versioned zero-balance cancellation retains the source receipt,
    // but no longer describes an active registration. Reconciliation is not
    // exclusion policy, and the historical capture itself remains immutable.
    const preview=await readNationalFeeCorrectionPreview(db,correctionCred(a),{stageId:event,registrationId:sourceReg.id,operationId:randomUUID()});
    const result=await recordNationalFeeMutation(db,correctionCred(a),mutationInput(preview,{kind:'CANCEL'}));
    expect(result).toMatchObject({status:'RECORDED',beforeNetMinor:'0',afterNetMinor:'0',moneyMovementAuthorized:false});
    const cancelled=await read();expect(cancelled).toMatchObject({sourceRegistrationStatus:'CANCELLED',sourceReceiptStatus:'EVENT_REPRESENTATION_EVIDENCE_VERIFIED',sourceReceiptCountryCoverage:'CONFIGURED_REGISTRY_READY',qualificationAuthorized:false,exclusionAuthorized:false});
    expect(cancelled.blockingReasons).toContain('SOURCE_REGISTRATION_NOT_ACTIVE');
    expect(cancelled.contextDigest).not.toBe(frozen.contextDigest);
    expect(await db.athleteRegistrationRepresentationReceipt.findUnique({where:{registrationId:saved.registrationId}})).toEqual(saved);
   }
 });

});
