import {NationalIntakeV2Controller,NationalIntakeSelfV2Controller} from '../src/competition-contexts/national-intake-v2.controller';
import {randomUUID,createHash,generateKeyPairSync,sign,verify} from 'node:crypto';
import {readdirSync,readFileSync} from 'node:fs';
import {Client,Pool} from 'pg';
import {isBassRaceClass} from '../src/common/bassrace-class';
import {makeNativeSignedVenueFixture,actualWires} from './fixtures/venue-national-fee-native-signed.mjs';
import {prepareVenueNationalFeeCentralSnapshotV2,attestVenueNationalFeeCentralPreparationV2} from '../scripts/venue-sync/venue-national-fee-central-preparation-v2.mjs';
import {checkVenueNationalFeePreparationPossessionV2} from '../scripts/venue-sync/venue-national-fee-possession-v2.mjs';
import {venueFeeSignerFingerprint} from '../scripts/venue-sync/venue-fee-signature-v2.mjs';
import {readVenueFeeManifestV2} from '../scripts/venue-sync/venue-fee-manifest-v2.mjs';
import {checkVenueNationalFeeReturnEvidenceV2,checkVenueNationalFeeReturnNativeEvidenceV2} from '../scripts/venue-sync/venue-national-fee-return-evidence-v2.mjs';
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
import {REGIONAL_STAFF_READ_GATE,REGIONAL_STAFF_READ_GATE_VALUE,REGIONAL_STAFF_READ_RELEASE} from '../src/competition-contexts/regional-staff-active-read';
import {REGIONAL_STAFF_HOLD_GATE,REGIONAL_STAFF_HOLD_GATE_VALUE} from '../src/competition-contexts/regional-staff-activation-hold';
import {regionalStaffPolicyDigest} from '../src/common/regional-staff-activation';
import {PARTNER_EVENT_DRAFT_GATE,PARTNER_EVENT_DRAFT_GATE_VALUE,PARTNER_EVENT_DRAFT_RELEASE_SHA} from '../src/competition-contexts/partner-event-draft';

