import {jest} from '@jest/globals';
import {INestApplication,ValidationPipe} from '@nestjs/common';
import {Reflector} from '@nestjs/core';
import {JwtService} from '@nestjs/jwt';
import {Test} from '@nestjs/testing';
import request from 'supertest';
import {JwtAuthGuard} from '../auth/jwt-auth.guard';
import {RolesGuard} from '../auth/roles.guard';
import {PrismaService} from '../prisma/prisma.service';
import {CompetitionContextsController} from './competition-contexts.controller';
import {CompetitionContextsService} from './competition-contexts.service';

const id='synthetic-international-season';
const actor={id:'synthetic-admin',role:'ADMIN',sportAuthorityMode:'LEGACY_RU',email:'synthetic@example.invalid',emailVerifiedAt:new Date(),isActive:true};
const season={id,seriesCode:'INT',year:2028,status:'DRAFT',isActive:false};
const series={code:'INT',kind:'INTERNATIONAL',countryCode:null,isEnabled:false};
const host={code:'RU',name:'Россия',isEnabled:true,nationalSeries:{code:'RU',kind:'NATIONAL',countryCode:'RU',isEnabled:true}};
const base='/competition-contexts/admin/seasons/'+id+'/international-host-preflight';
const query='?seriesCode=INT&year=2028&hostCountryCode=RU&stageKind=FINAL';
const mock=(result:unknown)=>jest.fn<(...args:any[])=>Promise<any>>().mockResolvedValue(result);

