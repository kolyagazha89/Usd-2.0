import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ExpressAdapter } from '@nestjs/platform-express';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { AuditService } from '../src/common/audit/audit.service';
import { SeasonsController } from '../src/seasons/seasons.controller';
import { SeasonsService } from '../src/seasons/seasons.service';
import { StagesController } from '../src/stages/stages.controller';
import { StagesService } from '../src/stages/stages.service';
import { VenueStageService } from '../src/stages/venue-stage.service';
import { VenueAutoSyncService } from '../src/stages/venue-auto-sync.service';
import { VenueReturnReviewService } from '../src/stages/venue-return-review.service';
import { VenueCertificateService } from '../src/stages/venue-certificate.service';

const suite=process.env.USD_SPORT_SCOPE_TEST==='1'?describe:describe.skip;
suite('sport scope isolation using real PostgreSQL 18 and HTTP query parsing',()=>{
 const ids=['11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222','33333333-3333-4333-8333-333333333333','44444444-4444-4444-8444-444444444444'];
 const stageIds=ids.map((_,i)=>'scope-fixture-'+i);
 const audit={log:async()=>undefined};
 let db:PrismaService,app:INestApplication;
 let allowed=false;

 beforeAll(async()=>{
  const url=new URL(process.env.DATABASE_URL??'');
  if(!['postgresql:','postgres:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)||
     url.pathname!=='/usd_country_scope_test'||url.search||url.hash)throw Error('Use an empty disposable loopback database');
  db=new PrismaService();
  const [version]=await db.$queryRaw<Array<{version:string}>>`SELECT current_setting('server_version_num') AS version`;
  if(!version.version.startsWith('18')||await db.season.count()||await db.stage.count()||await db.participant.count())throw Error('Empty PostgreSQL 18 database required');
  allowed=true;
  const scopes=[null,'RU','KZ','INT'];
  await db.season.createMany({data:ids.map((id,i)=>({id,year:2091+i,name:'Synthetic scope '+i,seriesCode:scopes[i],status:'ACTIVE'}))});
  await db.stage.createMany({data:stageIds.map((id,i)=>({id,seasonId:ids[i],stageNumber:1,name:'Synthetic stage '+i,date:new Date('2095-06-01'),status:'PUBLISHED',hostCountryCode:i===3?'KZ':'RU'}))});
  // Even erroneous future DB flags must not activate this phase.
  await db.competitionSeries.updateMany({where:{code:{in:['KZ','INT']}},data:{isEnabled:true}});
  const fixture=await Test.createTestingModule({
   controllers:[SeasonsController,StagesController],
   providers:[
    SeasonsService,StagesService,{provide:PrismaService,useValue:db},{provide:AuditService,useValue:audit},
    ...[VenueStageService,VenueAutoSyncService,VenueReturnReviewService,VenueCertificateService].map(provide=>({provide,useValue:{}})),
   ],
  }).compile();
  app=fixture.createNestApplication(new ExpressAdapter());
  // Fixture admin actor; this test targets routing, parsing and actual scoped DB queries.
  app.use((req:any,_res:any,next:any)=>{req.user={sub:'scope-fixture',role:'ADMIN'};next()});
  app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));
  await app.init();
 });
 afterAll(async()=>{
  try{
   if(allowed){
    await db.stage.deleteMany({where:{seasonId:{in:ids}}});
    await db.season.deleteMany({where:{OR:[{id:{in:ids}},{year:2096,name:'Synthetic new RU'}]}});
    await db.competitionSeries.updateMany({where:{code:{in:['KZ','INT']}},data:{isEnabled:false}});
   }
  }finally{if(app)await app.close();else if(db)await db.$disconnect();}
 });

 it('national list, details and calendar never include disabled series, even with enabled DB flags',async()=>{
  for(const scope of ['', '?scope=RU']){
   const seasons=await request(app.getHttpServer()).get('/seasons'+scope).expect('Cache-Control','no-store').expect(200);
   expect(seasons.body.map((s:any)=>s.id)).toEqual([ids[1],ids[0]]);
   const stages=await request(app.getHttpServer()).get('/stages/public'+scope).expect('Cache-Control','no-store').expect(200);
   expect(stages.body.map((s:any)=>s.id).sort()).toEqual(stageIds.slice(0,2).sort());
  }
  for(const i of [2,3]){
   await request(app.getHttpServer()).get('/seasons/'+ids[i]).expect(404);
   await request(app.getHttpServer()).get('/stages/public/'+stageIds[i]).expect(404);
   await request(app.getHttpServer()).get('/stages/'+stageIds[i]).expect(404);
  }
  const exact=await request(app.getHttpServer()).get('/stages/public?view=calendar&seasonId='+ids[1]).expect(200);
  expect(exact.body.data.map((s:any)=>s.id)).toEqual([stageIds[1]]);
  const foreign=await request(app.getHttpServer()).get('/stages/public?view=calendar&seasonId='+ids[2]).expect(200);
  expect(foreign.body.data).toEqual([]);
  await request(app.getHttpServer()).get('/stages/public?view=calendar&season=ALL&cursor='+stageIds[2]).expect(400);
  await request(app.getHttpServer()).get('/stages/public?view=calendar&season=2091&seasonId='+ids[1]).expect(400);
  await db.stage.createMany({data:Array.from({length:13},(_,i)=>({
   id:'scope-page-'+i,seasonId:ids[1],stageNumber:i+2,name:'Synthetic page '+i,
   date:new Date('2095-07-01'),status:'PUBLISHED',
  }))});
  try {
   const first=await request(app.getHttpServer()).get('/stages/public?view=calendar&seasonId='+ids[1]).expect(200);
   expect(first.body.data).toHaveLength(12);expect(first.body.nextCursor).toBeTruthy();
   const second=await request(app.getHttpServer()).get('/stages/public?view=calendar&seasonId='+ids[1]+'&cursor='+first.body.nextCursor).expect(200);
   expect(second.body.data).toHaveLength(2);expect(second.body.nextCursor).toBeNull();
   expect(new Set([...first.body.data,...second.body.data].map((s:any)=>s.id)).size).toBe(14);
  } finally {await db.stage.deleteMany({where:{seasonId:ids[1],id:{startsWith:'scope-page-'}}});}
 });
 it('rejects repeated, aliased, malformed and disabled explicit scopes before data access',async()=>{
  for(const q of ['scope=KZ','scope=INT']){
   const res=await request(app.getHttpServer()).get('/stages/public?'+q).expect(404);
   expect(res.body.code).toBe('SPORT_SCOPE_UNAVAILABLE');
  }
  for(const q of ['scope=RU&scope=RU','scope%5B%5D=KZ','scope%5Bx%5D=KZ','scope=','scope=ru','scope=USA']){
   const res=await request(app.getHttpServer()).get('/seasons?'+q).expect(400);
   expect(res.body.code).toBe('SPORT_SCOPE_INVALID');
  }
  await request(app.getHttpServer()).get('/stages/public?seasonId='+ids[2]).expect(400);
  for(const q of ['season%5B%5D=2095','season.foo=2095','cursor%5B%5D=scope-fixture-2','view=calendar']){
   await request(app.getHttpServer()).get('/stages/public?view=calendar&'+q).expect(400);
  }
 });
 it('explicit RU creates canonical provenance and mutations never cross scope',async()=>{
  await request(app.getHttpServer()).post('/seasons').send({year:2096,name:'Synthetic new RU',scope:'RU'}).expect(201);
  expect(await db.season.findUnique({where:{year:2096}})).toMatchObject({seriesCode:'RU'});
  for(const i of [0,1]){
   const created=await request(app.getHttpServer()).post('/stages').send({
    name:'Synthetic new stage',date:'2095-06-02',seasonId:ids[i],stageNumber:30,scope:'RU',
   }).expect(201);
   expect(created.body.seasonId).toBe(ids[i]);
   await request(app.getHttpServer()).patch('/stages/'+created.body.id+'?scope=RU').send({name:'Synthetic renamed stage'}).expect(200);
   expect(await db.stage.findUnique({where:{id:created.body.id}})).toMatchObject({name:'Synthetic renamed stage',seasonId:ids[i]});
   await request(app.getHttpServer()).patch('/seasons/'+ids[i]).send({name:'Synthetic renamed season '+i,scope:'RU'}).expect(200);
   expect(await db.season.findUnique({where:{id:ids[i]}})).toMatchObject({name:'Synthetic renamed season '+i,seriesCode:i===0?null:'RU'});
  }
  await request(app.getHttpServer()).post('/seasons?scope=RU').send({year:2097,name:'Invalid',scope:'RU'}).expect(400);
  await request(app.getHttpServer()).post('/seasons').send({year:2097,name:'Invalid',scope:null}).expect(400);
  await request(app.getHttpServer()).post('/stages').send({name:'Invalid',date:'2095-06-01',seasonId:ids[2]}).expect(404);
  await request(app.getHttpServer()).patch('/seasons/'+ids[2]).send({name:'Invalid'}).expect(404);
  await request(app.getHttpServer()).patch('/stages/'+stageIds[3]).send({name:'Invalid'}).expect(404);
  await request(app.getHttpServer()).delete('/stages/'+stageIds[2]).expect(404);
  expect(await db.season.findUnique({where:{id:ids[2]}})).toMatchObject({name:'Synthetic scope 2'});
  expect(await db.stage.findUnique({where:{id:stageIds[3]}})).toMatchObject({name:'Synthetic stage 3'});
  expect(await db.stage.findUnique({where:{id:stageIds[2]}})).toMatchObject({status:'PUBLISHED'});
  expect(await db.season.findUnique({where:{year:2097}})).toBeNull();
 });
});
