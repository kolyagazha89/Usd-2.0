import {randomUUID} from 'node:crypto';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {jest} from '@jest/globals';
import {INestApplication,ValidationPipe} from '@nestjs/common';
import {Reflector} from '@nestjs/core';
import {JwtService} from '@nestjs/jwt';
import {Test} from '@nestjs/testing';
import request from 'supertest';
import {PrismaService} from '../src/prisma/prisma.service';
import {JwtAuthGuard} from '../src/auth/jwt-auth.guard';
import {RolesGuard} from '../src/auth/roles.guard';
import {ParticipantsController} from '../src/participants/participants.controller';
import {ParticipantsService} from '../src/participants/participants.service';
import {REPRESENTATION_GATE,REPRESENTATION_RELEASE} from '../src/participants/athlete-country-representation';

jest.setTimeout(30000);
const suite=process.env.USD_ATHLETE_COUNTRY_TEST==='1'?describe:describe.skip;
suite('athlete country representation actual PG18 HTTP / auth / publication boundary',()=>{
 let db:PrismaService,app:INestApplication;
 const cwd=process.cwd(),release='c'.repeat(40),owner='country-owner',minor='country-minor',outsider='country-outsider',replacement='country-replacement',athlete='country-athlete',kid='country-kid';
 const usdToken='a'.repeat(48),path='/participants/me/represented-country',publicPath='/participants/'+athlete,qrPath='/participants/usd-id/'+usdToken;
 const legal=(version:string)=>({legalApproved:true,legalVersion:version,documents:{photoProfileConsent:{targetId:'legal-document-photoProfileConsent-'+version,url:'https://example.invalid/fixture'}}});
 const document=(version:string)=>'publication-v'+version+'@legal-document-photoProfileConsent-'+version;
 const gateEnv=process.env[REPRESENTATION_GATE],releaseEnv=process.env[REPRESENTATION_RELEASE];
 const tokens:Record<string,string>={},families:Record<string,string>={};
 let metaDir:string|undefined;
 const req=()=>request(app.getHttpServer());const auth=(r:request.Test,id=owner)=>r.set('Authorization','Bearer '+tokens[id]);
 const save=(data:unknown,id=owner)=>auth(req().patch(path),id).send(data);
 const body=(countryCode:string|null,publish:boolean,expectedRevision:string|null,version='1')=>({countryCode,publish,expectedRevision,publicationVersion:publish?document(version):null});
 beforeAll(async()=>{
  const url=new URL(process.env.DATABASE_URL??'postgresql://invalid');
  if(!['postgresql:','postgres:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)||url.pathname!=='/usd_athlete_country'||url.search||url.hash||process.env.USD_VENUE_LAN_MODE==='true')throw Error('Use an empty disposable central loopback database');
  db=new PrismaService();
  const [server]=await db.$queryRaw<{database:string;version:number}[]>`SELECT current_database() AS database,current_setting('server_version_num')::int AS version`;
  if(server.database!=='usd_athlete_country'||server.version<180000||server.version>=190000||await db.user.count()||await db.participant.count()||await db.athleteCountryRepresentation.count())throw Error('Verified dedicated empty PostgreSQL 18 database required');
  metaDir=mkdtempSync(join(tmpdir(),'usd-athlete-country-release-'));writeFileSync(join(metaDir,'usd-release.json'),JSON.stringify({revision:release}));process.chdir(metaDir);
  delete process.env[REPRESENTATION_GATE];delete process.env[REPRESENTATION_RELEASE];
  await db.siteSettings.upsert({where:{id:'default'},create:{id:'default',branding:{},homepage:{},stream:{},liveResults:{},navigation:{},contacts:{},social:{},seo:{},legal:legal('1'),footer:{},registration:{}},update:{legal:legal('1')}});
  for(const [id,birthDate,usdIdToken] of [[athlete,new Date('1991-04-04'),usdToken],[kid,new Date('2019-04-04'),null]] as const)await db.participant.create({data:{id,firstName:'Synthetic',lastName:'Athlete',city:'Москва',birthDate,usdIdToken,isPublic:true,publicationConsent:{identity:true,city:true},publicationConsentAt:new Date(),publicationConsentVersion:document('1')}});
  const jwt=new JwtService({secret:'disposable-athlete-country-fixture-secret'});
  for(const [id,participantId] of [[owner,athlete],[minor,kid],[outsider,null],[replacement,null]] as const){
   await db.user.create({data:{id,email:id+'@example.invalid',passwordHash:'not-a-login-secret',role:'PARTICIPANT',participantId,isActive:true,emailVerifiedAt:new Date()}});
   const familyId=randomUUID();families[id]=familyId;
   await db.refreshSession.create({data:{userId:id,familyId,tokenHash:randomUUID(),expiresAt:new Date(Date.now()+3600000)}});
   tokens[id]=await jwt.signAsync({sub:id,fid:familyId},{issuer:process.env.JWT_ISSUER??'usd-2.0-api',audience:process.env.JWT_AUDIENCE??'usd-2.0-client',expiresIn:'15m'});
  }
  const mod=await Test.createTestingModule({controllers:[ParticipantsController],providers:[{provide:ParticipantsService,useValue:new ParticipantsService(db)}]}).compile();
  app=mod.createNestApplication();const reflector=mod.get(Reflector);
  app.useGlobalGuards(new JwtAuthGuard(jwt,reflector,db),new RolesGuard(reflector,db));app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));await app.init();await app.listen(0,'127.0.0.1');
 });
 afterAll(async()=>{
  if(app)await app.close();if(db)await db.$disconnect();process.chdir(cwd);if(metaDir)rmSync(metaDir,{recursive:true,force:true});
  if(gateEnv===undefined)delete process.env[REPRESENTATION_GATE];else process.env[REPRESENTATION_GATE]=gateEnv;
  if(releaseEnv===undefined)delete process.env[REPRESENTATION_RELEASE];else process.env[REPRESENTATION_RELEASE]=releaseEnv;
 });
 let revision:string;
 it('default OFF preserves established responses and writes nothing',async()=>{
  await auth(req().get(path)).expect(200,{enabled:false});await save(body('KZ',true,null)).expect(503);
  expect((await req().get(publicPath).expect(200)).body).not.toHaveProperty('representedCountry');
  expect((await auth(req().get('/participants/me')).expect(200)).body.participant).not.toHaveProperty('representedCountry');
  expect(await db.athleteCountryRepresentation.count()).toBe(0);
  process.env[REPRESENTATION_GATE]='owner-declared-v1';process.env[REPRESENTATION_RELEASE]='f'.repeat(40);
  await auth(req().get(path)).expect(200,{enabled:false});process.env[REPRESENTATION_RELEASE]=release;
 });
 it('country is volunteered separately from city/host; private save never publishes',async()=>{
  const initial=(await auth(req().get(path)).expect(200)).body;
  expect(initial).toMatchObject({enabled:true,participantId:athlete,representation:null,revision:null,canPublish:true,publish:false});
  expect(initial.countries.map((country:{code:string})=>country.code).sort()).toEqual(['KZ','RU']);
  expect((await req().get(publicPath).expect(200)).body.representedCountry).toBeNull();
  const changed=(await save(body('KZ',false,null)).expect(200)).body;revision=changed.revision;
  expect(changed).toMatchObject({representation:{code:'KZ',name:'Казахстан'},publish:false,publicVisible:false});
  const mine=(await auth(req().get('/participants/me')).expect(200)).body.participant;
  expect(mine.representedCountry).toEqual({code:'KZ',name:'Казахстан'});expect(mine).not.toHaveProperty('athleteCountryRepresentation');
  expect((await req().get(qrPath).expect(200)).body.representedCountry).toBeNull();
 });
 it('independent explicit publication projects only label through actual passport and USD ID',async()=>{
  const result=(await save(body('KZ',true,revision)).expect(200)).body;revision=result.revision;expect(result.publicVisible).toBe(true);
  for(const route of [publicPath,qrPath]){
   const person=(await req().get(route).expect(200)).body;
   expect(person.representedCountry).toEqual({code:'KZ',name:'Казахстан'});
   for(const key of ['athleteCountryRepresentation','birthDate','user','publicationConsentVersion'])expect(person).not.toHaveProperty(key);
  }
  expect((await db.athleteCountryRepresentation.findUniqueOrThrow({where:{participantId:athlete}})).publicConsentVersion).toBe(document('1'));
 });
 it('denies stale revision, cross-profile payload, missing account, invalid country, and underage public permission',async()=>{
  await save(body('RU',false,null)).expect(409);
  await save({...body('RU',false,revision),participantId:kid}).expect(400);
  await auth(req().get(path),outsider).expect(403);
  await save(body('BY',false,revision)).expect(400);await save(body('INT',false,revision)).expect(400);
  await save(body('RU',true,null),minor).expect(400);
  expect((await save(body('RU',false,null),minor).expect(200)).body.publicVisible).toBe(false);
  expect((await db.athleteCountryRepresentation.findUniqueOrThrow({where:{participantId:athlete}})).countryCode).toBe('KZ');
 });
 it('profile hide, legal-document change and separate withdrawal fail closed',async()=>{
  await db.participant.update({where:{id:athlete},data:{isPublic:false}});
  await req().get(publicPath).expect(404);await req().get(qrPath).expect(404);
  await db.participant.update({where:{id:athlete},data:{isPublic:true}});
  expect((await req().get(publicPath).expect(200)).body.representedCountry.code).toBe('KZ');
  await db.siteSettings.update({where:{id:'default'},data:{legal:legal('2')}});
  await db.participant.update({where:{id:athlete},data:{publicationConsentVersion:document('2')}});
  expect((await req().get(publicPath).expect(200)).body.representedCountry).toBeNull();
  await save(body('KZ',true,revision,'1')).expect(400);
  revision=(await save(body('KZ',true,revision,'2')).expect(200)).body.revision;
  revision=(await save(body('KZ',false,revision)).expect(200)).body.revision;
  expect((await req().get(qrPath).expect(200)).body.representedCountry).toBeNull();
 });
 it('old declaration is never inherited by a replacement linked account; clear/erase is supported',async()=>{
  revision=(await save(body('KZ',true,revision,'2')).expect(200)).body.revision;
  await db.user.update({where:{id:owner},data:{participantId:null}});
  await db.user.update({where:{id:replacement},data:{participantId:athlete}});
  expect((await req().get(publicPath).expect(200)).body.representedCountry).toBeNull();
  expect((await auth(req().get(path),replacement).expect(200)).body.representation).toBeNull();
  await auth(req().get(path),owner).expect(403);
  const own=(await save(body('RU',false,null),replacement).expect(200)).body;
  await save(body(null,false,own.revision),replacement).expect(200);
  expect(await db.athleteCountryRepresentation.findUnique({where:{participantId:athlete}})).toBeNull();
  await db.user.delete({where:{id:minor}});
  expect(await db.athleteCountryRepresentation.count()).toBe(0);
 });
});
