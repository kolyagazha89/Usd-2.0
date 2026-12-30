import {randomUUID} from 'node:crypto';
import {jest} from '@jest/globals';
import {INestApplication,ValidationPipe} from '@nestjs/common';
import {Reflector} from '@nestjs/core';
import {JwtService} from '@nestjs/jwt';
import {Test} from '@nestjs/testing';
import request from 'supertest';
import {CompetitionContextsController} from '../src/competition-contexts/competition-contexts.controller';
import {CompetitionContextsService} from '../src/competition-contexts/competition-contexts.service';
import {PrismaService} from '../src/prisma/prisma.service';
import {JwtAuthGuard} from '../src/auth/jwt-auth.guard';
import {AuthService} from '../src/auth/auth.service';
import {RolesGuard} from '../src/auth/roles.guard';
import {lockLegacyAuthority} from '../src/auth/legacy-authority-lock';
import {AdminDeletionService} from '../src/admin-deletion/admin-deletion.service';
import {RecordsService} from '../src/records/records.service';
import {ResultsRankingService} from '../src/results/results-ranking.service';
import {MediaService} from '../src/media/media.service';
import type {AuthenticatedRequest} from '../src/auth/authenticated-request';

jest.setTimeout(30000);
const suite=process.env.USD_REGIONAL_STAFF_DRAFT_TEST==='1'?describe:describe.skip;
const deferred=()=>{let resolve!:()=>void;const promise=new Promise<void>(r=>{resolve=r;});return {promise,resolve};};
const settled=<T>(promise:Promise<T>)=>promise.then(value=>({ok:true as const,value}),error=>({ok:false as const,error}));

