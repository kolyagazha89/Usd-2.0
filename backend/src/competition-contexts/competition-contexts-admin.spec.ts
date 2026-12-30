import { jest } from '@jest/globals';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthenticatedRequest } from '../auth/authenticated-request';
import { CompetitionContextsService } from './competition-contexts.service';
import { CompetitionContextsController } from './competition-contexts.controller';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';

const admin: AuthenticatedRequest['user'] = { sub:'fixture-admin', role:'ADMIN', sportAuthorityMode:'LEGACY_RU' };
const draft = { countryCode:'BY', countryName:'Беларусь', currencyCode:'BYN', locales:['be-by','ru-BY'], seriesCode:'USD_BY', seriesName:'USD Беларусь' };
function setup() {
  const country={code:'BY',name:'Беларусь',currencyCode:'BYN',locales:['be-BY','ru-BY'],isEnabled:false};
  const series={code:'USD_BY',name:'USD Беларусь',kind:'NATIONAL',countryCode:'BY',isEnabled:false};
  const row={...country,nationalSeries:series};
  const mock=(result:unknown)=>jest.fn<(...args:any[])=>Promise<any>>().mockResolvedValue(result);
  const tx={
    $queryRaw:mock([{id:admin.sub}]),$executeRaw:mock(0),
    user:{findUnique:mock({id:admin.sub,role:'ADMIN',sportAuthorityMode:'LEGACY_RU',isActive:true,emailVerifiedAt:new Date()})},
    season:{count:mock(0),findMany:mock([]),findFirst:mock(null),create:mock(null)},
    stage:{count:mock(0),findMany:mock([]),create:mock(null)},
    country:{create:mock(country),findUnique:mock(row),findMany:mock([row]),updateMany:mock({count:1})},
    competitionSeries:{create:mock(series),findUnique:mock({...series,country:{code:'BY',isEnabled:false}}),findMany:mock([{code:'INT',name:'International',isEnabled:false}]),updateMany:mock({count:1})},
    auditLog:{create:mock({id:'audit'})},
  };
  const transaction=jest.fn<(...args:any[])=>Promise<any>>().mockImplementation(work=>work(tx));
  const verified={id:admin.sub,role:'ADMIN',sportAuthorityMode:'LEGACY_RU',email:'fixture@example.invalid',emailVerifiedAt:new Date(),isActive:true};
  const prisma={$transaction:transaction,user:{findUnique:mock(verified)},refreshSession:{findFirst:mock({id:'fixture-session'})},role:{findUnique:mock({permissions:{competitioncontexts:['*']}})}};
  const service=new CompetitionContextsService(prisma as unknown as PrismaService);
  return {tx,country,series,row,transaction,service,prisma,verified};
}

