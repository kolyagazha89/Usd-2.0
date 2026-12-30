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
const suite=process.env.USD_PARTNER_EVENT_DRAFT_TEST==='1'?describe:describe.skip;
suite('separate partner proposal capability actual HTTP / auth / PG18',()=>{
 let db:PrismaService,app:INestApplication,jwt:JwtService,deletion:AdminDeletionService;
 const admin='proposal-admin',admin2='proposal-admin2',a='proposal-partner-a',b='proposal-partner-b',judge='proposal-judge',outsider='proposal-outsider';
 const season='proposal-season-by',foreign='proposal-season-kz',intSeason='proposal-season-int',stage='proposal-stage-by';
 const revA=randomUUID(),revB=randomUUID(),revJudge=randomUUID(),password='Fixture-password-2027!',release='e'.repeat(40),tokens:Record<string,string>={};
 const previousCwd=process.cwd();let metadataDir:string|undefined;
 const gateKeys=[REGIONAL_STAFF_READ_GATE,REGIONAL_STAFF_READ_RELEASE,REGIONAL_STAFF_HOLD_GATE,PARTNER_EVENT_DRAFT_GATE,PARTNER_EVENT_DRAFT_RELEASE_SHA] as const,oldEnv=Object.fromEntries(gateKeys.map(k=>[k,process.env[k]]));
 const path=(id:string)=>`/competition-contexts/admin/regional-staff/users/${id}/event-draft-authority`,calendarPath=(id:string)=>`/competition-contexts/admin/regional-staff/users/${id}/calendar-authority`,holdPath=(id:string)=>`/competition-contexts/admin/regional-staff/users/${id}/activation-hold`,proposals='/competition-contexts/partner/event-drafts';
 const req=()=>request(app.getHttpServer());const auth=(r:request.Test,id=admin)=>r.set('Authorization','Bearer '+tokens[id]);
 const login=async(id:string)=>{const response=await req().post('/auth/login').send({email:id+'@example.invalid',password}).expect(201);tokens[id]=response.body.accessToken;return response.body;};
 const grantInput=async(id:string)=>{const {body}=await auth(req().get(path(id))).expect(200);expect(body.status).toBe('NONE');expect(body.preparation).not.toBeNull();const {calendarOperationId,calendarReceiptDigest,draftRevision,policyDigest}=body.preparation;return {kind:'ACTIVE_DRAFT_ONLY',operationId:randomUUID(),expectedGeneration:0,previousOperationId:null,previousReceiptDigest:null,calendarOperationId,calendarReceiptDigest,draftRevision,policyDigest};};
 const revokeInput=(row:any)=>({kind:'REVOKED_DRAFT_ONLY',operationId:randomUUID(),expectedGeneration:1,previousOperationId:row.operationId,previousReceiptDigest:row.receiptDigest,calendarOperationId:row.calendarOperationId,calendarReceiptDigest:row.calendarReceiptDigest,draftRevision:row.draftRevision,policyDigest:row.policyDigest});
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
  const mod=await Test.createTestingModule({controllers:[PartnerEventDraftController,RegionalStaffActiveReadController,RegionalStaffActivationHoldController,AuthController,CompetitionContextsController,EntryFeeAdminController,ResultsController],providers:[{provide:PrismaService,useValue:db},{provide:AuthService,useValue:authService},{provide:CompetitionContextsService,useValue:{adminCatalog:never,createScopedStageDraft:never}},{provide:EntryFeeAdminService,useValue:{countries:never}},{provide:ResultsService,useValue:{findByStageAdmin:never,create:never}},{provide:ResultDeletionService,useValue:{}},{provide:BassRaceTextImportService,useValue:{preview:never}}]}).compile();
  app=mod.createNestApplication();const reflector=mod.get(Reflector);app.useGlobalGuards(new JwtAuthGuard(jwt,reflector,db),new RolesGuard(reflector,db));app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));await app.init();await app.listen(0,'127.0.0.1');
  for(const id of [admin,admin2,a,b,judge,outsider])await login(id);
 });
 afterAll(async()=>{for(const k of gateKeys){if(oldEnv[k]===undefined)delete process.env[k];else process.env[k]=oldEnv[k];}if(app)await app.close();else if(db)await db.$disconnect();process.chdir(previousCwd);if(metadataDir)rmSync(metadataDir,{recursive:true,force:true});});
 let aGrant:any,bGrant:any,proposal:any,createdInput:ReturnType<typeof createInput>;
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
 it('actual proposal create and exact replay; foreign/disabled season, foreign scope or publication/finance/global fields cannot pass',async()=>{
  const before=await counts();createdInput=createInput();
  await auth(req().post(proposals),a).send({...createdInput,seasonId:foreign,calendarDate:'2092-06-01'}).expect(403);await auth(req().post(proposals),a).send({...createdInput,seasonId:intSeason,calendarDate:'2093-06-01'}).expect(403);await auth(req().post(proposals),a).send({...createdInput,seasonId:'proposal-season-draft',calendarDate:'2094-06-01'}).expect(403);
  for(const field of [{status:'PUBLISHED'},{hostCountryCode:'RU'},{seriesCode:'INT'},{entryFee:100},{registrationOpen:true}])await auth(req().post(proposals),a).send({...createdInput,...field}).expect(400);
  proposal=(await auth(req().post(proposals),a).send(createdInput).expect(200)).body;expect(proposal).toMatchObject({seasonId:season,countryCode:'BY',seriesCode:'USD_BY',status:'PROPOSAL_DRAFT',generation:1,stageCreationAuthorized:false,publishAuthorized:false,financialAuthority:false});
  expect((await auth(req().post(proposals),a).send(createdInput).expect(200)).body).toMatchObject({replayed:true,id:proposal.id,receiptDigest:proposal.receiptDigest});
  await auth(req().post(proposals),a).send({...createdInput,operationId:randomUUID()}).expect(409);await auth(req().post(proposals),a).send({...createdInput,name:'Different'}).expect(409);
  expect((await auth(req().get(proposals),a).expect(200)).body).toMatchObject({countryCode:'BY',seriesCode:'USD_BY',seasons:[{id:season,year:2091,name:season}]});expect(proposal.operationId).toBe(createdInput.operationId);expect((await auth(req().get(proposals),a).expect(200)).body.items.map((p:any)=>p.id)).toEqual([proposal.id]);expect((await auth(req().get(proposals),b).expect(200)).body.items).toEqual([]);await auth(req().get(proposals+'/'+proposal.id),b).expect(404);
  await auth(req().post('/competition-contexts/admin/stages/drafts'),a).send({}).expect(403);await auth(req().get('/entry-fees/admin/countries'),a).expect(403);await auth(req().post('/results'),a).send({}).expect(403);await auth(req().get('/auth/admin/users'),a).expect(403);
  expect(await counts()).toEqual({...before,proposals:before.proposals+1,operations:before.operations+1});
 });
 it('own CAS, exact receipt replay and two concurrent edits; other partner cannot modify or learn proposal',async()=>{
  const edit={operationId:randomUUID(),expectedRevision:proposal.revision,name:'Edited event',city:null,calendarDate:'2091-06-02'};
  await auth(req().patch(proposals+'/'+proposal.id),b).send(edit).expect(404);
  const saved=(await auth(req().patch(proposals+'/'+proposal.id),a).send(edit).expect(200)).body;expect(saved).toMatchObject({generation:2,name:'Edited event',city:null,calendarDate:'2091-06-02'});
  expect((await auth(req().patch(proposals+'/'+proposal.id),a).send(edit).expect(200)).body).toMatchObject({replayed:true,revision:saved.revision});await auth(req().post(proposals),a).send(createdInput).expect(409);
  const edits=['First concurrent','Second concurrent'].map(name=>auth(req().patch(proposals+'/'+proposal.id),a).send({...edit,operationId:randomUUID(),expectedRevision:saved.revision,name}));const responses=await Promise.all(edits);expect(responses.map(r=>r.status).sort()).toEqual([200,409]);proposal=responses.find(r=>r.status===200)!.body;expect(proposal.generation).toBe(3);
  const [row]=await db.$queryRaw<{generation:number}[]>`SELECT generation FROM "PartnerEventDraftProposal" WHERE id=${proposal.id}::uuid`;expect(row.generation).toBe(3);
 });
 it('DB rejects direct draft rewrite and truncation; injected audit failure rolls back real proposal and operation',async()=>{
  const before=await counts();await expect(db.$executeRaw`UPDATE "PartnerEventDraftProposal" SET name='Unreviewed' WHERE id=${proposal.id}::uuid`).rejects.toThrow();await expect(db.$executeRawUnsafe('TRUNCATE "PartnerEventDraftOperation"')).rejects.toThrow();
  await db.$executeRawUnsafe(`CREATE FUNCTION fixture_proposal_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action='PARTNER_EVENT_PROPOSAL_CREATED' THEN RAISE EXCEPTION 'fixture audit rejection'; END IF; RETURN NEW; END $$`);await db.$executeRawUnsafe('CREATE TRIGGER fixture_proposal_failure BEFORE INSERT ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION fixture_proposal_failure()');
  try{await auth(req().post(proposals),a).send(createInput('Audit failed proposal')).expect(500);expect(await counts()).toEqual(before);}finally{await db.$executeRawUnsafe('DROP TRIGGER fixture_proposal_failure ON "AuditLog"');await db.$executeRawUnsafe('DROP FUNCTION fixture_proposal_failure()');}
 });
 it('terminal revoke works while gate off and blocks a waiting proposal request; calendar read still independent after new login',async()=>{
  const revoke=revokeInput(aGrant),old=process.env[PARTNER_EVENT_DRAFT_RELEASE_SHA];process.env[PARTNER_EVENT_DRAFT_RELEASE_SHA]='f'.repeat(40);try{await auth(req().get(proposals),a).expect(503);expect((await auth(req().get(path(a))).expect(200)).body.releaseEnabled).toBe(false);process.env[PARTNER_EVENT_DRAFT_RELEASE_SHA]=old;
   const actor=jwt.verify<{sub:string;fid:string;exp:number}>(tokens[admin]);const credential={user:{sub:actor.sub,role:'ADMIN' as const,sportAuthorityMode:'LEGACY_RU' as const},authenticatedSessionFamilyId:actor.fid,authenticatedAccessExpiresAt:actor.exp*1000};let entered!:()=>void,releaseTx!:()=>void;const enteredPromise=new Promise<void>(r=>entered=r),releasePromise=new Promise<void>(r=>releaseTx=r);
   const txPromise=db.$transaction(async tx=>{const enlisted={$transaction:async(run:(client:typeof tx)=>Promise<unknown>)=>run(tx)} as unknown as Pick<PrismaService,'$transaction'>;await writePartnerEventDraftAuthority(enlisted,credential,a,revoke);entered();await releasePromise;},{isolationLevel:'ReadCommitted',timeout:15000});
   await enteredPromise;const before=await counts();const pending=auth(req().post(proposals),a).send(createInput('Revocation race')).then(r=>r);try{let waiting=false;for(let i=0;i<80;i++){const [r]=await db.$queryRaw<{waiting:boolean}[]>`SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid() AND wait_event_type='Lock' AND query LIKE '%FOR NO KEY UPDATE%') AS waiting`;if(r.waiting){waiting=true;break;}await new Promise(r=>setTimeout(r,25));}expect(waiting).toBe(true);}finally{releaseTx();await txPromise;}
   expect([401,403]).toContain((await pending).status);const after=await counts();expect(after.proposals).toBe(before.proposals);expect(after.operations).toBe(before.operations);await login(a);await auth(req().get('/competition-contexts/regional-staff/read/calendar'),a).expect(200);await auth(req().get(proposals),a).expect(403);
   process.env[PARTNER_EVENT_DRAFT_RELEASE_SHA]='f'.repeat(40);const revoked=(await auth(req().post(path(b))).send(revokeInput(bGrant)).expect(200)).body;expect(revoked).toMatchObject({status:'REVOKED_DRAFT_ONLY',releaseEnabled:false});await auth(req().get('/auth/me'),b).expect(401);
  }finally{process.env[PARTNER_EVENT_DRAFT_RELEASE_SHA]=old;}
 });
 it('old user deletion marker cannot erase proposal ledger; confirmed new erasure removes scoped proposal/receipts only',async()=>{
  const before=await counts();await expect(db.$transaction(async tx=>{await tx.$queryRaw`SELECT set_config('usd.regional_staff_hold_erase_user',${a},true)`;await tx.$queryRaw`SELECT set_config('usd.regional_staff_read_erase_user',${a},true)`;await tx.user.delete({where:{id:a}});})).rejects.toThrow();expect(await counts()).toEqual(before);
  const linked=await db.auditLog.create({data:{userId:admin2,action:'PARTNER_EVENT_PROPOSAL_AUTHORITY_GRANTED',entity:'SyntheticReceipt',entityId:'unrelated-entity',metadata:{operationId:aGrant.operationId}}});
  const linkedOperation=await db.auditLog.create({data:{userId:admin2,action:'PARTNER_EVENT_PROPOSAL_EDITED',entity:'SyntheticReceipt',entityId:'unrelated-entity',metadata:{operationId:proposal.operationId}}});
  const unrelated=await db.auditLog.create({data:{userId:admin2,action:'UNRELATED_FIXTURE_AUDIT',entity:'SyntheticReceipt',entityId:'unrelated-entity',metadata:{operationId:aGrant.operationId}}});
  const preview=await deletion.preview('user',a,adminRequest);expect(preview.counts).toMatchObject({partnerEventDraftAuthorityReceipts:2,partnerEventDraftProposals:1,partnerEventDraftOperations:3});await deletion.remove('user',a,{confirmation:preview.label,fingerprint:preview.fingerprint},adminRequest);
  expect(await counts()).toMatchObject({authority:before.authority-2,proposals:0,operations:0,stage:before.stage,fees:before.fees});
  expect(await db.auditLog.findUnique({where:{id:linked.id}})).toBeNull();expect(await db.auditLog.findUnique({where:{id:linkedOperation.id}})).toBeNull();expect(await db.auditLog.findUnique({where:{id:unrelated.id}})).not.toBeNull();
  const actorPreview=await deletion.preview('user',admin,adminRequest);expect(actorPreview.counts.partnerEventDraftAuthorityActs).toBe(2);await deletion.remove('user',admin,{confirmation:actorPreview.label,fingerprint:actorPreview.fingerprint},adminRequest);
  const receipts=await db.$queryRaw<{actorId:string|null}[]>`SELECT "actorId" FROM "PartnerEventDraftAuthority" WHERE "userId"=${b}`;expect(receipts).toHaveLength(2);expect(receipts.every(r=>r.actorId===null)).toBe(true);
 });
});
