import {jest} from '@jest/globals';
import {INestApplication,ValidationPipe} from '@nestjs/common';
import {Reflector} from '@nestjs/core';
import {JwtService} from '@nestjs/jwt';
import {Test} from '@nestjs/testing';
import request from 'supertest';
import {PrismaService} from '../src/prisma/prisma.service';
import {JwtAuthGuard} from '../src/auth/jwt-auth.guard';
import {RolesGuard} from '../src/auth/roles.guard';
import {PublicCalendarV1Controller} from '../src/competition-contexts/public-calendar-v1.controller';
import {ScopedPublicReadPreviewController} from '../src/competition-contexts/scoped-public-read-preview.controller';
import {CompetitionContextsController} from '../src/competition-contexts/competition-contexts.controller';
import {CompetitionContextsService} from '../src/competition-contexts/competition-contexts.service';

jest.setTimeout(30000);
const suite=process.env.USD_PUBLIC_SCOPE_PREVIEW_NATIVE==='1'?describe:describe.skip;
const gate='USD_PUBLIC_SCOPE_PREVIEW_RELEASE',exactGate='ISOLATED_PUBLIC_PROJECTION_PREVIEW_V1';
const savedGate=process.env[gate],savedLan=process.env.USD_VENUE_LAN_MODE;
const publicGate='USD_PUBLIC_CALENDAR_RELEASE',publicSeries='USD_PUBLIC_CALENDAR_SERIES_CODES',savedPublicGate=process.env[publicGate],savedPublicSeries=process.env[publicSeries];
const restore=(key:string,value:string|undefined)=>{if(value===undefined)delete process.env[key];else process.env[key]=value;};
suite('native PostgreSQL18 central-only public projection preview',()=>{
 let db:PrismaService,app:INestApplication;
 const root='/competition-contexts/admin/public-read-preview';
 const admin='preview-admin',staff='preview-staff',token:Record<string,string>={};
 const req=()=>request(app.getHttpServer());
 const get=(url:string,actor=admin)=>req().get(root+url).set('Authorization',token[actor]);
 const date=new Date('2092-01-30T12:00:00Z');
 const addStage=(id:string,seasonId:string,stageNumber:number,extra:Record<string,unknown>={})=>db.stage.create({data:{id,seasonId,stageNumber,name:id,date,status:'PUBLISHED',hostCountryCode:'BY',...extra}});
 beforeAll(async()=>{
  const url=new URL(process.env.DATABASE_URL??'postgresql://invalid');
  if(!['postgresql:','postgres:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)||url.pathname!=='/usd_public_scope_preview'||url.search||url.hash||process.env.USD_VENUE_LAN_MODE==='true')throw Error('Use an empty disposable central loopback database');
  delete process.env[gate];delete process.env[publicGate];delete process.env[publicSeries];
  db=new PrismaService();
  const [server]=await db.$queryRaw<{database:string;version:number}[]>`SELECT current_database() AS database,current_setting('server_version_num')::int AS version`;
  if(server.database!=='usd_public_scope_preview'||server.version<180000||server.version>=190000||await db.user.count()||await db.stage.count()||await db.season.count()||await db.country.count({where:{code:'BY'}}))throw Error('Verify dedicated empty PostgreSQL18 database');
  await db.country.create({data:{code:'BY',name:'Беларусь',currencyCode:'BYN',isEnabled:true}});
  await db.competitionSeries.create({data:{code:'USD_BY',countryCode:'BY',name:'USD Беларусь',kind:'NATIONAL',isEnabled:true}});
  // KZ remains disabled independently. INT is enabled only in this synthetic DB.
  await db.competitionSeries.update({where:{code:'INT'},data:{isEnabled:true}});
  for(let i=0;i<32;i++){
   const year=2100+i,sid='by-'+year;
   await db.season.create({data:{id:sid,year,seriesCode:'USD_BY',name:sid,status:'ACTIVE',isActive:true}});
   await addStage('visible-'+year,sid,1);
  }
  await db.season.create({data:{id:'by-main',year:2092,seriesCode:'USD_BY',name:'BY main',status:'ACTIVE',isActive:true,qualificationRules:{private:'fixture-secret'}}});
  for(let i=1;i<=13;i++)await addStage('calendar-'+String(i).padStart(2,'0'),'by-main',i,{status:i===13?'COMPLETED':'PUBLISHED',eventTimeZone:'Europe/Minsk',criticalNoticeBaseline:{secret:'fixture-secret'},rulesSnapshot:{secret:'fixture-secret'}});
  // Seed the actual physical instant independently: PrismaPg Date writes can
  // shift timestamptz in a non-UTC session (the separate UTC candidate is HOLD).
  await db.$executeRaw`UPDATE "Stage" SET "startsAt"='2092-01-30T09:00:00Z'::timestamptz WHERE "seasonId"='by-main'`;
  const [physical]=await db.$queryRaw<{instant:string}[]>`SELECT to_char("startsAt" AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS instant FROM "Stage" WHERE id='calendar-01'`;
  if(physical?.instant!=='2092-01-30T09:00:00.000Z')throw Error('Synthetic native instant mismatch');
  for(const [id,n,extra] of [
   ['draft',14,{status:'DRAFT'}],['cancelled',15,{status:'CANCELLED'}],['deleted',16,{isDeleted:true}],['unknown-host',17,{hostCountryCode:null}],['disabled-host',18,{hostCountryCode:'KZ'}],
  ] as const)await addStage(id,'by-main',n,extra);
  for(const row of [{id:'by-draft-season',year:2093,status:'DRAFT',isActive:false},{id:'by-inconsistent-season',year:2094,status:'ACTIVE',isActive:false}] as const){await db.season.create({data:{...row,name:row.id,seriesCode:'USD_BY'}});await addStage(row.id+'-stage',row.id,1);}
  await db.season.create({data:{id:'ru-legacy',year:2095,seriesCode:null,name:'RU',status:'ACTIVE',isActive:true}});
  await addStage('ru-legacy-stage','ru-legacy',1,{hostCountryCode:null,startTimeMsk:'10:00'});
  await db.season.create({data:{id:'int-season',year:2096,seriesCode:'INT',name:'International',status:'ACTIVE',isActive:true}});
  await addStage('int-stage','int-season',1,{hostCountryCode:'BY'});
  await db.season.create({data:{id:'kz-season',year:2097,seriesCode:'KZ',name:'KZ',status:'ACTIVE',isActive:true}});
  await addStage('kz-stage','kz-season',1,{hostCountryCode:'KZ'});
  const mod=await Test.createTestingModule({controllers:[ScopedPublicReadPreviewController,CompetitionContextsController,PublicCalendarV1Controller],providers:[CompetitionContextsService,{provide:PrismaService,useValue:db}]}).compile();
  app=mod.createNestApplication();
  const jwt=new JwtService({secret:'disposable-public-preview-fixture'}),reflector=mod.get(Reflector);
  app.useGlobalGuards(new JwtAuthGuard(jwt,reflector,db),new RolesGuard(reflector,db));
  app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));
  await app.init();
  const delegated=await db.role.create({data:{key:'fixture-preview-delegated',name:'Delegated fixture',permissions:{scopedpublicreadpreview:['*'],competitioncontexts:['*']}}});
  for(const id of [admin,staff]){
   await db.user.create({data:{id,email:id+'@example.invalid',passwordHash:'fixture',role:id===admin?'ADMIN':'PARTICIPANT',emailVerifiedAt:new Date(),customRoleId:id===staff?delegated.id:null}});
   const fid='family-'+id;
   await db.refreshSession.create({data:{userId:id,familyId:fid,tokenHash:'fixture-'+id,expiresAt:new Date(Date.now()+900000)}});
   token[id]='Bearer '+jwt.sign({sub:id,fid},{issuer:process.env.JWT_ISSUER??'usd-2.0-api',audience:process.env.JWT_AUDIENCE??'usd-2.0-client',expiresIn:'15m'});
  }
 });
 afterAll(async()=>{restore(gate,savedGate);restore('USD_VENUE_LAN_MODE',savedLan);restore(publicGate,savedPublicGate);restore(publicSeries,savedPublicSeries);if(app)await app.close();else if(db)await db.$disconnect();});
 it('default OFF isolates public switch; enabled preview is still central ADMIN-only',async()=>{
  await req().get(root+'/seasons?seriesCode=USD_BY').expect(401);
  await get('/seasons?seriesCode=USD_BY').expect(404);
  process.env[gate]='true';await get('/seasons?seriesCode=USD_BY').expect(404);
  // Public catalog remains exactly RU even if a foreign series DB flag is on.
  let response=await req().get('/competition-contexts/public').expect(200);
  expect(response.body.contexts?.map((row:any)=>row.seriesCode)??response.body.series?.map((row:any)=>row.code)??Object.keys(response.body)).not.toContain('USD_BY');
  expect(JSON.stringify(response.body)).not.toContain('USD_BY');
  expect(JSON.stringify(response.body)).not.toContain('INT');
  process.env[gate]=exactGate;
  await get('/seasons?seriesCode=USD_BY',staff).expect(403);
  response=await get('/seasons?seriesCode=USD_BY').expect(200);
  expect(response.headers['cache-control']).toBe('private, no-store');expect(response.body.publicActivationAuthorized).toBe(false);expect(response.body.registrationAuthorized).toBe(false);
  process.env.USD_VENUE_LAN_MODE='true';try{await get('/seasons?seriesCode=USD_BY').expect(403);}finally{delete process.env.USD_VENUE_LAN_MODE;}
  await db.user.update({where:{id:admin},data:{isActive:false}});try{await get('/seasons?seriesCode=USD_BY').expect(401);}finally{await db.user.update({where:{id:admin},data:{isActive:true}});}
 });
 it('paginates exact national series (independent code), excludes draft and inconsistent lifecycle',async()=>{
  process.env[gate]=exactGate;
  const first=(await get('/seasons?seriesCode=USD_BY').expect(200)).body;
  expect(first.items).toHaveLength(30);expect(first.items[0].year).toBe(2131);expect(first.items.at(-1).year).toBe(2102);expect(first.nextCursor).toBeTruthy();
  const second=(await get('/seasons?seriesCode=USD_BY&cursor='+first.nextCursor).expect(200)).body;
  expect(second.items.map((row:any)=>row.id)).toEqual(['by-2101','by-2100','by-main']);expect(second.nextCursor).toBeNull();
  expect([...first.items,...second.items].every((row:any)=>row.seriesCode==='USD_BY')).toBe(true);
  await get('/seasons?seriesCode=INT&cursor='+first.nextCursor).expect(400);
  await db.season.update({where:{id:'by-2102'},data:{status:'DRAFT',isActive:false}});try{await get('/seasons?seriesCode=USD_BY&cursor='+first.nextCursor).expect(400);}finally{await db.season.update({where:{id:'by-2102'},data:{status:'ACTIVE',isActive:true}});}
  await get('/seasons').expect(400);await get('/seasons?seriesCode=USD_BY&seriesCode=RU').expect(400);await get('/seasons?seriesCode=BY').expect(404);
  await get('/seasons?seriesCode=KZ').expect(404);
  await db.country.update({where:{code:'BY'},data:{isEnabled:false}});try{await get('/seasons?seriesCode=USD_BY').expect(404);}finally{await db.country.update({where:{code:'BY'},data:{isEnabled:true}});}
 });
 it('calendar is exact visible season and host/series, stable cursor, no private fields, canonical UTC even with Paris session',async()=>{
  process.env[gate]=exactGate;
  const first=(await get('/calendar?seriesCode=USD_BY&seasonId=by-main').expect(200)).body;
  expect(first.items.map((row:any)=>row.id)).toEqual(Array.from({length:12},(_,i)=>'calendar-'+String(i+1).padStart(2,'0')));
  expect(first.items[0].schedule).toMatchObject({status:'ZONED',startsAt:'2092-01-30T09:00:00.000Z',utcOffsetSeconds:10800});
  expect(JSON.stringify(first)).not.toContain('fixture-secret');
  expect(first.items.every((row:any)=>row.seriesCode==='USD_BY'&&row.status==='PUBLISHED'&&row.hostCountryCode==='BY')).toBe(true);
  expect(first.nextCursor).toBeTruthy();
  const next=(await get('/calendar?seriesCode=USD_BY&seasonId=by-main&cursor='+first.nextCursor).expect(200)).body;
  expect(next.items.map((row:any)=>row.id)).toEqual(['calendar-13']);expect(next.items[0].status).toBe('COMPLETED');expect(next.nextCursor).toBeNull();
  await get('/calendar?seriesCode=USD_BY&seasonId=by-2101&cursor='+first.nextCursor).expect(400);
  await get('/calendar?seriesCode=INT&seasonId=by-main').expect(404);
  await get('/calendar?seriesCode=USD_BY&seasonId=by-draft-season').expect(404);
  await db.stage.update({where:{id:'calendar-12'},data:{isDeleted:true}});try{await get('/calendar?seriesCode=USD_BY&seasonId=by-main&cursor='+first.nextCursor).expect(400);}finally{await db.stage.update({where:{id:'calendar-12'},data:{isDeleted:false}});}
  const intl=(await get('/calendar?seriesCode=INT&seasonId=int-season').expect(200)).body;
  expect(intl.items).toHaveLength(1);expect(intl.items[0]).toMatchObject({id:'int-stage',seriesCode:'INT',hostCountryCode:'BY',schedule:{status:'UNAVAILABLE',reason:'ZONE_REQUIRED'}});
  const ru=(await get('/calendar?seriesCode=RU&seasonId=ru-legacy').expect(200)).body;
  expect(ru.items[0]).toMatchObject({id:'ru-legacy-stage',seriesCode:'RU',hostCountryCode:null,schedule:{status:'LEGACY_MSK'}});
  await get('/calendar?seriesCode=USD_BY&seasonId=ru-legacy').expect(404);
 });
 it('anonymous calendar-only path needs independent exact release, explicit allowlist and enabled registry; legacy remains unchanged',async()=>{
  const route='/competition-contexts/public/calendar-v1',ask=(suffix:string)=>req().get(route+suffix);
  process.env[gate]=exactGate;delete process.env[publicGate];process.env[publicSeries]='USD_BY';
  await ask('/catalog').expect(404);await ask('/seasons?seriesCode=USD_BY').expect(404);process.env[publicGate]='true';await ask('/seasons?seriesCode=USD_BY').expect(404);
  process.env[publicGate]='ISOLATED_PUBLIC_CALENDAR_READ_V1';delete process.env[publicSeries];await ask('/seasons?seriesCode=USD_BY').expect(404);process.env[publicSeries]='USD_BY,RU';await ask('/catalog').expect(404);await ask('/seasons?seriesCode=RU').expect(404);
  try{
   process.env[publicSeries]='USD_BY,INT,KZ';delete process.env[gate];
   const choices=(await ask('/catalog').expect(200)).body;expect(choices).toMatchObject({capability:'PUBLIC_CALENDAR_ONLY_V1',calendarAuthorized:true,registrationAuthorized:false,publicActivationAuthorized:false});expect(choices.items.map((row:any)=>row.code)).toEqual(['INT','USD_BY']);expect(choices.items[1]).toMatchObject({code:'USD_BY',countryCode:'BY',label:'USD Беларусь'});await ask('/catalog?scope=RU').expect(400);
   const first=(await ask('/seasons?seriesCode=USD_BY').expect(200)).body;
   expect(first).toMatchObject({capability:'PUBLIC_CALENDAR_ONLY_V1',calendarAuthorized:true,publicActivationAuthorized:false,registrationAuthorized:false,readOnly:true});
   expect(first.items).toHaveLength(30);expect((await ask('/seasons?seriesCode=USD_BY&cursor='+first.nextCursor).expect(200)).body.items).toHaveLength(3);
   await ask('/seasons?seriesCode=RU').expect(404);await ask('/seasons?seriesCode=KZ').expect(404);await ask('/seasons?seriesCode=USD_BY&seriesCode=INT').expect(400);
   const response=await ask('/stages?seriesCode=USD_BY&seasonId=by-main').expect(200),page=response.body;
   expect(response.headers['cache-control']).toBe('no-store');expect(page.items).toHaveLength(12);expect(page.items[0].schedule).toMatchObject({startsAt:'2092-01-30T09:00:00.000Z',utcOffsetSeconds:10800});
   expect(JSON.stringify(page)).not.toMatch(/fixture-secret|registrationOpen|participant|qualificationRules|rulesSnapshot/);
   expect((await ask('/stages?seriesCode=USD_BY&seasonId=by-main&cursor='+page.nextCursor).expect(200)).body.items[0].id).toBe('calendar-13');
   await ask('/stages?seriesCode=INT&seasonId=by-main').expect(404);await ask('/stages?seriesCode=USD_BY&seasonId=ru-legacy').expect(404);
   expect((await ask('/stages?seriesCode=INT&seasonId=int-season').expect(200)).body.items[0].seriesCode).toBe('INT');
   await db.country.update({where:{code:'BY'},data:{isEnabled:false}});try{await ask('/seasons?seriesCode=USD_BY').expect(404);expect((await ask('/catalog').expect(200)).body.items.map((row:any)=>row.code)).toEqual(['INT']);}finally{await db.country.update({where:{code:'BY'},data:{isEnabled:true}});}
   await get('/seasons?seriesCode=USD_BY').expect(404); // public release does not open ADMIN preview
   expect(JSON.stringify((await req().get('/competition-contexts/public').expect(200)).body)).not.toMatch(/USD_BY|INT/);
   await req().post(route+'/stages?seriesCode=USD_BY&seasonId=by-main').expect(status=>{if(![401,404,405].includes(status.status))throw Error('Unexpected public write route');});
   process.env.USD_VENUE_LAN_MODE='true';try{await ask('/seasons?seriesCode=USD_BY').expect(404);}finally{delete process.env.USD_VENUE_LAN_MODE;}
  }finally{delete process.env[publicGate];delete process.env[publicSeries];process.env[gate]=exactGate;}
 });
});
