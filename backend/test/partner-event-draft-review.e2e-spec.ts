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
import {PartnerEventDraftReviewController} from '../src/competition-contexts/partner-event-draft-review.controller';
import {PARTNER_REVIEW_RELEASE,PARTNER_REVIEW_RELEASE_SHA,PARTNER_REVIEW_RELEASE_VALUE,readCentralPartnerProposal} from '../src/competition-contexts/partner-event-draft-review';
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
import {PARTNER_EVENT_DRAFT_GATE,PARTNER_EVENT_DRAFT_GATE_VALUE,PARTNER_EVENT_DRAFT_RELEASE_SHA,writePartnerEventDraftAuthority} from '../src/competition-contexts/partner-event-draft';
import type {AuthenticatedRequest} from '../src/auth/authenticated-request';

jest.setTimeout(30000);
const suite=process.env.USD_PARTNER_EVENT_REVIEW_TEST==='1'?describe:describe.skip;
suite('central partner review actual HTTP / auth / PG18',()=>{
 let db:PrismaService,app:INestApplication,jwt:JwtService,deletion:AdminDeletionService;
 const admin='proposal-admin',admin2='proposal-admin2',a='proposal-partner-a',b='proposal-partner-b',judge='proposal-judge',outsider='proposal-outsider';
 const season='proposal-season-by',foreign='proposal-season-kz',intSeason='proposal-season-int',stage='proposal-stage-by';
 const revA=randomUUID(),revB=randomUUID(),revJudge=randomUUID(),password='Fixture-password-2027!',release='e'.repeat(40),tokens:Record<string,string>={};
 const previousCwd=process.cwd();let metadataDir:string|undefined;
 const gateKeys=[REGIONAL_STAFF_READ_GATE,REGIONAL_STAFF_READ_RELEASE,REGIONAL_STAFF_HOLD_GATE,PARTNER_EVENT_DRAFT_GATE,PARTNER_EVENT_DRAFT_RELEASE_SHA,PARTNER_REVIEW_RELEASE,PARTNER_REVIEW_RELEASE_SHA,'USD_FOREIGN_STAGE_DRAFT_RELEASE','USD_FOREIGN_SEASON_DRAFT_RELEASE'] as const,oldEnv=Object.fromEntries(gateKeys.map(k=>[k,process.env[k]]));
 const path=(id:string)=>`/competition-contexts/admin/regional-staff/users/${id}/event-draft-authority`,calendarPath=(id:string)=>`/competition-contexts/admin/regional-staff/users/${id}/calendar-authority`,holdPath=(id:string)=>`/competition-contexts/admin/regional-staff/users/${id}/activation-hold`,proposals='/competition-contexts/partner/event-drafts';
 const review='/competition-contexts/admin/partner-event-proposals';
 const query='?countryCode=BY&seriesCode=USD_BY&seasonId='+season+'&status=PENDING';
 const req=()=>request(app.getHttpServer());const auth=(r:request.Test,id=admin)=>r.set('Authorization','Bearer '+tokens[id]);
 const login=async(id:string)=>{const response=await req().post('/auth/login').send({email:id+'@example.invalid',password}).expect(201);tokens[id]=response.body.accessToken;return response.body;};
 const grantInput=async(id:string)=>{const {body}=await auth(req().get(path(id))).expect(200);expect(body.status).toBe('NONE');expect(body.preparation).not.toBeNull();const {calendarOperationId,calendarReceiptDigest,draftRevision,policyDigest}=body.preparation;return {kind:'ACTIVE_DRAFT_ONLY',operationId:randomUUID(),expectedGeneration:0,previousOperationId:null,previousReceiptDigest:null,calendarOperationId,calendarReceiptDigest,draftRevision,policyDigest};};
 const _revokeInput=(row:any)=>({kind:'REVOKED_DRAFT_ONLY',operationId:randomUUID(),expectedGeneration:1,previousOperationId:row.operationId,previousReceiptDigest:row.receiptDigest,calendarOperationId:row.calendarOperationId,calendarReceiptDigest:row.calendarReceiptDigest,draftRevision:row.draftRevision,policyDigest:row.policyDigest});
 const calendarActivate=async(id:string,role:'PARTNER'|'JUDGE',stageId:string|null,rev:string)=>{
  await auth(req().post(holdPath(id))).send({kind:'PREPARED_HOLD',operationId:randomUUID(),expectedGeneration:0,previousOperationId:null,previousReceiptDigest:null,role,countryCode:'BY',seriesCode:'USD_BY',stageId,draftRevision:rev,policyDigest:regionalStaffPolicyDigest(role,stageId)}).expect(200);
  const {body}=await auth(req().get(calendarPath(id))).expect(200);const {holdOperationId,holdReceiptDigest,draftRevision,readPolicyDigest}=body.preparation;
  await auth(req().post(calendarPath(id))).send({kind:'ACTIVE_READ_ONLY',operationId:randomUUID(),expectedGeneration:0,previousOperationId:null,previousReceiptDigest:null,holdOperationId,holdReceiptDigest,draftRevision,readPolicyDigest}).expect(200);await login(id);
 };
 const createInput=(name='Synthetic event')=>({operationId:randomUUID(),seasonId:season,name,city:'Synthetic city',calendarDate:'2091-06-01'});
 const counts=async()=>({proposals:(await db.$queryRaw<{count:number}[]>`SELECT count(*)::int AS count FROM "PartnerEventDraftProposal"`)[0].count,operations:(await db.$queryRaw<{count:number}[]>`SELECT count(*)::int AS count FROM "PartnerEventDraftOperation"`)[0].count,authority:(await db.$queryRaw<{count:number}[]>`SELECT count(*)::int AS count FROM "PartnerEventDraftAuthority"`)[0].count,stage:await db.stage.count(),roles:await db.role.count(),seriesGrants:await db.userSeriesRoleGrant.count(),stageGrants:await db.userStageRoleGrant.count(),fees:await db.entryFeeParticipationCycle.count()});
 const adminRequest={user:{sub:admin2,role:'ADMIN',sportAuthorityMode:'LEGACY_RU'},ip:'isolated-proposal-fixture'} as AuthenticatedRequest;
 beforeAll(async()=>{
  const url=new URL(process.env.DATABASE_URL??'postgresql://invalid');if(!['postgresql:','postgres:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)||url.pathname!=='/usd_partner_event_draft'||url.search||url.hash||process.env.USD_VENUE_LAN_MODE==='true')throw Error('Use an empty disposable central loopback database');
  db=new PrismaService();const [server]=await db.$queryRaw<{database:string;version:number}[]>`SELECT current_database() AS database,current_setting('server_version_num')::int AS version`;if(server.database!=='usd_partner_event_draft'||server.version<180000||server.version>=190000||await db.user.count()||await db.stage.count()||await db.season.count()||await db.country.count({where:{code:'BY'}})||(await counts()).proposals)throw Error('Verified dedicated empty PostgreSQL 18 database required');
  metadataDir=mkdtempSync(join(tmpdir(),'usd-partner-event-release-'));writeFileSync(join(metadataDir,'usd-release.json'),JSON.stringify({revision:release}));process.chdir(metadataDir);
  process.env[REGIONAL_STAFF_READ_GATE]=REGIONAL_STAFF_READ_GATE_VALUE;process.env[REGIONAL_STAFF_READ_RELEASE]=release;process.env[REGIONAL_STAFF_HOLD_GATE]=REGIONAL_STAFF_HOLD_GATE_VALUE;process.env[PARTNER_EVENT_DRAFT_GATE]=PARTNER_EVENT_DRAFT_GATE_VALUE;process.env[PARTNER_EVENT_DRAFT_RELEASE_SHA]=release;
  await db.country.create({data:{code:'BY',name:'Synthetic BY',currencyCode:'BYN',isEnabled:true}});await db.competitionSeries.create({data:{code:'USD_BY',countryCode:'BY',name:'Synthetic BY',kind:'NATIONAL',isEnabled:true}});await db.country.update({where:{code:'KZ'},data:{isEnabled:true}});await db.competitionSeries.update({where:{code:'KZ'},data:{isEnabled:true}});
  for(const [id,seriesCode,year,status,isActive] of [[season,'USD_BY',2091,'ACTIVE',true],[foreign,'KZ',2092,'ACTIVE',true],[intSeason,'INT',2093,'ACTIVE',true],['proposal-season-draft','USD_BY',2094,'DRAFT',false]] as const)await db.season.create({data:{id,seriesCode,year,name:id,status,isActive}});
  await db.stage.create({data:{id:stage,seasonId:season,name:'Synthetic published stage',stageNumber:1,date:new Date('2091-02-01T12:00:00Z'),status:'PUBLISHED',hostCountryCode:'BY'}});
  const passwordHash=await bcrypt.hash(password,4);for(const id of [admin,admin2,a,b,judge,outsider])await db.user.create({data:{id,email:id+'@example.invalid',passwordHash,role:[admin,admin2].includes(id)?'ADMIN':'PARTICIPANT',emailVerifiedAt:new Date()}});
  for(const [userId,role,stageId,revision] of [[a,'PARTNER',null,revA],[b,'PARTNER',null,revB],[judge,'JUDGE',stage,revJudge]] as const)await db.regionalStaffAssignmentDraft.create({data:{userId,role,countryCode:'BY',seriesCode:'USD_BY',stageId,revision}});
  jwt=new JwtService({secret:'disposable-partner-event-fixture-secret'});const authService=new AuthService(db,jwt,{} as never),never=()=>{throw Error('unauthorized handler was invoked');};
  deletion=new AdminDeletionService(db,new RecordsService(db),new ResultsRankingService(db),new MediaService(db));
  const mod=await Test.createTestingModule({controllers:[PartnerEventDraftReviewController,PartnerEventDraftController,RegionalStaffActiveReadController,RegionalStaffActivationHoldController,AuthController,CompetitionContextsController,EntryFeeAdminController,ResultsController],providers:[{provide:PrismaService,useValue:db},{provide:AuthService,useValue:authService},{provide:CompetitionContextsService,useValue:{adminCatalog:never,createScopedStageDraft:never}},{provide:EntryFeeAdminService,useValue:{countries:never}},{provide:ResultsService,useValue:{findByStageAdmin:never,create:never}},{provide:ResultDeletionService,useValue:{}},{provide:BassRaceTextImportService,useValue:{preview:never}}]}).compile();
  app=mod.createNestApplication();const reflector=mod.get(Reflector);app.useGlobalGuards(new JwtAuthGuard(jwt,reflector,db),new RolesGuard(reflector,db));app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));await app.init();await app.listen(0,'127.0.0.1');
  for(const id of [admin,admin2,a,b,judge,outsider])await login(id);
 });
 afterAll(async()=>{for(const k of gateKeys){if(oldEnv[k]===undefined)delete process.env[k];else process.env[k]=oldEnv[k];}if(app)await app.close();else if(db)await db.$disconnect();process.chdir(previousCwd);if(metadataDir)rmSync(metadataDir,{recursive:true,force:true});});
 let aGrant:any,bGrant:any,proposal:any;
 it('real calendar partner/judge access alone cannot write proposals; explicitly pinned second grant and new session required',async()=>{
  await auth(req().post(proposals),outsider).send(createInput()).expect(403);
  await calendarActivate(a,'PARTNER',null,revA);await calendarActivate(b,'PARTNER',null,revB);await calendarActivate(judge,'JUDGE',stage,revJudge);
  await auth(req().get('/competition-contexts/regional-staff/read/calendar'),a).expect(200);await auth(req().post(proposals),a).send(createInput()).expect(403);await auth(req().post(proposals),judge).send(createInput()).expect(403);
  expect((await auth(req().get(path(judge))).expect(200)).body.preparation).toBeNull();await auth(req().get(path(a)),a).expect(403);
  const input=await grantInput(a),old=process.env[PARTNER_EVENT_DRAFT_RELEASE_SHA];process.env[PARTNER_EVENT_DRAFT_RELEASE_SHA]='f'.repeat(40);try{await auth(req().post(path(a))).send(input).expect(503);expect((await auth(req().get(path(a))).expect(200)).body.preparation).toBeNull();}finally{process.env[PARTNER_EVENT_DRAFT_RELEASE_SHA]=old;}
  aGrant=(await auth(req().post(path(a))).send(input).expect(200)).body;expect(aGrant).toMatchObject({status:'ACTIVE_DRAFT_ONLY',generation:1,stageCreationAuthorized:false,financialAuthority:false,globalAuthority:false});await auth(req().get('/auth/me'),a).expect(401);await login(a);
  bGrant=(await auth(req().post(path(b))).send(await grantInput(b)).expect(200)).body;await login(b);
  expect((await counts()).authority).toBe(2);expect((await counts()).seriesGrants).toBe(0);expect((await counts()).stageGrants).toBe(0);
 });
 const reviewInput=(p:any,decision:'REJECTED'|'APPROVED_DRAFT')=>({operationId:randomUUID(),expectedRevision:p.revision,expectedReceiptDigest:p.receiptDigest,expectedCountryCode:'BY',expectedSeriesCode:'USD_BY',expectedSeasonId:season,decision,reason:decision==='REJECTED'?'Synthetic rejection':null});
 it('read queue gate off, reject exactly once, stale/retry and no Stage',async()=>{
  proposal=(await auth(req().post(proposals),a).send(createInput('Reject candidate')).expect(200)).body;
  await auth(req().get(review+query),a).expect(403);
  await auth(req().get(review+query+'&unexpected=true')).expect(400);
  const list=(await auth(req().get(review+query)).expect(200)).body;expect(list.items.map((p:any)=>p.id)).toEqual([proposal.id]);expect(list.reviewEnabled).toBe(false);
  await auth(req().post(review+'/'+proposal.id+'/review')).send(reviewInput(proposal,'REJECTED')).expect(503);
  process.env[PARTNER_REVIEW_RELEASE]=PARTNER_REVIEW_RELEASE_VALUE;process.env[PARTNER_REVIEW_RELEASE_SHA]=release;
  const before=await counts(),input=reviewInput(proposal,'REJECTED');
  await auth(req().post(review+'/'+proposal.id+'/review')).send({...input,expectedCountryCode:'KZ'}).expect(409);
  await auth(req().post(review+'/'+proposal.id+'/review'),a).send(input).expect(403);
  const result=(await auth(req().post(review+'/'+proposal.id+'/review')).send(input).expect(200)).body;expect(result).toMatchObject({decision:'REJECTED',stageId:null,replayed:false,publicationAuthorized:false});
  expect((await auth(req().post(review+'/'+proposal.id+'/review')).send(input).expect(200)).body.replayed).toBe(true);
  await auth(req().post(review+'/'+proposal.id+'/review')).send({...input,operationId:randomUUID()}).expect(409);
  await auth(req().patch(proposals+'/'+proposal.id),a).send({operationId:randomUUID(),expectedRevision:proposal.revision,name:'Edited after terminal',city:null,calendarDate:'2091-06-02'}).expect(409);
  expect((await auth(req().get(proposals+'/'+proposal.id),a).expect(200)).body.review.decision).toBe('REJECTED');expect(await counts()).toEqual(before);
  await expect(db.$executeRaw`UPDATE "PartnerEventDraftProposal" SET name='Illegal' WHERE id=${proposal.id}::uuid`).rejects.toThrow();
 });
 it('approval fails closed on exact global season contract, then actual disposable postcontract allows one unpublished Stage',async()=>{
  const p=(await auth(req().post(proposals),a).send(createInput('Approve candidate')).expect(200)).body;
  const input=reviewInput(p,'APPROVED_DRAFT'),before=await counts();
  await auth(req().post(review+'/'+p.id+'/review')).send(input).expect(503);
  process.env.USD_FOREIGN_STAGE_DRAFT_RELEASE='POST_CONTRACT_ROLLBACK_RETIRED_V1';process.env.USD_FOREIGN_SEASON_DRAFT_RELEASE='POST_CONTRACT_ROLLBACK_RETIRED_V1';
  await auth(req().post(review+'/'+p.id+'/review')).send(input).expect(409);expect(await counts()).toEqual(before);
  // Dedicated loopback DB authenticated above: exact contract change, never
  // performed against production, never relax the service catalog proof.
  await db.$executeRawUnsafe('DROP INDEX public."Season_year_key"');
  const results=await Promise.all([auth(req().post(review+'/'+p.id+'/review')).send(input),auth(req().post(review+'/'+p.id+'/review'),admin2).send({...input,operationId:randomUUID()})]);
  expect(results.map(x=>x.status).sort()).toEqual([200,409]);const saved=results.find(x=>x.status===200)!.body;
  expect(saved).toMatchObject({decision:'APPROVED_DRAFT',stageNumber:2,publicationAuthorized:false,financialAuthority:false});
  const stage=await db.stage.findUnique({where:{id:saved.stageId}});expect(stage).toMatchObject({name:p.name,city:p.city,status:'DRAFT',hostCountryCode:'BY',seasonId:season,registrationOpen:false,registrationStartsAt:null,registrationEndsAt:null,startsAt:null,startTimeMsk:null,eventTimeZone:null,resultsPublishedAt:null});
  expect((await counts()).stage).toBe(before.stage+1);
  expect(await db.stageClass.count({where:{stageId:saved.stageId}})).toBe(0);
  expect(await db.registration.count({where:{stageId:saved.stageId}})).toBe(0);
  expect(await db.entryFeeParticipationCycle.count({where:{stageId:saved.stageId}})).toBe(0);
  await expect(db.stage.delete({where:{id:saved.stageId}})).rejects.toThrow();
 });
 it('central detail cannot combine old fields with a review of a concurrently edited revision',async()=>{
  const initial=(await auth(req().post(proposals),b).send(createInput('Original interleaved')).expect(200)).body;
  const credential=jwt.verify<{sub:string;fid:string;exp:number}>(tokens[admin]);
  let intercepted=false,latest:any;
  const wrapped={$transaction:async(run:any,options:any)=>db.$transaction(async tx=>run(new Proxy(tx,{get(target,key){
   const value=Reflect.get(target,key);if(key!=='$queryRaw')return typeof value==='function'?value.bind(target):value;
   return async(...args:any[])=>{
    const rows=await Reflect.apply(value,target,args);
    if(!intercepted&&String((args[0] as TemplateStringsArray).join('?')).includes('FROM "PartnerEventDraftOperation" WHERE "operationId"')){
     intercepted=true;
     latest=(await auth(req().patch(proposals+'/'+initial.id),b).send({operationId:randomUUID(),expectedRevision:initial.revision,name:'Edited during detail',city:null,calendarDate:'2091-06-02'}).expect(200)).body;
     await auth(req().post(review+'/'+initial.id+'/review'),admin2).send(reviewInput(latest,'REJECTED')).expect(200);
    }
    return rows;
   };
  }})),options)} as unknown as Pick<PrismaService,'$transaction'>;
  await expect(readCentralPartnerProposal(wrapped,{user:{sub:credential.sub,role:'ADMIN',sportAuthorityMode:'LEGACY_RU'} as AuthenticatedRequest['user'],authenticatedSessionFamilyId:credential.fid,authenticatedAccessExpiresAt:credential.exp*1000},initial.id)).rejects.toMatchObject({status:409});
  expect(intercepted).toBe(true);
  const fresh=(await auth(req().get(review+'/'+initial.id)).expect(200)).body;
  expect(fresh).toMatchObject({name:'Edited during detail',revision:latest.revision,receiptDigest:latest.receiptDigest,review:{decision:'REJECTED',proposalRevision:latest.revision,proposalReceiptDigest:latest.receiptDigest}});
  const partner=(await auth(req().get(proposals+'/'+initial.id),b).expect(200)).body;
  expect(partner).toMatchObject({revision:latest.revision,review:{decision:'REJECTED',stageId:null}});
  expect(Object.keys(partner.review).sort()).toEqual(['decision','reason','stageId']);
 });
 it('injected audit failure rolls back approval and stale revoked grant may only be rejected',async()=>{
  const p=(await auth(req().post(proposals),b).send(createInput('Rollback and revoke')).expect(200)).body;
  const before=await counts(),input=reviewInput(p,'APPROVED_DRAFT');
  await db.$executeRawUnsafe(`CREATE FUNCTION fixture_review_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action='PARTNER_EVENT_PROPOSAL_REVIEWED' THEN RAISE EXCEPTION 'fixture review audit rejection'; END IF; RETURN NEW; END $$`);
  await db.$executeRawUnsafe('CREATE TRIGGER fixture_review_failure BEFORE INSERT ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION fixture_review_failure()');
  try{await auth(req().post(review+'/'+p.id+'/review')).send(input).expect(500);expect(await counts()).toEqual(before);const rows=await db.$queryRaw<{count:number}[]>`SELECT count(*)::int AS count FROM "PartnerEventDraftReview" WHERE "proposalId"=${p.id}::uuid`;expect(rows[0].count).toBe(0);}finally{await db.$executeRawUnsafe('DROP TRIGGER fixture_review_failure ON "AuditLog"');await db.$executeRawUnsafe('DROP FUNCTION fixture_review_failure()');}
  await auth(req().post(path(b))).send(_revokeInput(bGrant)).expect(200);
  expect([403,409]).toContain((await auth(req().post(review+'/'+p.id+'/review')).send(input)).status);
  await auth(req().post(review+'/'+p.id+'/review')).send(reviewInput(p,'REJECTED')).expect(200);expect((await counts()).stage).toBe(before.stage);
 });
 it('old four erasure markers fail closed; reviewer erasure preserves terminal owner decision',async()=>{
  const before=await counts();
  await expect(db.$transaction(async tx=>{await tx.$queryRaw`SELECT set_config('usd.regional_staff_hold_erase_user',${a},true)`;await tx.$queryRaw`SELECT set_config('usd.regional_staff_read_erase_user',${a},true)`;await tx.$queryRaw`SELECT set_config('usd.regional_judge_inspection_erase_user',${a},true)`;await tx.$queryRaw`SELECT set_config('usd.partner_event_draft_erase_user',${a},true)`;await tx.user.delete({where:{id:a}});})).rejects.toThrow();expect(await counts()).toEqual(before);
  const preview=await deletion.preview('user',admin,adminRequest);expect(preview.counts.partnerProposalReviewActs).toBeGreaterThanOrEqual(1);
  await deletion.remove('user',admin,{confirmation:preview.label,fingerprint:preview.fingerprint},adminRequest);
  const receipt=await db.$queryRaw<{reviewerId:string|null;decision:string}[]>`SELECT "reviewerId",decision::text FROM "PartnerEventDraftReview" WHERE "proposalId"=${proposal.id}::uuid`;expect(receipt).toEqual([{reviewerId:null,decision:'REJECTED'}]);
  expect((await auth(req().get(review+'/'+proposal.id),admin2).expect(200)).body.review.decision).toBe('REJECTED');
 });
 it('confirmed owner erasure includes terminal reviews and preserves central Stage',async()=>{
  const before=await counts();
  const preview=await deletion.preview('user',a,adminRequest);expect(preview.counts).toMatchObject({partnerProposalReviews:2});
  await deletion.remove('user',a,{confirmation:preview.label,fingerprint:preview.fingerprint},adminRequest);
  expect((await counts()).stage).toBe(before.stage);
  const rows=await db.$queryRaw<{count:number}[]>`SELECT count(*)::int AS count FROM "PartnerEventDraftReview" WHERE "ownerId"=${a}`;expect(rows[0].count).toBe(0);
 });
});