describe('permanent global administration of disabled national drafts',()=>{
  let originalLan:string|undefined;
  beforeEach(()=>{originalLan=process.env.USD_VENUE_LAN_MODE; delete process.env.USD_VENUE_LAN_MODE;});
  afterEach(()=>{if(originalLan===undefined)delete process.env.USD_VENUE_LAN_MODE;else process.env.USD_VENUE_LAN_MODE=originalLan;});

  it('creates a fourth country and separately named national series atomically and audits disabled configuration',async()=>{
    const {service,tx,transaction}=setup();
    expect(await service.createDraft(admin,draft)).toMatchObject({countryCode:'BY',seriesCode:'USD_BY',countryEnabled:false,seriesEnabled:false,editable:true,locales:['be-BY','ru-BY']});
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(tx.country.create).toHaveBeenCalledWith(expect.objectContaining({data:{code:'BY',name:'Беларусь',currencyCode:'BYN',locales:['be-BY','ru-BY'],isEnabled:false}}));
    expect(tx.competitionSeries.create).toHaveBeenCalledWith(expect.objectContaining({data:{code:'USD_BY',countryCode:'BY',kind:'NATIONAL',name:'USD Беларусь',isEnabled:false}}));
    expect(tx.auditLog.create).toHaveBeenCalledWith({data:expect.objectContaining({userId:admin.sub,entity:'Country',entityId:'BY',action:'COUNTRY_DRAFT_CREATED'})});
    expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(tx.country.create.mock.invocationCallOrder[0]);
  });
  it.each([
    {countryCode:'ZZ'}, {countryCode:'EU'}, {countryCode:'xx'}, {countryCode:' BY'}, 
    {currencyCode:'XYZ'}, {currencyCode:'XXX'}, {currencyCode:'XDR'}, {currencyCode:'byn'},
    {countryName:'  '}, {countryName:'a\u202Eb'}, {seriesName:'x'.repeat(161)},
    {seriesCode:'INT'}, {seriesCode:'RU'}, {seriesCode:'USD/by'}, {seriesCode:'b'},
    {locales:[]}, {locales:['en-GB','EN-gb']}, {locales:['not_a_locale']}, {locales:'be-BY'},
    {isEnabled:true}, {country_code:'BY'}, {actor:admin.sub}, {currencyExponent:2},
  ])('rejects invalid field or alias before database mutation: %j',async invalid=>{
    const {service,tx}=setup();
    await expect(service.createDraft(admin,{...draft,...invalid})).rejects.toMatchObject({status:400});
    expect(tx.country.create).not.toHaveBeenCalled();expect(tx.competitionSeries.create).not.toHaveBeenCalled();expect(tx.auditLog.create).not.toHaveBeenCalled();
  });
  it.each([null,[],{},'BY',Object.create(null)])('rejects non-domain payload %p',async input=>{
    const {service,tx}=setup();await expect(service.createDraft(admin,input)).rejects.toMatchObject({status:400});expect(tx.country.create).not.toHaveBeenCalled();
  });
  it.each([
    {sub:'fixture-admin',role:'PARTICIPANT',sportAuthorityMode:'LEGACY_RU',customRoleId:'all'},
    {sub:'fixture-admin',role:'ADMIN',sportAuthorityMode:'SCOPED'},
    {sub:'fixture-admin',role:'ADMIN'}, undefined,
  ])('denies non-global principal even with a custom role %j',async actor=>{
    const {service,transaction}=setup();
    await expect(service.createDraft(actor as AuthenticatedRequest['user'],draft)).rejects.toMatchObject({status:403});
    expect(transaction).not.toHaveBeenCalled();
  });
  it('denies stale/revoked DB authority and denies even ADMIN on LAN',async()=>{
    const {service,tx,transaction}=setup();
    tx.$queryRaw.mockResolvedValueOnce([]);
    await expect(service.createDraft(admin,draft)).rejects.toMatchObject({status:403});
    expect(tx.country.create).not.toHaveBeenCalled();
    const [sql,id]=tx.$queryRaw.mock.calls[0];
    const query=(sql as TemplateStringsArray).join('?');
    expect(id).toBe(admin.sub); for(const token of ['"User"','ADMIN','LEGACY_RU','"isActive"','"emailVerifiedAt"','FOR SHARE'])expect(query).toContain(token);
    process.env.USD_VENUE_LAN_MODE='true';transaction.mockClear();
    await expect(service.adminCatalog(admin)).rejects.toMatchObject({status:403});
    expect(transaction).not.toHaveBeenCalled();
  });
  it('maps cross-row unique conflicts without any audit or upsert',async()=>{
    const {service,tx}=setup();
    tx.competitionSeries.create.mockRejectedValueOnce({code:'P2002'});
    await expect(service.createDraft(admin,draft)).rejects.toMatchObject({status:409});
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });
  it('returns read-only catalog for enabled or incomplete rows, independent series codes and no activation operation',async()=>{
    const {service,tx,row}=setup();
    tx.country.findMany.mockResolvedValueOnce([row,{...row,code:'CA',isEnabled:true,nationalSeries:null}]);
    expect(await service.adminCatalog(admin)).toMatchObject({version:1,capability:'DRAFT_ADMIN_ONLY',countries:[
      {countryCode:'BY',seriesCode:'USD_BY',editable:true},
      {countryCode:'CA',seriesCode:null,seriesName:null,seriesEnabled:null,editable:false},
    ],internationalSeries:[{code:'INT',name:'International',isEnabled:false}]});
    expect(tx.country.findMany).toHaveBeenCalledWith(expect.objectContaining({orderBy:{code:'asc'}}));
  });
  it('refuses a stale or missing edit snapshot before any mutation or audit',async()=>{
    const {service,tx,row}=setup();
    await expect(service.editDraft(admin,'BY',{countryName:'No snapshot'})).rejects.toMatchObject({status:400});
    const catalog=await service.adminCatalog(admin);
    const token=catalog.countries[0].editVersion;
    expect(token).toMatch(/^[a-f0-9]{64}$/);
    tx.country.findUnique.mockResolvedValueOnce({...row,name:'Concurrent country rename'});
    await expect(service.editDraft(admin,'BY',{expectedEditVersion:token,countryName:'Old form'})).rejects.toMatchObject({status:409});
    expect(tx.country.updateMany).not.toHaveBeenCalled();expect(tx.competitionSeries.updateMany).not.toHaveBeenCalled();expect(tx.auditLog.create).not.toHaveBeenCalled();
  });
  it('binds the snapshot to every editable field and the exact immutable context',async()=>{
    const {service,tx,row}=setup();
    const token=(await service.adminCatalog(admin)).countries[0].editVersion;
    for(const changed of [
      {...row,locales:['ru-BY','be-BY']},
      {...row,nationalSeries:{...row.nationalSeries,name:'Other series name'}},
      {...row,currencyCode:'EUR'},
      {...row,nationalSeries:{...row.nationalSeries,code:'OTHER_BY'}},
    ]){
      tx.country.findUnique.mockResolvedValueOnce(changed);
      await expect(service.editDraft(admin,'BY',{expectedEditVersion:token,countryName:changed.name})).rejects.toMatchObject({status:409});
    }
    tx.country.findMany.mockResolvedValueOnce([{...row,code:'CA',nationalSeries:{...row.nationalSeries,code:'CA',countryCode:'CA'}}]);
    const other=(await service.adminCatalog(admin)).countries[0].editVersion;
    expect(other).not.toEqual(token);
    await expect(service.editDraft(admin,'BY',{expectedEditVersion:other,countryName:row.name})).rejects.toMatchObject({status:409});
    for(const expectedEditVersion of [null,'','A'.repeat(64),'a'.repeat(63),123])await expect(service.editDraft(admin,'BY',{expectedEditVersion,countryName:row.name})).rejects.toMatchObject({status:400});
    await expect(service.editDraft(admin,'BY',{expectedEditVersion:token})).rejects.toMatchObject({status:400});
    expect(tx.country.updateMany).not.toHaveBeenCalled();expect(tx.competitionSeries.updateMany).not.toHaveBeenCalled();expect(tx.auditLog.create).not.toHaveBeenCalled();
  });
  it('locks fresh country and series, edits only labels/locales, audits before/after',async()=>{
    const {service,tx,row}=setup();const expectedEditVersion=(await service.adminCatalog(admin)).countries[0].editVersion;tx.$queryRaw.mockClear();tx.country.findUnique.mockResolvedValueOnce(row).mockResolvedValueOnce({...row,name:'Новая Беларусь',locales:['be-BY'],nationalSeries:{...row.nationalSeries,name:'Шоу'}});
    expect(await service.editDraft(admin,'BY',{expectedEditVersion,countryName:'Новая Беларусь',locales:['be-by'],seriesName:'Шоу'})).toMatchObject({countryName:'Новая Беларусь',seriesName:'Шоу',locales:['be-BY']});
    expect(tx.$queryRaw).toHaveBeenCalledTimes(3);
    expect(tx.country.updateMany).toHaveBeenCalledWith({where:{code:'BY',isEnabled:false},data:{name:'Новая Беларусь',locales:['be-BY']}});
    expect(tx.competitionSeries.updateMany).toHaveBeenCalledWith({where:{code:'USD_BY',kind:'NATIONAL',countryCode:'BY',isEnabled:false},data:{name:'Шоу'}});
    expect(tx.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({data:expect.objectContaining({action:'COUNTRY_DRAFT_UPDATED',userId:admin.sub,metadata:expect.objectContaining({before:expect.objectContaining({countryName:'Беларусь'}),after:expect.objectContaining({countryName:'Новая Беларусь'})})})}));
  });
  it('refuses enabled, incomplete or malformed relation and never changes flags',async()=>{
    const {service,tx,row}=setup();const expectedEditVersion=(await service.adminCatalog(admin)).countries[0].editVersion;
    for(const invalid of [{...row,isEnabled:true},{...row,nationalSeries:null},{...row,nationalSeries:{...row.nationalSeries,isEnabled:true}},{...row,nationalSeries:{...row.nationalSeries,kind:'INTERNATIONAL'}},{...row,nationalSeries:{...row.nationalSeries,countryCode:'RU'}}]){
      tx.country.findUnique.mockResolvedValueOnce(invalid);
      await expect(service.editDraft(admin,'BY',{expectedEditVersion,countryName:'New'})).rejects.toMatchObject({status:409});
    }
    await expect(service.editDraft(admin,'BY',{currencyCode:'RUB'})).rejects.toMatchObject({status:400});
    await expect(service.editDraft(admin,'BY',{isEnabled:true})).rejects.toMatchObject({status:400});
    await expect(service.editDraft(admin,'BY',{})).rejects.toMatchObject({status:400});
    expect(tx.country.updateMany).not.toHaveBeenCalled();expect(tx.auditLog.create).not.toHaveBeenCalled();
  });
  it('unknown valid country returns 404, and invalid path never becomes an alias',async()=>{
    const {service,tx}=setup();const expectedEditVersion=(await service.adminCatalog(admin)).countries[0].editVersion;tx.country.findUnique.mockResolvedValueOnce(null);
    await expect(service.editDraft(admin,'CA',{expectedEditVersion,countryName:'New'})).rejects.toMatchObject({status:404});
    await expect(service.editDraft(admin,'by',{countryName:'New'})).rejects.toMatchObject({status:400});
    await expect(service.editDraft(admin,'ZZ',{countryName:'New'})).rejects.toMatchObject({status:400});
    expect(tx.country.updateMany).not.toHaveBeenCalled();expect(tx.auditLog.create).not.toHaveBeenCalled();
  });
  it('reports serializable conflict without retrying a mutation or assuming success',async()=>{
    const {service,tx,transaction}=setup();transaction.mockRejectedValueOnce({code:'P2034'});
    await expect(service.createDraft(admin,draft)).rejects.toMatchObject({status:409});
    expect(transaction).toHaveBeenCalledTimes(1);expect(tx.country.create).not.toHaveBeenCalled();
  });
  it('no-op edit writes nothing; a racing affected-row mismatch aborts without an audit',async()=>{
    const {service,tx}=setup();const expectedEditVersion=(await service.adminCatalog(admin)).countries[0].editVersion;
    await expect(service.editDraft(admin,'BY',{expectedEditVersion,countryName:'Беларусь'})).resolves.toMatchObject({countryName:'Беларусь'});
    expect(tx.country.updateMany).not.toHaveBeenCalled();expect(tx.auditLog.create).not.toHaveBeenCalled();
    tx.country.updateMany.mockResolvedValueOnce({count:0});
    await expect(service.editDraft(admin,'BY',{expectedEditVersion,countryName:'New'})).rejects.toMatchObject({status:409});
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });
});