describe('international host planning HTTP boundary (diagnostic only)',()=>{
 let app:INestApplication,token:string,originalLan:string|undefined;
 let tx:ReturnType<typeof fixture>['tx'],prisma:ReturnType<typeof fixture>['prisma'];
 function fixture(){
  const tx={
   $executeRaw:mock(0),
   user:{findUnique:mock(actor)},
   competitionSeries:{findUnique:mock(series)},
   season:{findUnique:mock(season)},
   country:{findUnique:mock(host)},
   seasonEligibleCountry:{findMany:mock([{countryCode:'KZ',country:{code:'KZ',isEnabled:false}},{countryCode:'RU',country:{code:'RU',isEnabled:true}}])},
   seasonActiveFinal:{findUnique:mock(null)},
   stage:{count:mock(0),create:mock(null),updateMany:mock(null)},
   auditLog:{create:mock(null)},
  };
  return {tx,prisma:{$transaction:jest.fn<(...args:any[])=>Promise<any>>().mockImplementation(fn=>fn(tx)),user:{findUnique:mock(actor)},refreshSession:{findFirst:mock({id:'synthetic-session'})},role:{findUnique:mock(null)}}};
 }
 beforeEach(async()=>{
  originalLan=process.env.USD_VENUE_LAN_MODE;delete process.env.USD_VENUE_LAN_MODE;
  ({tx,prisma}=fixture());
  const module=await Test.createTestingModule({controllers:[CompetitionContextsController],providers:[CompetitionContextsService,{provide:PrismaService,useValue:prisma}]}).compile();
  app=module.createNestApplication();
  const jwt=new JwtService({secret:'disposable-international-host-http-fixture'}),reflector=module.get(Reflector);
  token='Bearer '+jwt.sign({sub:actor.id,fid:'synthetic-family'},{issuer:process.env.JWT_ISSUER??'usd-2.0-api',audience:process.env.JWT_AUDIENCE??'usd-2.0-client',expiresIn:'15m'});
  app.useGlobalGuards(new JwtAuthGuard(jwt,reflector,prisma as unknown as PrismaService),new RolesGuard(reflector,prisma as unknown as PrismaService));
  app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));
  await app.init();
 });
 afterEach(async()=>{
  if(app)await app.close();
  if(originalLan===undefined)delete process.env.USD_VENUE_LAN_MODE;else process.env.USD_VENUE_LAN_MODE=originalLan;
 });
 function get(uri=base+query){return request(app.getHttpServer()).get(uri).set('Authorization',token);}
 it('returns exact international planning facts without equating country/eligibility with trusted host approval',async()=>{
  const result=await get().expect(200).expect('Cache-Control','no-store');
  expect(result.body).toEqual({version:1,capability:'READ_ONLY_INTERNATIONAL_HOST_PREFLIGHT',readOnly:true,createAuthorized:false,publishAuthorized:false,season:{id,seriesCode:'INT',year:2028,status:'DRAFT',isActive:false,seriesEnabled:false},hostCountry:{code:'RU',name:'Россия',isEnabled:true,nationalSeriesCode:'RU'},stageKind:'FINAL',participation:{configuredCountries:[{code:'KZ',isEnabled:false},{code:'RU',isEnabled:true}],hostListedForParticipation:true,authorizesHosting:false},hostApproval:{status:'TRUSTED_PROOF_MISSING'},finalSlot:{status:'FREE',activeFinalCount:0,draftFinalCount:0},blockingReasons:['INTERNATIONAL_HOST_APPROVAL_REQUIRED']});
  expect(tx.$executeRaw.mock.calls[0][0].join('?')).toContain('SET TRANSACTION READ ONLY');
  expect(tx.seasonEligibleCountry.findMany.mock.calls[0][0].where).toEqual({seasonId:id});
  expect(tx.stage.count.mock.calls.map(call=>call[0].where)).toEqual([
   {seasonId:id,isDeleted:false,status:{in:['PUBLISHED','COMPLETED']},metadata:{is:{kind:'FINAL'}}},
   {seasonId:id,isDeleted:false,status:'DRAFT',metadata:{is:{kind:'FINAL'}}},
  ]);
  expect(prisma.$transaction.mock.calls[0][1].isolationLevel).toBe('RepeatableRead');
  expect(tx.stage.create).not.toHaveBeenCalled();expect(tx.stage.updateMany).not.toHaveBeenCalled();expect(tx.auditLog.create).not.toHaveBeenCalled();
 });
 it('rejects unauthorized, scoped and stale actual ADMIN before reading registry',async()=>{
  await request(app.getHttpServer()).get(base+query).expect(401);
  prisma.user.findUnique.mockResolvedValueOnce({...actor,sportAuthorityMode:'SCOPED'});
  await get().expect(403);
  tx.user.findUnique.mockResolvedValueOnce({...actor,isActive:false});
  await get().expect(403);
  expect(tx.competitionSeries.findUnique).not.toHaveBeenCalled();
  process.env.USD_VENUE_LAN_MODE='true';await get().expect(403);
  expect(prisma.$transaction).toHaveBeenCalledTimes(1);
 });
 it.each([
  '', '?seriesCode=INT&year=2028&hostCountryCode=RU',query+'&approved=true',query+'&hostCountryCode=KZ',
  query+'&year=2029',query.replace('year=2028','year=2028.0'),query.replace('seriesCode=INT','seriesCode=int'),
  query.replace('hostCountryCode=RU','hostCountryCode=ZZ'),query.replace('stageKind=FINAL','stageKind=OPENING'),
  query.replace('hostCountryCode=RU','hostCountryCode[]=RU'),query.replace('seriesCode=INT','seriesCode=RU'),
 ])('rejects ambiguous/forged scope query %s before DB transaction',async suffix=>{
  await get(base+suffix).expect(400);
  expect(prisma.$transaction).not.toHaveBeenCalled();
 });
 it('denies unknown, mismatched and national series without substituting a season by year',async()=>{
  tx.season.findUnique.mockResolvedValueOnce(null);await get().expect(404);
  tx.season.findUnique.mockResolvedValueOnce({...season,year:2029});await get().expect(409);
  tx.season.findUnique.mockResolvedValueOnce({...season,seriesCode:'KZ'});await get().expect(409);
  tx.competitionSeries.findUnique.mockResolvedValueOnce({...series,kind:'NATIONAL',countryCode:'RU'});await get().expect(409);
  expect(tx.country.findUnique).not.toHaveBeenCalled();
 });
 it('host must exist in registry; disabled host remains a blocker even if participating',async()=>{
  tx.country.findUnique.mockResolvedValueOnce(null);
  await get().expect(404);
  tx.country.findUnique.mockResolvedValueOnce({...host,code:'KZ',isEnabled:false,nationalSeries:{code:'KZ',kind:'NATIONAL',countryCode:'KZ',isEnabled:false}});
  const result=await get(base+query.replace('hostCountryCode=RU','hostCountryCode=KZ')).expect(200);
  expect(result.body).toMatchObject({createAuthorized:false,hostCountry:{code:'KZ',isEnabled:false},participation:{hostListedForParticipation:true},blockingReasons:['HOST_COUNTRY_DISABLED','INTERNATIONAL_HOST_APPROVAL_REQUIRED']});
 });
 it('does not make host approval from incidental participation or enabled flags',async()=>{
  tx.seasonEligibleCountry.findMany.mockResolvedValueOnce([]);
  const result=await get(base+query.replace('FINAL','REGULAR')).expect(200);
  expect(result.body).toMatchObject({createAuthorized:false,finalSlot:null,participation:{configuredCountries:[],hostListedForParticipation:false,authorizesHosting:false},blockingReasons:['INTERNATIONAL_HOST_APPROVAL_REQUIRED']});
  expect(tx.seasonActiveFinal.findUnique).not.toHaveBeenCalled();expect(tx.stage.count).not.toHaveBeenCalled();
  tx.competitionSeries.findUnique.mockResolvedValueOnce({...series,isEnabled:true});
  const active=await get().expect(200);
  expect(active.body.blockingReasons).toContain('INTERNATIONAL_DRAFT_NOT_INACTIVE');
 });
 it('blocks existing final and protects inconsistent final pointer without leaking foreign stage id',async()=>{
  tx.stage.count.mockResolvedValueOnce(1).mockResolvedValueOnce(0);
  tx.seasonActiveFinal.findUnique.mockResolvedValueOnce({stageId:'own-final',stage:{id:'own-final',seasonId:id,status:'PUBLISHED',isDeleted:false,metadata:{kind:'FINAL'}}});
  const active=await get().expect(200);
  expect(active.body).toMatchObject({finalSlot:{status:'ACTIVE_FINAL_PRESENT',activeFinalCount:1,draftFinalCount:0},blockingReasons:['FINAL_SLOT_NOT_READY','INTERNATIONAL_HOST_APPROVAL_REQUIRED']});
  tx.stage.count.mockResolvedValueOnce(0).mockResolvedValueOnce(0);
  tx.seasonActiveFinal.findUnique.mockResolvedValueOnce({stageId:'foreign-secret-id',stage:{id:'foreign-secret-id',seasonId:'foreign-russia',status:'PUBLISHED',isDeleted:false,metadata:{kind:'FINAL'}}});
  const broken=await get().expect(200);
  expect(broken.body.finalSlot.status).toBe('REQUIRES_RECONCILIATION');
  expect(JSON.stringify(broken.body)).not.toContain('foreign-secret-id');
  tx.stage.count.mockResolvedValueOnce(0).mockResolvedValueOnce(1);
  const draft=await get().expect(200);
  expect(draft.body.finalSlot.status).toBe('DRAFT_FINAL_PRESENT');
  expect(draft.body.createAuthorized).toBe(false);
 });
 it('rejects corrupt eligibility lookup and never leaks identities or alternate country relations',async()=>{
  tx.seasonEligibleCountry.findMany.mockResolvedValueOnce([{countryCode:'RU',country:{code:'KZ',isEnabled:true}}]);
  await get().expect(409);
  tx.country.findUnique.mockResolvedValueOnce({...host,nationalSeries:{code:'USD_BY',kind:'NATIONAL',countryCode:'BY',isEnabled:true}});
  const inconsistent=await get().expect(200);
  expect(inconsistent.body.hostCountry.nationalSeriesCode).toBeNull();
  expect(inconsistent.body.blockingReasons).toContain('HOST_COUNTRY_REGISTRY_INVALID');
 });
 it('no write or grant route exists',async()=>{
  await request(app.getHttpServer()).post(base+query).set('Authorization',token).send({approved:true}).expect(404);
  await request(app.getHttpServer()).put(base+query).set('Authorization',token).send({approved:true}).expect(404);
  expect(prisma.$transaction).not.toHaveBeenCalled();
 });
});
