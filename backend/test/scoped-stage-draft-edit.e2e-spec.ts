import {createHash,randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {jest} from '@jest/globals';
import {INestApplication,ValidationPipe} from '@nestjs/common';
import {Reflector} from '@nestjs/core';
import {JwtService} from '@nestjs/jwt';
import {Test} from '@nestjs/testing';
import request from 'supertest';
import {Client} from 'pg';
import {PrismaService} from '../src/prisma/prisma.service';
import {JwtAuthGuard} from '../src/auth/jwt-auth.guard';
import {RolesGuard} from '../src/auth/roles.guard';
import {CompetitionContextsController} from '../src/competition-contexts/competition-contexts.controller';
import {CompetitionContextsService} from '../src/competition-contexts/competition-contexts.service';
import {ScopedStageDraftEditController} from '../src/competition-contexts/scoped-stage-draft-edit.controller';
import {lockLegacyAuthority} from '../src/auth/legacy-authority-lock';
import {assertExactNativeMigrationHistory} from './fixtures/assert-native-migration-history';
jest.setTimeout(30000);
const suite=process.env.USD_SCOPED_STAGE_EDIT_NATIVE_TEST==='1'?describe:describe.skip;
suite('disabled national stage descriptive edit: real HTTP and PostgreSQL18',()=>{
 let db:PrismaService,app:INestApplication,raw:Client;
 const gates=['USD_FOREIGN_SEASON_DRAFT_RELEASE','USD_FOREIGN_STAGE_DRAFT_RELEASE','USD_FOREIGN_STAGE_DRAFT_EDIT_RELEASE'] as const;
 const previous=Object.fromEntries(gates.map(k=>[k,process.env[k]])),enabled='POST_CONTRACT_ROLLBACK_RETIRED_V1';
 const admin='stage-edit-admin',editor='stage-edit-admin2',participant='stage-edit-participant',season='stage-edit-kz';
 const scope={seriesCode:'KZ',seasonId:season,year:2196,hostCountryCode:'KZ'};
 const tokens:Record<string,string>={},jwt=new JwtService({secret:'disposable-scoped-stage-edit-fixture'});
 const req=()=>request(app.getHttpServer());const auth=(r:request.Test,id=admin)=>r.set('Authorization',tokens[id]);
 const createPath='/competition-contexts/admin/stages/drafts',path=(stageId:string)=>`/competition-contexts/admin/stages/${stageId}/draft-edit`;
 const creation=(name:string,overrides:Record<string,unknown>={})=>({operationId:randomUUID(),seasonId:season,expectedSeriesCode:'KZ',expectedSeasonYear:2196,hostCountryCode:'KZ',name,city:'Алматы',calendarDate:'2196-02-29',...overrides});
 const create=(body:unknown,actor=admin)=>auth(req().post(createPath),actor).send(body as object);
 const read=(stageId:string,overrides:Record<string,unknown>={},actor=admin)=>auth(req().get(path(stageId)).query({...scope,...overrides}),actor);
 const edit=(stageId:string,token:string,fields:Record<string,unknown>,actor=admin)=>auth(req().patch(path(stageId)),actor).send({...scope,expectedEditVersion:token,...fields});
 const fields=(name:string,city:string|null='Алматы',calendarDate='2196-02-29')=>({name,city,calendarDate});
 const stamp=async(stageId:string)=>(await raw.query<{name:string;date:string;revision:string}>(`SELECT name,to_char(date,'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS date,to_char("updatedAt" AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS revision FROM "Stage" WHERE id=$1`,[stageId])).rows[0];
 const auditCount=(stageId:string)=>db.auditLog.count({where:{entity:'Stage',entityId:stageId,action:'SCOPED_STAGE_DRAFT_EDITED'}});
 const contractSql=()=>{const sql=readFileSync(resolve('test/fixtures/scoped-season-year-contract-rehearsal.sql'),'utf8');expect(createHash('sha256').update(sql).digest('hex')).toBe('1af8518409cb70eae627cbe707ca7e6e04da5b8c76b98bd374205d5c50db5bdc');return sql;};
 async function start(){
  db=new PrismaService();
  const mod=await Test.createTestingModule({controllers:[CompetitionContextsController,ScopedStageDraftEditController],providers:[CompetitionContextsService,{provide:PrismaService,useValue:db}]}).compile();
  app=mod.createNestApplication();app.useGlobalGuards(new JwtAuthGuard(jwt,mod.get(Reflector),db),new RolesGuard(mod.get(Reflector),db));app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));await app.init();
 }
 async function zone(value:'UTC'|'Europe/Paris'){
  await app.close();await raw.query(value==='UTC'?'ALTER DATABASE usd_scoped_stage_edit_test SET timezone TO \'UTC\'':"ALTER DATABASE usd_scoped_stage_edit_test SET timezone TO 'Europe/Paris'");await start();
  expect((await db.$queryRaw<{zone:string}[]>`SELECT current_setting('TimeZone') AS zone`)[0].zone).toBe(value);
 }
 beforeAll(async()=>{
  const url=new URL(process.env.DATABASE_URL??'postgresql://invalid');
  if(!['postgresql:','postgres:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)||url.pathname!=='/usd_scoped_stage_edit_test'||url.search||url.hash||process.env.USD_VENUE_LAN_MODE==='true')throw Error('Explicit empty disposable loopback PG18 required');
  raw=new Client({connectionString:url.toString(),statement_timeout:20000});await raw.connect();
  const native=(await raw.query(`SELECT current_database() AS database,current_setting('server_version_num')::int AS version,(SELECT count(*) FROM "User")::int AS users,(SELECT count(*) FROM "Stage")::int AS stages,(SELECT count(*) FROM "Season")::int AS seasons,(SELECT count(*) FROM "Participant")::int AS participants,(SELECT count(*) FROM "AuditLog")::int AS audits`)).rows[0];
  expect(native).toMatchObject({database:'usd_scoped_stage_edit_test',users:0,stages:0,seasons:0,participants:0,audits:0});expect(native.version>=180000&&native.version<190000).toBe(true);
  console.log('Exact applied migrations',await assertExactNativeMigrationHistory(raw));
  const physical=(await raw.query(`SELECT column_name,data_type,datetime_precision FROM information_schema.columns WHERE table_schema='public' AND table_name='Stage' AND column_name IN ('date','updatedAt') ORDER BY column_name`)).rows;
  expect(physical).toEqual([{column_name:'date',data_type:'timestamp without time zone',datetime_precision:3},{column_name:'updatedAt',data_type:'timestamp with time zone',datetime_precision:3}]);
await raw.query("ALTER DATABASE usd_scoped_stage_edit_test SET timezone TO 'UTC'");
  await start();
  for(const id of [admin,editor,participant]){
   await db.user.create({data:{id,email:id+'@example.invalid',passwordHash:'fixture',role:id===participant?'PARTICIPANT':'ADMIN',emailVerifiedAt:new Date()}});
   const fid='family-'+id;await db.refreshSession.create({data:{userId:id,familyId:fid,tokenHash:'fixture-'+id,expiresAt:new Date(Date.now()+900000)}});
   tokens[id]='Bearer '+jwt.sign({sub:id,fid},{issuer:process.env.JWT_ISSUER??'usd-2.0-api',audience:process.env.JWT_AUDIENCE??'usd-2.0-client',expiresIn:'15m'});
  }
  await db.season.create({data:{id:season,seriesCode:'KZ',name:'Synthetic KZ',year:2196,status:'DRAFT',isActive:false}});
  for(const gate of gates)process.env[gate]=enabled;
 });
 afterAll(async()=>{for(const gate of gates){if(previous[gate]===undefined)delete process.env[gate];else process.env[gate]=previous[gate]}if(app)await app.close();else if(db)await db.$disconnect();if(raw)await raw.end()});
 let stageId:string,original:any;
 it('old global key, all independent gate states, central actor and exact route scope',async()=>{
  original=creation('Original stage');await create(original).expect(409);expect(await db.stage.count()).toBe(0);
  await raw.query(contractSql());stageId=(await create(original).expect(201)).body.id;expect(stageId).toBeTruthy();
  await req().get(path(stageId)).query(scope).expect(401);await read(stageId,{},participant).expect(403);await edit(stageId,'a'.repeat(64),fields('forbidden'),participant).expect(403);
  for(const gate of gates){delete process.env[gate];expect((await read(stageId).expect(200)).body).toMatchObject({editable:false,editVersion:null,reasonCode:'SCOPED_STAGE_DRAFT_EDIT_GATE_CLOSED'});await edit(stageId,'a'.repeat(64),fields('forbidden')).expect(409);process.env[gate]=enabled;}
  await read(stageId,{year:2197}).expect(409);await read(stageId,{hostCountryCode:'RU'}).expect(400);await read(stageId,{extra:'forbidden'}).expect(400);
  const proof=(await read(stageId).expect('Cache-Control','no-store').expect(200)).body;expect(proof).toMatchObject({editable:true,editAuthorized:false,snapshot:{name:'Original stage',city:'Алматы',calendarDate:'2196-02-29'}});
  await edit(stageId,proof.editVersion,fields('Original stage')).expect(409);
  expect(await auditCount(stageId)).toBe(0);
  await raw.query('CREATE UNIQUE INDEX "Season_year_key" ON "Season"(year)');
  expect((await read(stageId).expect(200)).body.reasonCode).toBe('SCOPED_STAGE_DRAFT_EDIT_SCHEMA_UNREADY');
  await edit(stageId,proof.editVersion,fields('Blocked by old key')).expect(409);
  await raw.query(contractSql());
 });
 it('UTC / Europe-Paris exact CAS and actual civil noon; concurrent competing edit one winner',async()=>{
  const utc=(await read(stageId).expect(200)).body,initial=await stamp(stageId);
  await zone('Europe/Paris');expect((await read(stageId).expect(200)).body.editVersion).toBe(utc.editVersion);
  await db.stage.create({data:{seasonId:season,stageNumber:90,name:'Paris archived duplicate',city:'Алматы',date:new Date('2196-03-01T22:30:00.000Z'),hostCountryCode:'KZ',status:'CANCELLED',isDeleted:true}});
  expect((await edit(stageId,utc.editVersion,fields('Paris archived duplicate','Алматы','2196-03-01')).expect(409)).body.code).toBe('SCOPED_STAGE_DRAFT_EDIT_DUPLICATE');
  expect(await stamp(stageId)).toEqual(initial);

  const attempts=await Promise.all([edit(stageId,utc.editVersion,fields('First winner',null,'2196-03-01')),edit(stageId,utc.editVersion,fields('Second winner',null,'2196-03-01'))]);
  expect(attempts.map(r=>r.status).sort()).toEqual([200,409]);
  const receipt=attempts.find(r=>r.status===200)!.body,actual=await stamp(stageId);
  expect(actual).toMatchObject({name:receipt.snapshot.name,date:'2196-03-01T12:00:00.000Z'});expect(actual.revision>initial.revision).toBe(true);expect(await auditCount(stageId)).toBe(1);
  expect((await read(stageId).expect(200)).body.editVersion).toBe(receipt.editVersion);
  await zone('UTC');expect((await read(stageId).expect(200)).body.editVersion).toBe(receipt.editVersion);
  await edit(stageId,utc.editVersion,fields('Stale edit')).expect(409);
  const row=await db.stage.findUniqueOrThrow({where:{id:stageId}});
  expect(row).toMatchObject({status:'DRAFT',hostCountryCode:'KZ',seasonId:season,stageNumber:1,registrationOpen:false,startTimeMsk:null,eventTimeZone:null,startsAt:null});
  expect(await db.registration.count()).toBe(0);expect(await db.stageEntryFeeTariffVersion.count()).toBe(0);expect(await db.userStageRoleGrant.count()).toBe(0);
 });
 it('actual post-create audit ABA and actor audit erasure never recreate lineage',async()=>{
  const body=creation('ABA original'),created=(await create(body).expect(201)).body,id=created.id;
  const first=(await read(id).expect(200)).body,createStamp=await stamp(id);
  const yResponse=await edit(id,first.editVersion,fields('ABA edited'),editor);expect(yResponse.status).toBe(200);const y=yResponse.body;
  const x=(await edit(id,y.editVersion,fields('ABA original'),editor).expect(200)).body;
  expect(x.editVersion).not.toBe(first.editVersion);expect((await stamp(id)).revision>createStamp.revision).toBe(true);expect(await auditCount(id)).toBe(2);
  await create(body).expect(409);
  // Same authority gate and actor audit purge as permanent account deletion.
  await db.$transaction(async tx=>{await lockLegacyAuthority(tx);await tx.auditLog.deleteMany({where:{userId:editor}});await tx.user.delete({where:{id:editor}});});
  expect(await auditCount(id)).toBe(0);expect((await read(id).expect(200)).body).toMatchObject({editable:false,reasonCode:'SCOPED_STAGE_DRAFT_EDIT_AUDIT_UNPROVEN',editVersion:null});
  await edit(id,first.editVersion,fields('Replayed')).expect(409);await create(body).expect(409);expect((await stamp(id)).name).toBe('ABA original');
 });
 it('real related history, staff draft, non-FK notice, archived duplicate and audit rollback protect exact stage',async()=>{
  const created=(await create(creation('Protected stage')).expect(201)).body,id=created.id;
  const proof=(await read(id).expect(200)).body;
  const job=await db.importJob.create({data:{stageId:id}});
  expect((await read(id).expect(200)).body.reasonCode).toBe('SCOPED_STAGE_DRAFT_EDIT_HISTORY');await edit(id,proof.editVersion,fields('Blocked')).expect(409);
  await db.importJob.delete({where:{id:job.id}});
  await db.regionalStaffAssignmentDraft.create({data:{userId:participant,role:'JUDGE',countryCode:'KZ',seriesCode:'KZ',stageId:id,revision:randomUUID()}});
  expect((await read(id).expect(200)).body.reasonCode).toBe('SCOPED_STAGE_DRAFT_EDIT_HISTORY');await edit(id,proof.editVersion,fields('Blocked')).expect(409);
  await db.regionalStaffAssignmentDraft.delete({where:{userId:participant}});
  const notice=await db.emailNotificationLog.create({data:{eventKey:'synthetic-stage-edit-notice',type:'fixture',recipient:'synthetic@example.invalid',stageId:id}});
  expect((await read(id).expect(200)).body.reasonCode).toBe('SCOPED_STAGE_DRAFT_EDIT_HISTORY');await edit(id,proof.editVersion,fields('Blocked')).expect(409);await db.emailNotificationLog.delete({where:{id:notice.id}});
  const push=await db.pushMessage.create({data:{eventKey:'synthetic-stage-edit-push',category:'fixture',title:'Fixture',body:'Fixture',path:'/fixture',stageId:id}});
  expect((await read(id).expect(200)).body.reasonCode).toBe('SCOPED_STAGE_DRAFT_EDIT_HISTORY');await db.pushMessage.delete({where:{id:push.id}});
  await db.stage.create({data:{seasonId:season,stageNumber:99,name:'Archived duplicate',city:'Алматы',date:new Date('2196-02-29T12:00:00Z'),hostCountryCode:'KZ',status:'CANCELLED',isDeleted:true}});
  await edit(id,proof.editVersion,fields('Archived duplicate')).expect(409);
  const before=await stamp(id);
  await raw.query(`CREATE FUNCTION fixture_stage_edit_audit_reject() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action='SCOPED_STAGE_DRAFT_EDITED' THEN RAISE EXCEPTION 'fixture audit rejection'; END IF; RETURN NEW; END $$`);
  await raw.query('CREATE TRIGGER fixture_stage_edit_audit_reject BEFORE INSERT ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION fixture_stage_edit_audit_reject()');
  try{await edit(id,proof.editVersion,fields('Atomic rejection')).expect(500);expect(await stamp(id)).toEqual(before);expect(await auditCount(id)).toBe(0);}
  finally{await raw.query('DROP TRIGGER fixture_stage_edit_audit_reject ON "AuditLog"');await raw.query('DROP FUNCTION fixture_stage_edit_audit_reject()');}
  await raw.query('BEGIN');await raw.query('SELECT pg_advisory_xact_lock(hashtext($1))',[id]);
  try{await edit(id,proof.editVersion,fields('Mutex blocked')).expect(409);}finally{await raw.query('ROLLBACK');}
  expect(await stamp(id)).toEqual(before);expect(await auditCount(id)).toBe(0);
 });
});