jest.setTimeout(30000);
const suite=process.env.USD_VENUE_NATIONAL_NATIVE_TEST==='1'?describe:describe.skip;
suite('venue national signed return evidence against actual HTTP admission and PG18',()=>{
 let db:PrismaService,app:INestApplication,jwt:JwtService;
 const admin='proposal-admin',admin2='proposal-admin2',a='proposal-partner-a',b='proposal-partner-b',judge='proposal-judge',outsider='proposal-outsider',kz='proposal-partner-kz';
 const owner='intake-owner',person=randomUUID(),car=randomUUID(),countryTariff=randomUUID(),changedTariff=randomUUID();
 const season=randomUUID(),foreign=randomUUID(),intSeason=randomUUID(),stage=randomUUID();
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
 beforeAll(async()=>{
  const url=new URL(process.env.DATABASE_URL??'postgresql://invalid');if(!['postgresql:','postgres:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)||url.pathname!=='/usd_venue_national_native_test'||url.search||url.hash||process.env.USD_VENUE_LAN_MODE==='true')throw Error('Use an empty disposable central loopback database');
  db=new PrismaService();const [server]=await db.$queryRaw<{database:string;version:number}[]>`SELECT current_database() AS database,current_setting('server_version_num')::int AS version`;if(server.database!=='usd_venue_national_native_test'||server.version<180000||server.version>=190000||await db.user.count()||await db.stage.count()||await db.season.count()||await db.country.count({where:{code:'BY'}})||(await counts()).proposals||await db.countryPartnerStageCalendarPublication.count()||await db.countryPartnerCalendarZonePolicy.count())throw Error('Verified dedicated empty PostgreSQL 18 database required');
  const migrationRoot=join(previousCwd,'prisma','migrations'),entries=readdirSync(migrationRoot,{withFileTypes:true}).filter(x=>x.isDirectory()).map(x=>[x.name,createHash('sha256').update(readFileSync(join(migrationRoot,x.name,'migration.sql'))).digest('hex')]).sort((a,b)=>a[0]<b[0]?-1:1);
  expect(entries.length).toBeGreaterThanOrEqual(184);expect(createHash('sha256').update(JSON.stringify(entries.slice(0,184).map(([name,sha256])=>({name,sha256})))).digest('hex')).toBe('041e4ae8feec9c3447bc8fe1b3bb1d808ecfdc21ea3e1b7e2dd010e448b5e129');
  const history=await db.$queryRaw<{migration_name:string;checksum:string;done:boolean}[]>`SELECT migration_name,checksum,finished_at IS NOT NULL AND rolled_back_at IS NULL AS done FROM "_prisma_migrations" ORDER BY migration_name`;
  expect(history.every(r=>r.done)).toBe(true);expect(history.map(r=>[r.migration_name,r.checksum])).toEqual(entries);
  metadataDir=mkdtempSync(join(tmpdir(),'usd-partner-event-release-'));writeFileSync(join(metadataDir,'usd-release.json'),JSON.stringify({revision:release}));process.chdir(metadataDir);
  process.env[REGIONAL_STAFF_READ_GATE]=REGIONAL_STAFF_READ_GATE_VALUE;process.env[REGIONAL_STAFF_READ_RELEASE]=release;process.env[REGIONAL_STAFF_HOLD_GATE]=REGIONAL_STAFF_HOLD_GATE_VALUE;process.env[PARTNER_EVENT_DRAFT_GATE]=PARTNER_EVENT_DRAFT_GATE_VALUE;process.env[PARTNER_EVENT_DRAFT_RELEASE_SHA]=release;process.env[COUNTRY_PARTNER_ADMIN_RELEASE_SHA]=release;process.env[COUNTRY_PARTNER_ADMIN_GATE]=COUNTRY_PARTNER_ADMIN_GATE_VALUE;process.env.USD_FOREIGN_SEASON_DRAFT_RELEASE='POST_CONTRACT_ROLLBACK_RETIRED_V1';process.env[COUNTRY_ZONE_POLICY_SHA]=release;process.env[COUNTRY_CALENDAR_PUBLICATION_SHA]=release;delete process.env[COUNTRY_ZONE_POLICY_GATE];delete process.env[COUNTRY_CALENDAR_PUBLICATION_GATE];delete process.env.USD_PUBLIC_CALENDAR_RELEASE;delete process.env.USD_PUBLIC_CALENDAR_SERIES_CODES;
  await db.country.create({data:{code:'BY',name:'Synthetic BY',currencyCode:'BYN',currencyExponent:2,isEnabled:true}});await db.competitionSeries.create({data:{code:'USD_BY',countryCode:'BY',name:'Synthetic BY',kind:'NATIONAL',isEnabled:true}});await db.country.update({where:{code:'KZ'},data:{isEnabled:true}});await db.competitionSeries.update({where:{code:'KZ'},data:{isEnabled:true}});
  for(const [id,seriesCode,year,status,isActive] of [[season,'USD_BY',new Date().getUTCFullYear(),'ACTIVE',true],[foreign,'KZ',2092,'ACTIVE',true],[intSeason,'INT',2093,'ACTIVE',true],['proposal-season-draft','USD_BY',2094,'DRAFT',false]] as const)await db.season.create({data:{id,seriesCode,year,name:id,status,isActive}});
  await db.stage.create({data:{id:stage,seasonId:season,name:'Synthetic published stage',stageNumber:1,date:new Date(Date.UTC(new Date().getUTCFullYear(),1,1,12)),status:'PUBLISHED',hostCountryCode:'BY'}});
  const passwordHash=await bcrypt.hash(password,4);for(const id of [admin,admin2,a,b,judge,outsider,kz])await db.user.create({data:{id,email:id+'@example.invalid',passwordHash,role:[admin,admin2].includes(id)?'ADMIN':'PARTICIPANT',emailVerifiedAt:new Date()}});
  for(const [userId,role,stageId,revision] of [[a,'PARTNER',null,revA],[b,'PARTNER',null,revB],[judge,'JUDGE',stage,revJudge]] as const)await db.regionalStaffAssignmentDraft.create({data:{userId,role,countryCode:'BY',seriesCode:'USD_BY',stageId,revision}});
  await db.regionalStaffAssignmentDraft.create({data:{userId:kz,role:'PARTNER',countryCode:'KZ',seriesCode:'KZ',stageId:null,revision:revKz}});
  jwt=new JwtService({secret:'disposable-partner-event-fixture-secret'});const authService=new AuthService(db,jwt,{} as never),never=()=>{throw Error('unauthorized handler was invoked');};
  const mod=await Test.createTestingModule({controllers:[NationalIntakeV2Controller,NationalIntakeSelfV2Controller,CountryPartnerCalendarPublicationController,PublicCalendarV1Controller,CountryPartnerStagesController,PartnerEventDraftController,RegionalStaffActiveReadController,RegionalStaffActivationHoldController,AuthController,CompetitionContextsController,EntryFeeAdminController,ResultsController],providers:[{provide:PrismaService,useValue:db},{provide:AuthService,useValue:authService},{provide:CompetitionContextsService,useValue:{adminCatalog:never,createScopedStageDraft:never}},{provide:EntryFeeAdminService,useValue:{countries:never}},{provide:ResultsService,useValue:{findByStageAdmin:never,create:never}},{provide:ResultDeletionService,useValue:{}},{provide:BassRaceTextImportService,useValue:{preview:never}}]}).compile();
  app=mod.createNestApplication();const reflector=mod.get(Reflector);app.useGlobalGuards(new JwtAuthGuard(jwt,reflector,db),new RolesGuard(reflector,db));app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));await app.init();await app.listen(0,'127.0.0.1');
  for(const id of [admin,admin2,a,b,judge,outsider,kz])await login(id);
 });
 afterAll(async()=>{for(const k of gateKeys){if(oldEnv[k]===undefined)delete process.env[k];else process.env[k]=oldEnv[k];}if(app)await app.close();else if(db)await db.$disconnect();process.chdir(previousCwd);if(metadataDir)rmSync(metadataDir,{recursive:true,force:true});});


 const policyPath=(country='BY')=>'/competition-contexts/admin/countries/'+country+'/partner-calendar-zone-policy';
 const publishPath=(id:string)=>stages+'/'+id+'/calendar-publication';
 const zoneInput=(zones:string[],expectedRevision:string|null=null,expectedReceiptDigest:string|null=null)=>({operationId:randomUUID(),expectedRevision,expectedReceiptDigest,zones});

 const pathV2='/competition-contexts/partner/national-intake',self='/competition-contexts/national-intake/me';
 let event:string,openRevision:string,quoteBody:any,quote:any,payment:any,payment2:any;let extraBassClasses:string[]=[];const op=randomUUID(),op2=randomUUID();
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
   {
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
   await db.countryEntryFeeTariffVersion.create({data:{id:countryTariff,countryCode:'BY',currencyCode:'BYN',currencyExponent:2,revision:1,enabled:true,baseMinor:200000n,additionalClassMinor:100000n}});
   await db.countryEntryFeeTariffCurrent.create({data:{countryCode:'BY',currencyCode:'BYN',currencyExponent:2,versionId:countryTariff}});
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
   const car2=randomUUID();await db.car.create({data:{id:car2,participantId:person,brand:'Synthetic',model:'Second Car',registrationNumber:'PRIVATE-2'}});
   const config=await db.carConfiguration.create({data:{carId:car2,name:'Second real config',versions:{create:{version:1}}},include:{versions:true}});
   const input={...quoteBody,carId:car2,configurationVersionId:config.versions[0].id};
   await auth(req().post(pathV2+'/quote'),a).send({...input,configurationVersionId:null}).expect(400);
   const quoted=(await auth(req().post(pathV2+'/quote'),a).send(input).expect(200)).body;expect(quoted.totalMinor).toBe('300000');
   await db.countryEntryFeeTariffVersion.create({data:{id:changedTariff,countryCode:'BY',currencyCode:'BYN',currencyExponent:2,revision:2,enabled:true,baseMinor:250000n,additionalClassMinor:100000n}});
   await db.countryEntryFeeTariffCurrent.update({where:{countryCode:'BY'},data:{versionId:changedTariff}});
   await auth(req().post(pathV2+'/register'),a).send({...input,operationId:op2,quoteDigest:quoted.quoteDigest,rulesAccepted:true}).expect(409);
   const updated=(await auth(req().post(pathV2+'/quote'),a).send(input).expect(200)).body;expect(updated.totalMinor).toBe('350000');
   const registered=(await auth(req().post(pathV2+'/register'),a).send({...input,operationId:op2,quoteDigest:updated.quoteDigest,rulesAccepted:true}).expect(200)).body;
   expect(registered).toMatchObject({registrationId:op2,participantNumber:2,paidMinor:'0',dueMinor:'350000',paymentAuthorized:true});
   const original=(await auth(req().post(pathV2+'/details'),a).send({stageId:event,registrationId:op}).expect(200)).body;
   expect(original).toMatchObject({totalMinor:'300000',paidMinor:'0'});
   expect(await db.registration.findUnique({where:{id:op2}})).toMatchObject({source:'ON_SITE'});
   payment2={stageId:event,registrationId:op2,operationId:randomUUID(),assessmentRevision:registered.assessmentRevision,quoteDigest:registered.quoteDigest,tender:'BANK_TRANSFER',amountMinor:'350000',confirmed:true};
 });
 it('real national registration with Cyrillic and code-only BassRace uses independent numbers even in a generic shared direction',async()=>{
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

 const verifyNative=async(f:any,isolation='REPEATABLE READ',readOnly=true)=>{
  const client=new Client({connectionString:process.env.DATABASE_URL});await client.connect();
  try{
   await client.query('BEGIN ISOLATION LEVEL '+isolation+(readOnly?' READ ONLY':' READ WRITE'));
   await client.query("SET LOCAL statement_timeout='5s'");await client.query("SET LOCAL TIME ZONE 'UTC'");
   return await checkVenueNationalFeeReturnNativeEvidenceV2(client,...f.input);
  }finally{await client.query('ROLLBACK');await client.end();}
 };
 it('actual signed return proof matches complete native stage, immutable witnesses, class/sticker graph, frozen tariff versions and grant head; no writes',async()=>{
   await auth(req().post(pathV2+'/payment'),a).send(payment2).expect(200);
   const before=await created(),f=await makeNativeSignedVenueFixture(db,event,a,op,isBassRaceClass);
   expect(checkVenueNationalFeeReturnEvidenceV2(...f.input)).toMatchObject({registrationCount:3,validatedEventCount:1,touchedRegistrationCount:1});
   const result=await verifyNative(f);
   expect(result).toMatchObject({decision:'NATIONAL_FEE_RETURN_NATIVE_SNAPSHOT_CANDIDATE_ONLY',nativeStageRosterLedgerCompared:true,nativeGrantHeadCompared:true,nativeOperationIdSnapshotCompared:true,registrationCount:3,validatedEventCount:1,applyAuthorized:false,ackAuthorized:false,moneyMovementAuthorized:false,handbackAuthorized:false});
   expect(await created()).toEqual(before);
   await expect(verifyNative(f,'READ COMMITTED')).rejects.toMatchObject({code:'NATIONAL_NATIVE_SNAPSHOT_HOLD'});
   await expect(verifyNative(f,'REPEATABLE READ',false)).rejects.toMatchObject({code:'NATIONAL_NATIVE_SNAPSHOT_HOLD'});
   const idle=new Client({connectionString:process.env.DATABASE_URL});await idle.connect();
   try{await idle.query("SET default_transaction_read_only=on");await idle.query("SET default_transaction_isolation='repeatable read'");await idle.query("SET statement_timeout='5s'");await idle.query("SET TIME ZONE 'UTC'");
    await expect(checkVenueNationalFeeReturnNativeEvidenceV2(idle,...f.input)).rejects.toMatchObject({code:'NATIONAL_NATIVE_SNAPSHOT_HOLD'});
   }finally{await idle.end();}
   const pool=new Pool({connectionString:process.env.DATABASE_URL});try{await expect(checkVenueNationalFeeReturnNativeEvidenceV2(pool,...f.input)).rejects.toMatchObject({code:'NATIONAL_NATIVE_SNAPSHOT_HOLD'});}finally{await pool.end();}
 });
 it('re-signed but incomplete or altered roster/receipt proof cannot pass native reconciliation; actual state unchanged',async()=>{
   const before=await created();
   const omitted=await makeNativeSignedVenueFixture(db,event,a,op,isBassRaceClass,{baseline:b=>{b.cycles=b.cycles.filter(c=>c.subject.registrationId!==op2);},roster:r=>{r.registrations=r.registrations.filter(x=>x.subject.registrationId!==op2);}});
   expect(checkVenueNationalFeeReturnEvidenceV2(...omitted.input).registrationCount).toBe(2);
   await expect(verifyNative(omitted)).rejects.toMatchObject({code:'NATIONAL_NATIVE_SNAPSHOT_HOLD'});
   const forgedSticker=await makeNativeSignedVenueFixture(db,event,a,op,isBassRaceClass,{roster:r=>{const row=r.registrations.find(x=>x.subject.registrationId===op)!;row.participantNumber=99999;row.numbers.find(x=>x.isPrimary)!.number=99999;}});
   expect(checkVenueNationalFeeReturnEvidenceV2(...forgedSticker.input).registrationCount).toBe(3);
   await expect(verifyNative(forgedSticker)).rejects.toMatchObject({code:'NATIONAL_NATIVE_SNAPSHOT_HOLD'});
   const forgedReceipt=await makeNativeSignedVenueFixture(db,event,a,op,isBassRaceClass,{roster:r=>{const row=r.registrations.find(x=>x.subject.registrationId===op2)!;row.receiptWitnesses[0].requestDigest='c'.repeat(64);}});
   expect(checkVenueNationalFeeReturnEvidenceV2(...forgedReceipt.input).registrationCount).toBe(3);
   await expect(verifyNative(forgedReceipt)).rejects.toMatchObject({code:'NATIONAL_NATIVE_SNAPSHOT_HOLD'});
   expect(await created()).toEqual(before);
 });

 const central=generateKeyPairSync('ed25519'),approver=generateKeyPairSync('ed25519'),device=generateKeyPairSync('ed25519');
 const pin=(pair:typeof central)=>({publicKey:pair.publicKey,fingerprint:venueFeeSignerFingerprint(pair.publicKey)});
 const ordered=(v:unknown):string=>v===null||typeof v!=='object'?JSON.stringify(v):Array.isArray(v)?'['+v.map(ordered).join(',')+']':'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+ordered((v as Record<string,unknown>)[k])).join(',')+'}';
 const frame=(purpose:string,b:Buffer)=>{const n=Buffer.alloc(4);n.writeUInt32BE(b.length);return Buffer.concat([Buffer.from('USD\0'+purpose+'\0schema=1\0Ed25519\0','ascii'),n,b]);};
 const intentPurpose='USD_VENUE_NATIONAL_LEASE_PREPARATION_INTENT_V2',attestationPurpose='USD_VENUE_NATIONAL_CENTRAL_PREPARATION_ONLY_V2';
 let proposedRequest:any,proposal:any,intent:any,syntheticReturn:any,attestedProposal:any;
 const withRead=async<T>(fn:(client:Client)=>Promise<T>,mode='REPEATABLE READ',readOnly=true)=>{
  const client=new Client({connectionString:process.env.DATABASE_URL});await client.connect();
  try{await client.query('BEGIN ISOLATION LEVEL '+mode+(readOnly?' READ ONLY':' READ WRITE'));await client.query("SET LOCAL statement_timeout='5s'");await client.query("SET LOCAL TIME ZONE 'UTC'");return await fn(client);}finally{await client.query('ROLLBACK');await client.end();}
 };
 const intentFor=(edits:Record<string,unknown>={},key=approver.privateKey)=>{
  const m=readVenueFeeManifestV2(proposal.unsignedManifestWire);
  const value={purpose:intentPurpose,schemaVersion:1,leaseIntentId:randomUUID(),authorityId:m.authorityId,epoch:m.epoch,packageId:m.packageId,stageId:m.stageId,manifestSha256:proposal.manifestSha256,centralSignerKeyId:pin(central).fingerprint,approverFingerprint:pin(approver).fingerprint,expiresAt:m.operationNotAfter,...edits};
  const wire=Buffer.from(ordered(value));return {wire,signature:sign(null,frame(intentPurpose,wire),key)};
 };
 const attest=(client:Client,i=intent,p=pin(approver),req=proposedRequest)=>attestVenueNationalFeeCentralPreparationV2(client,req,i.wire,i.signature,p,central.privateKey);
 it('central preparation requires closed registration, native exact roster, and independent signed lease intent; no live manifest',async()=>{
   const before=await created(),issuedAt=new Date().toISOString();
   proposedRequest={authorityId:randomUUID(),epoch:1,packageId:randomUUID(),stageId:event,deviceSigningKeyFingerprint:pin(device).fingerprint,deviceEncryptionKeyFingerprint:'d'.repeat(64),issuedAt,operationNotAfter:new Date(Date.parse(issuedAt)+86400000).toISOString(),returnNotAfter:new Date(Date.parse(issuedAt)+3*86400000).toISOString(),compatibleKit:{minimum:'2.0.0',maximum:'2.0.0',apiContractVersion:2},grantUserIds:[a]};
   await expect(withRead(client=>prepareVenueNationalFeeCentralSnapshotV2(client,proposedRequest,pin(central).fingerprint))).rejects.toThrow('NATIONAL_CENTRAL_PREPARATION_HOLD');
   await auth(req().post(stages+'/'+event+'/registration-setup'),a).send({operationId:randomUUID(),expectedRevision:openRevision,action:'CLOSE'}).expect(200);
   proposedRequest.issuedAt=new Date().toISOString();
   proposal=await withRead(client=>prepareVenueNationalFeeCentralSnapshotV2(client,proposedRequest,pin(central).fingerprint));
   expect(proposal).toMatchObject({registrationCount:3,leaseIssued:false,deviceEnrolled:false,exportAuthorized:false,applyAuthorized:false,ackAuthorized:false,handbackAuthorized:false});
   expect(proposal).not.toHaveProperty('manifestWire');
   intent=intentFor();
   const attested=await withRead(client=>attest(client));attestedProposal=attested;
   expect(attested.unsignedManifestWire).toEqual(proposal.unsignedManifestWire);
   expect(verify(null,frame(attestationPurpose,attested.attestationWire),central.publicKey,attested.attestationSignature)).toBe(true);
   expect(JSON.parse(attested.attestationWire.toString())).toMatchObject({purpose:attestationPurpose,manifestSha256:proposal.manifestSha256,leaseIssued:false,moneyMovementAuthorized:false});
   const m=readVenueFeeManifestV2(proposal.unsignedManifestWire),scope=Object.fromEntries(['authorityId','epoch','stageId','seasonId','seriesCode','hostCountryCode','currencyCode','currencyExponent'].map(k=>[k,m[k]]));
   const b=JSON.parse(proposal.baselineWire.toString()),g=JSON.parse(proposal.grantWire.toString()).grants[0],cycle=b.cycles.find((x:any)=>x.subject.registrationId===op);
   const id=randomUUID(),command={operationId:id,actorGrantId:g.operationId,kind:'COLLECT',scope,subject:cycle.subject,expectedAssessment:{assessmentId:cycle.currentAssessmentId,revision:1},payload:{amountMinor:cycle.assessments[0].totalMinor,tender:'CASH',evidenceRef:id,confirmed:true},occurredAt:m.issuedAt,recordedAt:m.issuedAt,dependsOnOperationId:null};
   // Only synthetic fixture signs the actual v2 manifest and device return.
   const signed=actualWires(m,command,central,device);
   syntheticReturn={operationId:id,input:[proposal.rosterWire,proposal.grantWire,proposal.baselineWire,signed.wire,signed.manifest,pin(central),signed.commitment,pin(device)]};
   expect(checkVenueNationalFeeReturnEvidenceV2(...syntheticReturn.input)).toMatchObject({registrationCount:3,validatedEventCount:1,applyAuthorized:false});
   expect(await verifyNative(syntheticReturn)).toMatchObject({nativeStageRosterLedgerCompared:true,nativeGrantHeadCompared:true,applyAuthorized:false});
   expect(await created()).toEqual(before);
 });
 it('rejects re-signed wrong intent, wrong pin, expiry, altered grant scope, and untrusted transaction',async()=>{
   const wrong=[intentFor({manifestSha256:'c'.repeat(64)}),intentFor({expiresAt:'2000-01-01T00:00:00.000Z'}),intentFor({stageId:randomUUID()}),intentFor({},device.privateKey)];
   for(const i of wrong)await expect(withRead(client=>attest(client,i))).rejects.toThrow('NATIONAL_CENTRAL_PREPARATION_HOLD');
   await expect(withRead(client=>attest(client,intent,pin(device)))).rejects.toThrow('NATIONAL_CENTRAL_PREPARATION_HOLD');
   await expect(withRead(client=>attest(client,intent,pin(approver),{...proposedRequest,grantUserIds:[kz]}))).rejects.toThrow('NATIONAL_CENTRAL_PREPARATION_HOLD');
   await expect(withRead(client=>attest(client),'READ COMMITTED')).rejects.toThrow('NATIONAL_CENTRAL_PREPARATION_HOLD');
   await expect(withRead(client=>attest(client),'REPEATABLE READ',false)).rejects.toThrow('NATIONAL_CENTRAL_PREPARATION_HOLD');
 });
 it('held native transaction cannot extend signed intent expiry',async()=>{
   await withRead(async client=>{
    const row=(await client.query("SELECT clock_timestamp() AS now")).rows[0];
    const short=intentFor({expiresAt:new Date(row.now.getTime()+300).toISOString()});
    await client.query('SELECT pg_sleep(0.5)');
    await expect(attest(client,short)).rejects.toThrow('NATIONAL_CENTRAL_PREPARATION_HOLD');
   });
 });
 it('even expired or revoked legacy authority cannot establish a v2 lease or handback',async()=>{
   const legacy=await db.venueSyncAuthorization.create({data:{stageId:event,baselineSha256:'a'.repeat(64),tokenHash:'b'.repeat(64),expiresAt:new Date('2000-01-01'),revokedAt:new Date('2000-01-02')}});
   try{await expect(withRead(client=>attest(client))).rejects.toThrow('NATIONAL_CENTRAL_PREPARATION_HOLD');}
   finally{await db.venueSyncAuthorization.delete({where:{id:legacy.id}});}
 });
 const actorKey=generateKeyPairSync('ed25519'),wrongActor=generateKeyPairSync('ed25519');
 const possessionPurpose='USD_VENUE_NATIONAL_POSSESSION_CHALLENGE_ONLY_V2',devicePurpose='USD_VENUE_NATIONAL_DEVICE_POSSESSION_ONLY_V2',actorPurpose='USD_VENUE_NATIONAL_ACTOR_POSSESSION_ONLY_V2';
 const digest=(b:Buffer)=>createHash('sha256').update(b).digest('hex');
 const possessionFor=(edits:Record<string,unknown>={},keys={central,device,actor:actorKey})=>{
   const m=readVenueFeeManifestV2(attestedProposal.unsignedManifestWire),g=JSON.parse(attestedProposal.grantWire.toString()).grants[0],now=new Date();
   const c={purpose:possessionPurpose,schemaVersion:1,challengeId:randomUUID(),authorityId:m.authorityId,epoch:m.epoch,packageId:m.packageId,stageId:m.stageId,manifestSha256:attestedProposal.manifestSha256,centralSignerKeyId:pin(central).fingerprint,intentSha256:digest(intent.wire),attestationSha256:digest(attestedProposal.attestationWire),attestationSignatureSha256:digest(attestedProposal.attestationSignature),actorUserId:g.userId,actorGrantOperationId:g.operationId,actorGrantReceiptDigest:g.receiptDigest,actorSignerFingerprint:pin(keys.actor).fingerprint,deviceSigningKeyFingerprint:pin(device).fingerprint,issuedAt:now.toISOString(),expiresAt:new Date(now.getTime()+60000).toISOString(),...edits};
   const wire=Buffer.from(ordered(c));
   return {input:{manifestWire:attestedProposal.unsignedManifestWire,rosterWire:attestedProposal.rosterWire,grantWire:attestedProposal.grantWire,baselineWire:attestedProposal.baselineWire,intentWire:intent.wire,intentSignature:intent.signature,attestationWire:attestedProposal.attestationWire,attestationSignature:attestedProposal.attestationSignature,challengeWire:wire,challengeSignature:sign(null,frame(possessionPurpose,wire),keys.central.privateKey),deviceSignature:sign(null,frame(devicePurpose,wire),keys.device.privateKey),actorSignature:sign(null,frame(actorPurpose,wire),keys.actor.privateKey)},trust:{centralPin:pin(central),approverPin:pin(approver),devicePin:pin(device),actorPin:pin(keys.actor),challengeId:c.challengeId,actorUserId:g.userId,actorGrantOperationId:g.operationId}};
 };
 const verifyPossession=(f:any)=>withRead(client=>checkVenueNationalFeePreparationPossessionV2(client,f.input,f.trust));
 let possession:any;
 it('genuine device and distinct scoped actor sign the exact central preparation challenge; duplicate proof is evidence only',async()=>{
   const before=await created(),authCount=await db.venueSyncAuthorization.count(),reviewCount=await db.venueReturnReview.count();
   possession=possessionFor();
   const result=await verifyPossession(possession);
   expect(result).toMatchObject({decision:'NATIONAL_POSSESSION_EVIDENCE_CANDIDATE_ONLY',manifestSha256:proposal.manifestSha256,pinnedDeviceSigningKeyPossessionCompared:true,pinnedActorSigningKeyPossessionCompared:true,nativeGrantHeadCompared:true,nativeActorScopePrerequisitesCompared:true,nativeExistingOperationCollisionCompared:true,requiresDurableDeviceAndActorEnrollment:true,requiresEncryptionKeyPossession:true,requiresTransactionalChallengeConsumption:true,requiresExclusiveStageAuthority:true,requiresTransactionalReplay:true,leaseIssued:false,deviceEnrolled:false,exportAuthorized:false,applyAuthorized:false,ackAuthorized:false,moneyMovementAuthorized:false,handbackAuthorized:false});
   expect(await verifyPossession(possession)).toEqual(result);
   expect(result.proofDigest).toMatch(/^[a-f0-9]{64}$/);expect(result).not.toHaveProperty('manifestWire');
   expect(await created()).toEqual(before);expect(await db.venueSyncAuthorization.count()).toBe(authCount);expect(await db.venueReturnReview.count()).toBe(reviewCount);
 });
 it('rejects re-signed cross-scope challenge, wrong trusted expected nonce/actor, existing receipt UUID, wrong device/actor and same key reuse',async()=>{
   const before=await created(),bad= [
     possessionFor({stageId:randomUUID()}),possessionFor({authorityId:randomUUID()}),
     possessionFor({actorGrantReceiptDigest:'f'.repeat(64)}),possessionFor({attestationSha256:'c'.repeat(64)}),
     possessionFor({actorUserId:kz}),possessionFor({challengeId:payment2.operationId}),possessionFor({challengeId:proposedRequest.packageId}),
     possessionFor({}, {central,device:wrongActor,actor:actorKey}),
     possessionFor({}, {central,device,actor:device}),
     {...possession,trust:{...possession.trust,actorPin:pin(wrongActor)}},
     {...possession,trust:{...possession.trust,challengeId:randomUUID()}},
     {...possession,trust:{...possession.trust,actorUserId:kz}},
     {...possession,input:{...possession.input,actorSignature:possession.input.deviceSignature}},
     {...possession,input:{...possession.input,challengeWire:Buffer.concat([possession.input.challengeWire,Buffer.from(' ')])}}
   ];
   for(const f of bad)await expect(verifyPossession(f)).rejects.toThrow('NATIONAL_POSSESSION_CANDIDATE_HOLD');
   expect(await created()).toEqual(before);
 });
 it('native possession fails on any legacy authority and actual clock expiry even in held RR',async()=>{
   const legacy=await db.venueSyncAuthorization.create({data:{stageId:event,baselineSha256:'a'.repeat(64),tokenHash:'b'.repeat(64),expiresAt:new Date('2000-01-01'),revokedAt:new Date('2000-01-02')}});
   try{await expect(verifyPossession(possession)).rejects.toThrow('NATIONAL_POSSESSION_CANDIDATE_HOLD');}
   finally{await db.venueSyncAuthorization.delete({where:{id:legacy.id}});}
   await withRead(async client=>{
     const row=(await client.query("SELECT clock_timestamp() AS now")).rows[0],short=possessionFor({expiresAt:new Date(row.now.getTime()+300).toISOString()});
     await client.query('SELECT pg_sleep(0.5)');
     await expect(checkVenueNationalFeePreparationPossessionV2(client,short.input,short.trust)).rejects.toThrow('NATIONAL_POSSESSION_CANDIDATE_HOLD');
   });
 });
 it('concurrent genuine collection changes fresh snapshot, not existing read view; old signed intent cannot prepare new baseline',async()=>{
   await withRead(async client=>{
    expect((await attest(client)).manifestSha256).toBe(proposal.manifestSha256);
    await auth(req().post(pathV2+'/payment'),a).send({...payment,operationId:syntheticReturn.operationId}).expect(200);
    // Snapshot attestation is not a lock and makes no authority claim.
    expect((await attest(client)).manifestSha256).toBe(proposal.manifestSha256);
   });
   await expect(withRead(client=>attest(client))).rejects.toThrow('NATIONAL_CENTRAL_PREPARATION_HOLD');
   await expect(verifyNative(syntheticReturn)).rejects.toMatchObject({code:'NATIONAL_NATIVE_SNAPSHOT_HOLD'});
   await expect(verifyPossession(possession)).rejects.toThrow('NATIONAL_POSSESSION_CANDIDATE_HOLD');
   expect(await db.entryFeeReceipt.count()).toBe(2);
 });

 it('actual grant erasure or disable after issue cannot pass a fresh native snapshot',async()=>{
   const before=await created(),mixed=await db.registration.findFirstOrThrow({where:{stageId:event,id:{notIn:[op,op2]}},select:{id:true}});
   const f=await makeNativeSignedVenueFixture(db,event,a,mixed.id,isBassRaceClass);
   expect(await verifyNative(f)).toMatchObject({nativeGrantHeadCompared:true,applyAuthorized:false,ackAuthorized:false});
   proposedRequest={...proposedRequest,authorityId:randomUUID(),packageId:randomUUID(),issuedAt:new Date().toISOString()};
   proposal=await withRead(client=>prepareVenueNationalFeeCentralSnapshotV2(client,proposedRequest,pin(central).fingerprint));
   intent=intentFor();attestedProposal=await withRead(client=>attest(client));
   const fresh=possessionFor();expect(await verifyPossession(fresh)).toMatchObject({nativeGrantHeadCompared:true,leaseIssued:false});
   await db.user.update({where:{id:a},data:{isActive:false}});
   await expect(verifyNative(f)).rejects.toMatchObject({code:'NATIONAL_NATIVE_SNAPSHOT_HOLD'});
   await expect(verifyPossession(fresh)).rejects.toThrow('NATIONAL_POSSESSION_CANDIDATE_HOLD');
   // Reactivation does not restore the old scoped calendar marker. The older
   // raw grant-head evidence alone still says candidate, not online authority.
   await db.user.update({where:{id:a},data:{isActive:true}});
   expect(await db.user.findUnique({where:{id:a},select:{regionalReadAuthorityRevision:true}})).toEqual({regionalReadAuthorityRevision:null});
   expect(await verifyNative(f)).toMatchObject({nativeGrantHeadCompared:true,applyAuthorized:false});
   await expect(verifyPossession(fresh)).rejects.toThrow('NATIONAL_POSSESSION_CANDIDATE_HOLD');
   await login(a);
   await auth(req().post(pathV2+'/payment'),a).send(payment).expect(403);
   expect(await created()).toEqual(before);
 });
});