suite('planning-only regional staff assignment on native PostgreSQL 18',()=>{
 let db:PrismaService,app:INestApplication,deletion:AdminDeletionService;
 const admin='regional-staff-admin',delegated='regional-staff-delegate',unverified='regional-staff-unverified',target='regional-staff-target',erasure='regional-staff-erasure',other='regional-staff-other';
 const base='/competition-contexts/admin/regional-staff/users';
 const path=(id=target)=>base+'/'+id;
 const tokens:Record<string,string>={};
 const req=()=>request(app.getHttpServer());
 const auth=(r:request.Test,id=admin)=>r.set('Authorization',tokens[id]);
 const get=(id=target,actor=admin)=>auth(req().get(path(id)),actor);
 const put=(body:unknown,id=target,actor=admin)=>auth(req().put(path(id)),actor).send(body as object);
 const withdraw=(expectedRevision:string,id=target,actor=admin)=>auth(req().post(path(id)+'/withdraw'),actor).send({expectedRevision});
 const draft=(overrides:Record<string,unknown>={})=>({expectedRevision:null,role:'PARTNER',countryCode:'BY',stageId:null,...overrides});
 const adminRequest={user:{sub:admin,role:'ADMIN',sportAuthorityMode:'LEGACY_RU'},ip:'isolated-staff-fixture'} as AuthenticatedRequest;
 const snapshot=async(id=target)=>({
  user:await db.user.findUniqueOrThrow({where:{id},select:{id:true,role:true,customRoleId:true,sportAuthorityMode:true,isActive:true,updatedAt:true}}),
  sessions:await db.refreshSession.findMany({where:{userId:id},orderBy:{id:'asc'}}),
  series:await db.userSeriesRoleGrant.findMany({where:{userId:id}}),
  stages:await db.userStageRoleGrant.findMany({where:{userId:id}}),
 });
 beforeAll(async()=>{
  const url=new URL(process.env.DATABASE_URL??'postgresql://invalid');
  if(!['postgresql:','postgres:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)||url.pathname!=='/usd_regional_staff_draft'||url.search||url.hash||process.env.USD_VENUE_LAN_MODE==='true')throw Error('Use an empty disposable central loopback database');
  db=new PrismaService();
  const [server]=await db.$queryRaw<{database:string;version:number}[]>`SELECT current_database() AS database,current_setting('server_version_num')::int AS version`;
  if(server.database!=='usd_regional_staff_draft'||server.version<180000||server.version>=190000||await db.user.count()||await db.stage.count()||await db.season.count()||await db.regionalStaffAssignmentDraft.count()||await db.country.count({where:{code:'BY'}}))throw Error('Verified dedicated empty PostgreSQL 18 database required');
  deletion=new AdminDeletionService(db,new RecordsService(db),new ResultsRankingService(db),new MediaService(db));
  await db.country.create({data:{code:'BY',name:'Беларусь',currencyCode:'BYN',isEnabled:false}});
  await db.competitionSeries.create({data:{code:'USD_BY',countryCode:'BY',name:'USD Беларусь',kind:'NATIONAL',isEnabled:false}});
  for(const [id,seriesCode,year] of [['staff-ru-season',null,2091],['staff-by-season','USD_BY',2092],['staff-int-season','INT',2093]] as const)await db.season.create({data:{id,year,seriesCode,name:id,isActive:false,status:'DRAFT'}});
  for(const [id,seasonId,number,isDeleted,status] of [
   ['staff-ru-stage','staff-ru-season',1,false,'DRAFT'],['staff-by-stage','staff-by-season',1,false,'DRAFT'],
   ['staff-by-other-stage','staff-by-season',2,false,'DRAFT'],['staff-by-cancelled','staff-by-season',3,false,'CANCELLED'],
   ['staff-by-deleted','staff-by-season',4,true,'DRAFT'],['staff-int-stage','staff-int-season',1,false,'DRAFT'],
  ] as const)await db.stage.create({data:{id,seasonId,stageNumber:number,name:id,date:new Date('2092-01-30T12:00:00Z'),status,isDeleted,...(id==='staff-int-stage'?{hostCountryCode:'BY'}:{})}});
  const mod=await Test.createTestingModule({controllers:[CompetitionContextsController],providers:[CompetitionContextsService,{provide:PrismaService,useValue:db}]}).compile();
  app=mod.createNestApplication();
  const jwt=new JwtService({secret:'disposable-regional-staff-fixture'}),reflector=mod.get(Reflector);
  app.useGlobalGuards(new JwtAuthGuard(jwt,reflector,db),new RolesGuard(reflector,db));
  app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));
  await app.init();
  const legacy=await db.role.create({data:{key:'fixture-legacy-judge',name:'Current independent existing role',permissions:{competitioncontexts:['*'],results:['create']}}});
  for(const id of [admin,delegated,unverified,target,erasure,other]){
   await db.user.create({data:{id,email:id+'@example.invalid',passwordHash:'fixture',role:id===admin?'ADMIN':'PARTICIPANT',emailVerifiedAt:id===unverified?null:new Date(),customRoleId:[target,delegated].includes(id)?legacy.id:null}});
   const fid='family-'+id;
   await db.refreshSession.create({data:{userId:id,familyId:fid,tokenHash:'fixture-'+id,expiresAt:new Date(Date.now()+900000)}});
   tokens[id]='Bearer '+jwt.sign({sub:id,fid},{issuer:process.env.JWT_ISSUER??'usd-2.0-api',audience:process.env.JWT_AUDIENCE??'usd-2.0-client',expiresIn:'15m'});
  }
 });
 afterAll(async()=>{if(app)await app.close();else if(db)await db.$disconnect();});
 it('requires fresh central ADMIN, strict body, no activation or mixed context',async()=>{
  await req().get(path()).expect(401);
  await get(target,delegated).expect(403);
  await put(draft(),target,delegated).expect(403);
  await withdraw(randomUUID(),target,delegated).expect(403);
  await get('missing').expect(404);
  expect((await get(admin).expect(200)).body).toMatchObject({editable:false,assignment:null,activationAuthorized:false});
  expect((await get(unverified).expect(200)).body).toMatchObject({editable:false,assignment:null});
  await put(draft(),admin).expect(409);
  await put(draft(),unverified).expect(409);
  for(const bad of [{countryCode:'ZZ'},{countryCode:'by'},{role:'ADMIN'},{role:'PARTNER',stageId:'staff-by-stage'},{activationAuthorized:true},{seriesCode:'USD_BY'}])await put(draft(bad)).expect(400);
  await auth(req().get(path()+'?countryCode=BY')).expect(400);
  await auth(req().post(path()+'/activate')).expect(404);
  await db.user.update({where:{id:admin},data:{isActive:false}});
  try{await put(draft()).expect(401);}finally{await db.user.update({where:{id:admin},data:{isActive:true}});}
  const old=process.env.USD_VENUE_LAN_MODE;process.env.USD_VENUE_LAN_MODE='true';
  try{await get().expect(403);}finally{if(old===undefined)delete process.env.USD_VENUE_LAN_MODE;else process.env.USD_VENUE_LAN_MODE=old;}
  expect(await db.regionalStaffAssignmentDraft.count()).toBe(0);
 });
 it('persists exact nonactivated national representative and does not change effective roles or sessions',async()=>{
  const before=await snapshot();
  const rolesBefore=await db.role.findMany({orderBy:{id:'asc'}});
  const empty=(await get().expect('Cache-Control','no-store').expect(200)).body;
  expect(empty).toMatchObject({version:1,capability:'REGIONAL_STAFF_DRAFT_ONLY',userId:target,editable:true,assignment:null,activationAuthorized:false});
  expect(empty.roles.map((x:{role:string})=>x.role)).toEqual(['PARTNER','JUDGE']);
  expect(empty.countries).toEqual(expect.arrayContaining([{countryCode:'BY',countryName:'Беларусь',seriesCode:'USD_BY',seriesName:'USD Беларусь',enabled:false}]));
  expect(empty.countries.every((x:{seriesCode:string})=>x.seriesCode!=='INT')).toBe(true);
  const created=(await put(draft()).expect(200)).body;
  expect(created.assignment).toEqual({role:'PARTNER',countryCode:'BY',seriesCode:'USD_BY',stageId:null,revision:expect.stringMatching(/^[a-f0-9-]{36}$/)});
  expect(created.activationAuthorized).toBe(false);
  const directory=new AuthService(db,{} as never,{} as never);
  const rows=await directory.adminListUsers();
  const listed=rows.find(row=>row.id===target)!;
  expect(listed.role).toBe('PARTICIPANT');
  expect(listed.regionalStaffDraft).toEqual({role:'PARTNER',countryCode:'BY',seriesCode:'USD_BY',stageId:null,series:{code:'USD_BY',kind:'NATIONAL',countryCode:'BY',country:{code:'BY',name:'Беларусь'}},stage:null});
  expect(rows.find(row=>row.id===other)?.regionalStaffDraft).toBeNull();
  expect(listed.regionalStaffDraft).not.toHaveProperty('revision');

  expect((await get().expect(200)).body).toEqual(created);
  expect((await put(draft({expectedRevision:created.assignment.revision})).expect(200)).body).toEqual(created);
  await put(draft()).expect(409);
  expect(await snapshot()).toEqual(before);
  expect(await db.role.findMany({orderBy:{id:'asc'}})).toEqual(rolesBefore);
  expect(await db.auditLog.count({where:{entityId:target,action:'REGIONAL_STAFF_DRAFT_CREATED'}})).toBe(1);
  // A raw wrong Country→Series pair is impossible in the actual native DB.
  await expect(db.regionalStaffAssignmentDraft.update({where:{userId:target},data:{countryCode:'RU'}})).rejects.toMatchObject({code:'P2003'});
 });
 it('judge can bind an exact matching stage; two stale editors get only one winner/audit and never see foreign fixtures',async()=>{
  const before=await snapshot();
  const current=(await get().expect(200)).body.assignment;
  for(const stageId of ['staff-ru-stage','staff-int-stage','staff-by-cancelled','staff-by-deleted','missing'])await put(draft({role:'JUDGE',stageId,expectedRevision:current.revision})).expect(409);
  const competing=await Promise.all(['staff-by-stage','staff-by-other-stage'].map(stageId=>put(draft({role:'JUDGE',stageId,expectedRevision:current.revision}))));
  expect(competing.map(x=>x.status).sort()).toEqual([200,409]);
  const winner=competing.find(x=>x.status===200)!.body.assignment;
  expect(winner).toMatchObject({role:'JUDGE',countryCode:'BY',seriesCode:'USD_BY'});
  expect(winner.revision).not.toBe(current.revision);
  expect((await get().expect(200)).body.assignment).toEqual(winner);
  expect(await db.auditLog.count({where:{entityId:target,action:'REGIONAL_STAFF_DRAFT_UPDATED'}})).toBe(1);
  expect(await snapshot()).toEqual(before);
  // A bound stage is not silently converted to country-wide on deletion.
  await expect(deletion.preview('stage',winner.stageId,adminRequest)).rejects.toMatchObject({status:409});
  await expect(db.stage.delete({where:{id:winner.stageId}})).rejects.toMatchObject({code:'P2003'});
  await db.stage.update({where:{id:winner.stageId},data:{status:'CANCELLED'}});
  const directory=new AuthService(db,{} as never,{} as never);
  const stale=(await directory.adminListUsers()).find(row=>row.id===target)?.regionalStaffDraft;
  expect(stale).toMatchObject({role:'JUDGE',countryCode:'BY',seriesCode:'USD_BY',stageId:winner.stageId,stage:{id:winner.stageId,isDeleted:false,status:'CANCELLED',season:{seriesCode:'USD_BY'}}});

  expect((await get().expect(200)).body.assignment).toEqual(winner);
  await put(draft({role:'JUDGE',stageId:winner.stageId,expectedRevision:winner.revision})).expect(409);
  await withdraw(current.revision).expect(409);
  // A target that subsequently becomes inactive can still have its draft withdrawn.
  await db.user.update({where:{id:target},data:{isActive:false}});
  expect((await get().expect(200)).body).toMatchObject({editable:false,assignment:winner});
  expect((await withdraw(winner.revision).expect(200)).body).toMatchObject({assignment:null,activationAuthorized:false,editable:false});
  await withdraw(winner.revision).expect(409);
  expect(await db.regionalStaffAssignmentDraft.findUnique({where:{userId:target}})).toBeNull();
  expect(await db.userSeriesRoleGrant.count()).toBe(0);expect(await db.userStageRoleGrant.count()).toBe(0);
 });
 it('holds a bounded concurrent stage deletion conflict and retains the exact previous snapshot',async()=>{
  const entered=deferred(),release=deferred();
  const holder=settled(db.$transaction(async tx=>{await tx.stage.delete({where:{id:'staff-ru-stage'}});entered.resolve();await release.promise;},{timeout:10000}));
  await entered.promise;
  try{
   await put(draft({role:'JUDGE',countryCode:'RU',stageId:'staff-ru-stage'}),other).expect(409);
   expect((await get(other).expect(200)).body.assignment).toBeNull();
  }finally{release.resolve();expect((await holder).ok).toBe(true);}
  expect(await db.stage.findUnique({where:{id:'staff-ru-stage'}})).toBeNull();
  await put(draft({role:'JUDGE',countryCode:'RU',stageId:'staff-ru-stage'}),other).expect(409);
 });
 it('rolls back draft when its audit insert fails',async()=>{
  const before=await snapshot(other);
  await db.$executeRawUnsafe(`CREATE FUNCTION fixture_regional_staff_audit_reject() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
   IF NEW.action='REGIONAL_STAFF_DRAFT_CREATED' AND NEW."entityId"='regional-staff-other' THEN RAISE EXCEPTION 'fixture regional audit rejection'; END IF; RETURN NEW;
  END $$`);
  let trigger=false;
  try{
   await db.$executeRawUnsafe('CREATE TRIGGER fixture_regional_staff_audit_reject BEFORE INSERT ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION fixture_regional_staff_audit_reject()');
   trigger=true;
   const service=new CompetitionContextsService(db);
   await expect(service.saveRegionalStaffDraft(adminRequest.user,other,draft())).rejects.toThrow();
   expect(await db.regionalStaffAssignmentDraft.findUnique({where:{userId:other}})).toBeNull();
   expect(await snapshot(other)).toEqual(before);
  }finally{
   if(trigger)await db.$executeRawUnsafe('DROP TRIGGER fixture_regional_staff_audit_reject ON "AuditLog"');
   await db.$executeRawUnsafe('DROP FUNCTION fixture_regional_staff_audit_reject()');
  }
 });
 it('rejects stale permanent user preview, cascades only confirmed draft and purges its ordinary audit',async()=>{
  const preview=await deletion.preview('user',erasure,adminRequest);
  expect(preview.counts.regionalStaffDrafts).toBe(0);
  await put(draft(),erasure).expect(200);
  await expect(deletion.remove('user',erasure,{confirmation:preview.label,fingerprint:preview.fingerprint},adminRequest)).rejects.toMatchObject({status:409});
  const confirmed=await deletion.preview('user',erasure,adminRequest);
  expect(confirmed.counts.regionalStaffDrafts).toBe(1);
  const response=await deletion.remove('user',erasure,{confirmation:confirmed.label,fingerprint:confirmed.fingerprint},adminRequest);
  expect(response).toMatchObject({success:true,counts:{regionalStaffDrafts:1}});
  expect(await db.user.findUnique({where:{id:erasure}})).toBeNull();
  expect(await db.regionalStaffAssignmentDraft.findUnique({where:{userId:erasure}})).toBeNull();
  expect(await db.auditLog.count({where:{entityId:erasure,action:{startsWith:'REGIONAL_STAFF_DRAFT_'}}})).toBe(0);
  expect(await db.auditLog.count({where:{entityId:erasure,action:'PERMANENT_DELETE'}})).toBe(1);
 });
 it('fresh authority-gate read refuses a new draft that commits after outer deletion snapshot',async()=>{
  const preview=await deletion.preview('user',other,adminRequest);
  const entered=deferred(),release=deferred();
  const holder=settled(db.$transaction(async tx=>{
   await lockLegacyAuthority(tx);
   await tx.regionalStaffAssignmentDraft.create({data:{userId:other,role:'PARTNER',countryCode:'BY',seriesCode:'USD_BY',stageId:null,revision:randomUUID()}});
   entered.resolve();await release.promise;
  },{isolationLevel:'ReadCommitted',timeout:15000}));
  await entered.promise;
  const removing=settled(deletion.remove('user',other,{confirmation:preview.label,fingerprint:preview.fingerprint},adminRequest));
  try{
   const deadline=Date.now()+3000;let waiting=false;
   while(Date.now()<deadline){
    const [row]=await db.$queryRaw<{waiting:boolean}[]>`SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid() AND wait_event_type='Lock' AND query LIKE '%USD_LEGACY_AUTHORITY_V1%') AS waiting`;
    if(row.waiting){waiting=true;break;}await new Promise(r=>setTimeout(r,25));
   }
   expect(waiting).toBe(true);
  }finally{release.resolve();await holder;}
  const result=await removing;expect(result.ok).toBe(false);if(!result.ok)expect(result.error.status).toBe(409);
  expect(await db.user.findUnique({where:{id:other}})).not.toBeNull();
  expect(await db.regionalStaffAssignmentDraft.findUnique({where:{userId:other}})).not.toBeNull();
 });
});