describe('admin country draft HTTP route and exact guard boundary with an isolated Prisma double',()=>{
 let app:INestApplication;
 const {prisma,tx,transaction,verified}=setup();
 let token:string;
 beforeAll(async()=>{
  const testing=await Test.createTestingModule({controllers:[CompetitionContextsController],providers:[CompetitionContextsService,{provide:PrismaService,useValue:prisma}]}).compile();
  app=testing.createNestApplication();
  const jwt=new JwtService({secret:'disposable-country-draft-http-unit-fixture'}), reflector=testing.get(Reflector);
  token='Bearer '+jwt.sign({sub:admin.sub,fid:'fixture-family'},{issuer:process.env.JWT_ISSUER??'usd-2.0-api',audience:process.env.JWT_AUDIENCE??'usd-2.0-client',expiresIn:'15m'});
  app.useGlobalGuards(new JwtAuthGuard(jwt,reflector,prisma as unknown as PrismaService),new RolesGuard(reflector,prisma as unknown as PrismaService));
  app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));
  await app.init();
 });
 afterAll(async()=>{if(app)await app.close();});
 it('requires valid bearer access and exposes only explicit disabled draft writes, no query or field aliases',async()=>{
  const http=request(app.getHttpServer()),base='/competition-contexts/admin';
  await http.get(base+'/catalog').expect(401);
  await http.get(base+'/catalog').set('Authorization',token).expect('Cache-Control','no-store').expect(200);
  await http.post(base+'/drafts').set('Authorization',token).send(draft).expect('Cache-Control','no-store').expect(201);
  expect(tx.country.create).toHaveBeenCalledTimes(1);
  await http.post(base+'/drafts').set('Authorization',token).send({...draft,isEnabled:true}).expect(400);
  await http.patch(base+'/drafts/BY?countryCode=RU').set('Authorization',token).send({countryName:'Unauthorized alias'}).expect(400);
  await http.post(base+'/drafts/BY/enable').set('Authorization',token).send({isEnabled:true}).expect(404);
  await http.delete(base+'/drafts/BY').set('Authorization',token).expect(404);
  expect(tx.country.create).toHaveBeenCalledTimes(1);
  expect(tx.country.updateMany).not.toHaveBeenCalled();
 });
 it('scoped season catalog HTTP accepts only exact series and page, no cross-scope or writes',async()=>{
  const http=request(app.getHttpServer()),base='/competition-contexts/admin/seasons/catalog';transaction.mockClear();tx.auditLog.create.mockClear();tx.season.create.mockClear();
  await http.get(base+'?seriesCode=USD_BY&page=1').expect(401);
  for(const query of ['', '?seriesCode=USD_BY','?seriesCode=USD_BY&page=01','?seriesCode=USD_BY&page=100001','?seriesCode=USD_BY&page=1&page=2','?seriesCode=USD_BY&page=1&scope=RU','?seriesCode[]=USD_BY&page=1','?seriesCode=usd_by&page=1'])await http.get(base+query).set('Authorization',token).expect(400);
  expect(transaction).not.toHaveBeenCalled();tx.season.count.mockResolvedValueOnce(1);tx.season.findMany.mockResolvedValueOnce([{id:'synthetic-by',name:'Synthetic BY',year:2027,seriesCode:'USD_BY',status:'DRAFT',isActive:false,_count:{stages:2}}]);
  const response=await http.get(base+'?seriesCode=USD_BY&page=1').set('Authorization',token).expect('Cache-Control','no-store').expect(200);
  expect(response.body).toMatchObject({capability:'READ_ONLY_SEASON_CATALOG',readOnly:true,items:[{id:'synthetic-by',seriesCode:'USD_BY',stageCount:2}],pagination:{page:1,total:1}});
  expect(tx.season.findMany.mock.calls.at(-1)?.[0].where).toEqual({seriesCode:'USD_BY'});expect(tx.season.create).not.toHaveBeenCalled();expect(tx.auditLog.create).not.toHaveBeenCalled();
  tx.user.findUnique.mockResolvedValueOnce({...verified,isActive:false});await http.get(base+'?seriesCode=USD_BY&page=1').set('Authorization',token).expect(403);
 });
 it('scoped stage catalog HTTP rejects query aliases and checks exact season identity before any stages',async()=>{
  const http=request(app.getHttpServer()),base='/competition-contexts/admin/stages/catalog';transaction.mockClear();tx.stage.create.mockClear();tx.auditLog.create.mockClear();
  const query='?seriesCode=USD_BY&seasonId=synthetic-by&page=1';await http.get(base+query).expect(401);
  for(const q of ['', '?seriesCode=USD_BY&page=1',query+'&scope=RU',query+'&page=2',query.replace('page=1','page=01'),query.replace('synthetic-by','..%2Fwrong'),query.replace('seasonId=','seasonId[]=')])await http.get(base+q).set('Authorization',token).expect(400);
  expect(transaction).not.toHaveBeenCalled();await http.get(base+query).set('Authorization',token).expect(404);expect(tx.stage.count).not.toHaveBeenCalled();
  tx.season.findFirst.mockResolvedValueOnce({id:'synthetic-by',name:'Synthetic BY',year:2027,seriesCode:'USD_BY',status:'DRAFT',isActive:false});
  const response=await http.get(base+query).set('Authorization',token).expect('Cache-Control','no-store').expect(200);expect(response.body).toMatchObject({capability:'READ_ONLY_STAGE_CATALOG',readOnly:true,season:{id:'synthetic-by',seriesCode:'USD_BY'},items:[],pagination:{total:0}});
  expect(tx.stage.create).not.toHaveBeenCalled();expect(tx.auditLog.create).not.toHaveBeenCalled();
  tx.user.findUnique.mockResolvedValueOnce({...verified,isActive:false});await http.get(base+query).set('Authorization',token).expect(403);
 });
 it('read-only season preflight: exact query, fresh actor, no-store, no create permission or writes',async()=>{
  const http=request(app.getHttpServer()),base='/competition-contexts/admin/seasons/preflight';
  transaction.mockClear();tx.auditLog.create.mockClear();tx.season.create.mockClear();
  await http.get(base+'?seriesCode=USD_BY&year=2027').expect(401);
  for(const query of ['', '?seriesCode=USD_BY','?year=2027','?seriesCode=USD_BY&year=027','?seriesCode=USD_BY&year=2027.0','?seriesCode=USD_BY&year=2027&year=2028','?seriesCode=USD_BY&year=2027&scope=RU','?seriesCode[]=USD_BY&year=2027','?seriesCode=USD_BY&year[]=2027','?seriesCode=usd_by&year=2027'])await http.get(base+query).set('Authorization',token).expect(400);
  expect(transaction).not.toHaveBeenCalled();
  const expr=`COALESCE("seriesCode", 'RU'::character varying)`;
  const key=(name:string,key1:string,extra:Record<string,unknown>={})=>({name,method:'btree',unique:true,primary:false,live:true,valid:true,ready:true,keyCount:1,attributeCount:1,key1,key2:null,expression:null,predicate:null,firstKeyYear:false,secondKeyYear:false,firstKeyExpression:false,definition:`CREATE UNIQUE INDEX "${name}" ON public."Season" USING btree (${key1})`,...extra});
  tx.$queryRaw.mockResolvedValueOnce([key('Season_pkey','id',{primary:true}),key('Season_legacyId_key','"legacyId"'),key('Season_year_key','year',{firstKeyYear:true}),key('Season_effectiveSeries_year_key',expr,{keyCount:2,attributeCount:2,key2:'year',expression:expr,firstKeyExpression:true,secondKeyYear:true,definition:`CREATE UNIQUE INDEX "Season_effectiveSeries_year_key" ON public."Season" USING btree (${expr}, year)`})]);
  const reply=await http.get(base+'?seriesCode=USD_BY&year=2027').set('Authorization',token).expect('Cache-Control','no-store').expect(200);
  expect(reply.body).toMatchObject({status:'GLOBAL_YEAR_CONTRACT_REQUIRED',seriesCode:'USD_BY',countryCode:'BY',year:2027,createAuthorized:false,foreignDraftWritesEnabled:false,readOnly:true});
  expect(tx.$executeRaw.mock.calls.at(-1)?.[0].join('?')).toContain('SET TRANSACTION READ ONLY');
  expect(tx.season.create).not.toHaveBeenCalled();expect(tx.auditLog.create).not.toHaveBeenCalled();
  tx.user.findUnique.mockResolvedValueOnce({...verified,isActive:false});await http.get(base+'?seriesCode=USD_BY&year=2027').set('Authorization',token).expect(403);
 });
 it('foreign season route requires bearer, rejects query aliases, is disabled by default and has no activation route',async()=>{
  const http=request(app.getHttpServer()),base='/competition-contexts/admin/seasons/drafts',gate=process.env.USD_FOREIGN_SEASON_DRAFT_RELEASE;
  delete process.env.USD_FOREIGN_SEASON_DRAFT_RELEASE;transaction.mockClear();
  const body={seriesCode:'KZ',year:2027,expectedKind:'NATIONAL',expectedCountryCode:'KZ',name:'Synthetic'};
  try{
   await http.post(base).send(body).expect(401);
   const response=await http.post(base).set('Authorization',token).send(body).expect(409);
   expect(response.body.code).toBe('FOREIGN_SEASON_DRAFT_WRITES_NOT_ENABLED');
   await http.post(base+'?scope=RU').set('Authorization',token).send(body).expect(400);
   await http.post(base+'/enable').set('Authorization',token).send(body).expect(404);
   expect(transaction).not.toHaveBeenCalled();
  }finally{if(gate!==undefined)process.env.USD_FOREIGN_SEASON_DRAFT_RELEASE=gate;else delete process.env.USD_FOREIGN_SEASON_DRAFT_RELEASE;}
 });
 it('new stage draft HTTP route requires bearer, rejects query aliases and defaults off without DB mutation',async()=>{
  const http=request(app.getHttpServer()),base='/competition-contexts/admin/stages/drafts',gate=process.env.USD_FOREIGN_STAGE_DRAFT_RELEASE;
  delete process.env.USD_FOREIGN_STAGE_DRAFT_RELEASE;transaction.mockClear();
  const body={operationId:'11111111-1111-4111-8111-111111111111',seasonId:'synthetic-season',expectedSeriesCode:'KZ',expectedSeasonYear:2028,hostCountryCode:'KZ',name:'Synthetic',city:null,calendarDate:'2028-02-29'};
  try{
   await http.post(base).send(body).expect(401);
   const response=await http.post(base).set('Authorization',token).send(body).expect(409);expect(response.body.code).toBe('FOREIGN_STAGE_DRAFT_WRITES_NOT_ENABLED');
   await http.post(base+'?scope=RU').set('Authorization',token).send(body).expect(400);
   await http.post(base+'/publish').set('Authorization',token).send(body).expect(404);
   expect(transaction).not.toHaveBeenCalled();
  }finally{if(gate!==undefined)process.env.USD_FOREIGN_STAGE_DRAFT_RELEASE=gate;else delete process.env.USD_FOREIGN_STAGE_DRAFT_RELEASE;}
 });
 it('fresh actual role strips forged custom/global authority before service writes',async()=>{
  const http=request(app.getHttpServer()),base='/competition-contexts/admin';
  transaction.mockClear();
  prisma.user.findUnique.mockResolvedValueOnce({...verified,role:'PARTICIPANT',customRoleId:'all'});
  await http.post(base+'/drafts').set('Authorization',token).send(draft).expect(403);
  prisma.user.findUnique.mockResolvedValueOnce({...verified,role:'ADMIN',sportAuthorityMode:'SCOPED'});
  await http.get(base+'/catalog').set('Authorization',token).expect(403);
  expect(transaction).not.toHaveBeenCalled();
 });
});
