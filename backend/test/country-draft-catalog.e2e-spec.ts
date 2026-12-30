import { jest } from '@jest/globals';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { CompetitionContextsController } from '../src/competition-contexts/competition-contexts.controller';
import { CompetitionContextsService } from '../src/competition-contexts/competition-contexts.service';
import { JwtAuthGuard } from '../src/auth/jwt-auth.guard';
import { RolesGuard } from '../src/auth/roles.guard';
import { PrismaService } from '../src/prisma/prisma.service';

jest.setTimeout(30000);
const suite=process.env.USD_SPORT_SCOPE_TEST==='1'?describe:describe.skip;
suite('global DRAFT country catalog on real PostgreSQL 18 and HTTP authorization',()=>{
 let db:PrismaService,app:INestApplication;
 const actor='fixture-country-admin',delegated='fixture-country-delegate',scoped='fixture-country-scoped';
 const tokens:Record<string,string>={};
 const base='/competition-contexts';
 const draft={countryCode:'BY',countryName:'Беларусь',currencyCode:'BYN',locales:['be-by','ru-BY'],seriesCode:'USD_BY',seriesName:'USD Беларусь'};
 const http=()=>request(app.getHttpServer());
 const auth=(r:request.Test,id=actor)=>r.set('Authorization',tokens[id]);
 const create=(body:unknown,id=actor)=>auth(http().post(base+'/admin/drafts'),id).send(body as object);
 const edit=(body:unknown,id=actor)=>auth(http().patch(base+'/admin/drafts/BY'),id).send(body as object);
 beforeAll(async()=>{
  const url=new URL(process.env.DATABASE_URL??'');
  if(!['postgresql:','postgres:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)||
     url.pathname!=='/usd_country_scope_test'||url.search||url.hash||process.env.USD_VENUE_LAN_MODE==='true')throw Error('Use an empty disposable central loopback database');
  db=new PrismaService();
  const [version]=await db.$queryRaw<{version:string}[]>`SELECT current_setting('server_version_num') AS version`;
  if(!version.version.startsWith('18')||await db.season.count()||await db.stage.count()||await db.participant.count()||await db.user.count()||
     await db.country.count({where:{code:{in:['BY','CA','JP']}}}))throw Error('Empty PostgreSQL 18 database required');
  const mod=await Test.createTestingModule({controllers:[CompetitionContextsController],providers:[CompetitionContextsService,{provide:PrismaService,useValue:db}]}).compile();
  app=mod.createNestApplication();
  const jwt=new JwtService({secret:'disposable-country-draft-fixture'}),reflector=mod.get(Reflector);
  app.useGlobalGuards(new JwtAuthGuard(jwt,reflector,db),new RolesGuard(reflector,db));
  app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));
  await app.init();
  const role=await db.role.create({data:{key:'fixture-country-custom',name:'Fixture global-looking custom role',permissions:{competitioncontexts:['*']}}});
  for(const id of [actor,delegated,scoped]){
   await db.user.create({data:{id,email:id+'@example.invalid',passwordHash:'fixture',role:id===actor?'ADMIN':'PARTICIPANT',sportAuthorityMode:id===scoped?'SCOPED':'LEGACY_RU',emailVerifiedAt:new Date(),customRoleId:id===actor?null:role.id}});
   const fid='family-'+id;
   await db.refreshSession.create({data:{userId:id,familyId:fid,tokenHash:'fixture-'+id,expiresAt:new Date(Date.now()+900000)}});
   tokens[id]='Bearer '+jwt.sign({sub:id,fid},{issuer:process.env.JWT_ISSUER??'usd-2.0-api',audience:process.env.JWT_AUDIENCE??'usd-2.0-client',expiresIn:'15m'});
  }
 });
 afterAll(async()=>{if(app)await app.close();else if(db)await db.$disconnect();});
 it('requires fresh central permanent ADMIN; even broad custom grants, scoped and LAN actors fail closed',async()=>{
  await http().get(base+'/admin/catalog').expect(401);
  for(const id of [delegated,scoped]){
   await auth(http().get(base+'/admin/catalog'),id).expect(403);
   await create(draft,id).expect(403);
   await edit({countryName:'Unauthorized'},id).expect(403);
  }
  await db.user.update({where:{id:actor},data:{isActive:false}});
  try{await create(draft).expect(401);}finally{await db.user.update({where:{id:actor},data:{isActive:true}});}
  await db.user.update({where:{id:actor},data:{emailVerifiedAt:null}});
  try{await create(draft).expect(401);}finally{await db.user.update({where:{id:actor},data:{emailVerifiedAt:new Date()}});}
  const old=process.env.USD_VENUE_LAN_MODE;
  process.env.USD_VENUE_LAN_MODE='true';
  try{await auth(http().get(base+'/admin/catalog')).expect(403);await create(draft).expect(403);}
  finally{if(old===undefined)delete process.env.USD_VENUE_LAN_MODE;else process.env.USD_VENUE_LAN_MODE=old;}
  expect(await db.country.findUnique({where:{code:'BY'}})).toBeNull();
  expect(await db.auditLog.count({where:{entity:'Country'}})).toBe(0);
 });
 it('creates a fourth country as disabled, keeps separate series ID, edits labels only and leaves public scope RU',async()=>{
  const publicBefore=(await http().get(base+'/public').expect('Cache-Control','no-store').expect(200)).body;
  expect(publicBefore.scopes.map((row:{code:string})=>row.code)).toEqual(['RU']);
  const created=(await create(draft).expect('Cache-Control','no-store').expect(201)).body;
  expect(created).toEqual({editVersion:expect.stringMatching(/^[a-f0-9]{64}$/),countryCode:'BY',countryName:'Беларусь',currencyCode:'BYN',locales:['be-BY','ru-BY'],countryEnabled:false,seriesCode:'USD_BY',seriesName:'USD Беларусь',seriesEnabled:false,editable:true});
  const persisted=await db.country.findUniqueOrThrow({where:{code:'BY'},include:{nationalSeries:true}});
  expect(persisted).toMatchObject({currencyCode:'BYN',isEnabled:false,nationalSeries:{code:'USD_BY',countryCode:'BY',kind:'NATIONAL',isEnabled:false}});
  const changed=(await edit({expectedEditVersion:created.editVersion,countryName:'Беларусь (черновик)',seriesName:'USD BY',locales:['be-BY']}).expect(200)).body;
  expect(changed).toMatchObject({countryName:'Беларусь (черновик)',seriesName:'USD BY',locales:['be-BY'],seriesCode:'USD_BY',currencyCode:'BYN'});
  const catalog=await auth(http().get(base+'/admin/catalog')).expect('Cache-Control','no-store').expect(200);
  expect(catalog.body.countries.find((row:{countryCode:string})=>row.countryCode==='BY')).toEqual(changed);
  const logs=await db.auditLog.findMany({where:{entity:'Country',entityId:'BY'},orderBy:{createdAt:'asc'}});
  expect(logs).toHaveLength(2);
  expect(logs.map(row=>({userId:row.userId,action:row.action}))).toEqual(expect.arrayContaining([{userId:actor,action:'COUNTRY_DRAFT_CREATED'},{userId:actor,action:'COUNTRY_DRAFT_UPDATED'}]));
  await edit({expectedEditVersion:created.editVersion,countryName:'STALE'}).expect(409);
  await edit({countryName:'MISSING'}).expect(400);
  await edit({expectedEditVersion:changed.editVersion,countryName:changed.countryName}).expect(200);
  expect(await db.auditLog.count({where:{entity:'Country',entityId:'BY'}})).toBe(2);
  // A raw accidental activation cannot bypass this phase's fixed public boundary.
  await db.country.update({where:{code:'BY'},data:{isEnabled:true}});
  await db.competitionSeries.update({where:{code:'USD_BY'},data:{isEnabled:true}});
  try{
   expect((await http().get(base+'/public').expect(200)).body).toEqual(publicBefore);
   const enabled=(await auth(http().get(base+'/admin/catalog')).expect(200)).body.countries.find((row:{countryCode:string})=>row.countryCode==='BY');
   expect(enabled).toMatchObject({countryEnabled:true,seriesEnabled:true,editable:false});
   await edit({expectedEditVersion:changed.editVersion,seriesName:'Forbidden active edit'}).expect(409);
  }finally{
   await db.country.update({where:{code:'BY'},data:{isEnabled:false}});
   await db.competitionSeries.update({where:{code:'USD_BY'},data:{isEnabled:false}});
  }
  expect(await db.auditLog.count({where:{entity:'Country',entityId:'BY'}})).toBe(2);
 });
 it('allows only one concurrent editor holding the same snapshot, audits exactly the winner',async()=>{
  const read=(await auth(http().get(base+'/admin/catalog')).expect(200)).body.countries.find((row:{countryCode:string})=>row.countryCode==='BY');
  const before=await db.auditLog.count({where:{entity:'Country',entityId:'BY'}});
  const attempts=await Promise.all([edit({expectedEditVersion:read.editVersion,countryName:'First editor'}),edit({expectedEditVersion:read.editVersion,seriesName:'Second editor'})]);
  expect(attempts.map(r=>r.status).sort()).toEqual([200,409]);
  const winner=attempts.find(r=>r.status===200)!.body;
  expect(winner.editVersion).not.toEqual(read.editVersion);
  expect((await auth(http().get(base+'/admin/catalog')).expect(200)).body.countries.find((row:{countryCode:string})=>row.countryCode==='BY')).toEqual(winner);
  expect(await db.auditLog.count({where:{entity:'Country',entityId:'BY'}})).toBe(before+1);
 });
 it('validates strict payload and query, rolls back a partially attempted pair on unique conflict, no activation/delete endpoints',async()=>{
  for(const invalid of [{countryCode:'EU'},{currencyCode:'XYZ'},{locales:['be-BY','BE-by']},{isEnabled:true},{country_code:'BY'}])await create({...draft,...invalid}).expect(400);
  const before=await db.auditLog.count({where:{entity:'Country'}});
  await create(draft).expect(409);
  await create({...draft,countryCode:'CA',countryName:'Canada',currencyCode:'CAD'}).expect(409);
  expect(await db.country.findUnique({where:{code:'CA'}})).toBeNull();
  await auth(http().get(base+'/admin/catalog?scope=BY')).expect(400);
  await auth(http().post(base+'/admin/drafts?isEnabled=true')).send(draft).expect(400);
  for(const invalid of [{isEnabled:true},{currencyCode:'RUB'},{seriesCode:'BY'},{}])await edit(invalid).expect(400);
  await auth(http().delete(base+'/admin/drafts/BY')).expect(404);
  await auth(http().post(base+'/admin/drafts/BY/enable')).expect(404);
  expect(await db.auditLog.count({where:{entity:'Country'}})).toBe(before);
 });
 it('rolls back both inserts when the audit insert is rejected by the database',async()=>{
  const before=await db.auditLog.count({where:{entity:'Country'}});
  // Static DDL in an explicitly disposable PG18 test database only.
  await db.$executeRawUnsafe(`CREATE FUNCTION fixture_country_audit_reject() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
   IF NEW.action='COUNTRY_DRAFT_CREATED' AND NEW."entityId"='JP' THEN RAISE EXCEPTION 'fixture audit rejection'; END IF; RETURN NEW;
  END $$`);
  let trigger=false;
  try{
   await db.$executeRawUnsafe('CREATE TRIGGER fixture_country_audit_reject BEFORE INSERT ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION fixture_country_audit_reject()');
   trigger=true;
   // Call the actual service rather than turning a deliberate SQL failure into
   // a noisy HTTP exception log. Database rows prove rollback below.
   const service=new CompetitionContextsService(db);
   await expect(service.createDraft({sub:actor,role:'ADMIN',sportAuthorityMode:'LEGACY_RU'},{...draft,countryCode:'JP',countryName:'Japan',currencyCode:'JPY',seriesCode:'USD_JP',seriesName:'USD Japan',locales:['ja-JP']})).rejects.toThrow();
   expect(await db.country.findUnique({where:{code:'JP'}})).toBeNull();
   expect(await db.competitionSeries.findUnique({where:{code:'USD_JP'}})).toBeNull();
   expect(await db.auditLog.count({where:{entity:'Country'}})).toBe(before);
  }finally{
   if(trigger)await db.$executeRawUnsafe('DROP TRIGGER fixture_country_audit_reject ON "AuditLog"');
   await db.$executeRawUnsafe('DROP FUNCTION fixture_country_audit_reject()');
  }
 });
});
