import {preparePopulatedStudioOwners,canonicalLegacyStudio,acceptedPublicFixtureCards,publicStudioFixtureLegal,openFixtureProfile,fixtureParticipantId} from './studio-public-owner-fixture';
import {type INestApplication} from '@nestjs/common';
import {Reflector} from '@nestjs/core';
import {JwtService} from '@nestjs/jwt';
import {Test} from '@nestjs/testing';
import request from 'supertest';
import {JwtAuthGuard} from '../src/auth/jwt-auth.guard';
import {RolesGuard} from '../src/auth/roles.guard';
import {Prisma} from '../src/generated/prisma/client';
import {PrismaModule} from '../src/prisma/prisma.module';
import {PrismaService} from '../src/prisma/prisma.service';
import {MediaService} from '../src/media/media.service';
import {StudioSocialController} from '../src/site-settings/studio-social.controller';
import {StudioSocialService} from '../src/site-settings/studio-social.service';
import {StudioCatalogController} from '../src/site-settings/studio-catalog.controller';
import {StudioCatalogService} from '../src/site-settings/studio-catalog.service';
import {SiteSettingsController} from '../src/site-settings/site-settings.controller';
import {SiteSettingsService} from '../src/site-settings/site-settings.service';
import {StudioDiscussionController} from '../src/site-settings/studio-discussion.controller';
import {StudioDiscussionService} from '../src/site-settings/studio-discussion.service';

const suite=process.env.USD_STUDIO_PORTFOLIO_TEST==='1'?describe:describe.skip;
suite('public relational portfolio authority on a populated disposable PG18',()=>{
 const studioId='studio-a0000000-0000-4000-8000-000000000001',workId='e0000000-0000-4000-8000-000000000005';
 const user='qa-studio-other';
 let db:PrismaService,app:INestApplication,token:string,sequence:bigint;
 const http=()=>request(app.getHttpServer());
 const detail='/studios/public/'+studioId,feed='/studio-social/feed';
 const discussion='/studio-discussions/studios/'+studioId+'/works/project-1/discussion';
 const oldPublic=()=>http().get('/site-settings/public?view=site').expect(200);
 const readFeed=async(q:Record<string,string>)=>(await http().get(feed).query(q).expect(200)).body.items;
 const sourceRow=async()=>await db.studioRegistry.findUniqueOrThrow({where:{studioId}});
 const seqRow=async()=>(await db.$queryRaw<{sequence:bigint;version:string}[]>`SELECT sequence,xmin::text AS version FROM "StudioFeedWork" WHERE "studioId"=${studioId} AND identity=${'uuid:'+workId}`)[0];
 beforeAll(async()=>{
  const url=new URL(process.env.DATABASE_URL??'');
  if(url.protocol!=='postgresql:'||!['localhost','127.0.0.1'].includes(url.hostname)||url.pathname!=='/usd_studio_catalog_test'||url.search||url.hash)
   throw Error('Fresh disposable PG18 studio fixture required');
  const module=await Test.createTestingModule({imports:[PrismaModule],controllers:[StudioCatalogController,StudioSocialController,SiteSettingsController,StudioDiscussionController],
   providers:[StudioCatalogService,StudioSocialService,SiteSettingsService,StudioDiscussionService,{provide:MediaService,useValue:{}}]}).compile();
  db=module.get(PrismaService);app=module.createNestApplication();await db.$connect();
  const version=await db.$queryRaw<{n:string}[]>`SELECT current_setting('server_version_num') AS n`;
  if(!version[0].n.startsWith('18')||await db.user.count()!==263)throw Error('Fresh populated PG18 fixture required');
  await preparePopulatedStudioOwners(db);
  const jwt=new JwtService({secret:'disposable-studio-portfolio-public-fixture'}),reflector=module.get(Reflector);
  app.useGlobalGuards(new JwtAuthGuard(jwt,reflector,db),new RolesGuard(reflector,db));await app.init();
  const fid='fixture-portfolio-public-'+user;
  await db.refreshSession.create({data:{familyId:fid,userId:user,expiresAt:new Date(Date.now()+900000),tokenHash:'fixture-portfolio-public-'+user}});
  token='Bearer '+jwt.sign({sub:user,fid},{issuer:process.env.JWT_ISSUER??'usd-2.0-api',audience:process.env.JWT_AUDIENCE??'usd-2.0-client',expiresIn:'15m'});
 },40000);
 afterAll(async()=>{if(app)await app.close();});
 it('existing route, aggregate and discussion remain before cutover; active portfolio strips frozen array and preserves alias/topic/sequence',async()=>{
  // Historical records may retain uppercase raw UUID, but their existing
  // canonical reaction topic and public alias use normalized identity.
  const sourceBefore=(await db.siteSettings.findUniqueOrThrow({where:{id:'default'}})).partners as any[];
  await db.siteSettings.update({where:{id:'default'},data:{partners:sourceBefore.map(row=>row.id===studioId?{...row,studioProfile:{...row.studioProfile,
   works:row.studioProfile.works.map((work:any)=>({...work,id:work.id.toUpperCase()}))}}:row) as Prisma.InputJsonArray}});
  const legacy=await oldPublic();
  expect(legacy.body.settings.partners.find((x:any)=>x.id===studioId).studioProfile.works).toMatchObject([{id:'project-1',title:'Историческая работа'}]);
  expect((await http().get(detail).expect(200)).body.item.studioProfile.works).toHaveLength(1);
  expect((await http().get(detail+'/portfolio').expect(200)).body).toMatchObject({relational:false,items:[]});
  sequence=(await seqRow()).sequence;
  await db.$transaction(async tx=>{
   await tx.$queryRaw`SELECT id FROM "SiteSettings" WHERE id='default' FOR UPDATE`;
   const rows=(await tx.siteSettings.findUniqueOrThrow({where:{id:'default'}})).partners as any[];
   const frozen=rows.find(x=>x.id===studioId);
   await tx.$queryRaw`SELECT set_config('usd.studio_registry_cutover','studio-registry-v1-approved',true)`;
   await tx.studioRegistry.update({where:{studioId},data:{active:true,activatedAt:new Date(),payload:frozen,legacySnapshot:frozen}});
   await tx.$queryRaw`SELECT set_config('usd.studio_portfolio_cutover','synthetic-portfolio-v1-reviewed',true)`;
   await tx.$queryRaw`SELECT usd_activate_studio_portfolio_fixture(${studioId})::text`;
  });
  const result=(await http().get(detail).expect(200)).body;
  expect(result.portfolio).toEqual({protocol:1,pageSize:24});expect(result.item.studioProfile).not.toHaveProperty('works');
  const aggregate=(await oldPublic()).body.settings.partners.find((x:any)=>x.id===studioId);
  expect(aggregate.studioProfile).not.toHaveProperty('works');
  const exact=(await http().get(detail+'/works/project-1').expect(200)).body.item.studioProfile.works;
  expect(exact).toMatchObject([{id:'project-1',title:'Историческая работа'}]);
  expect((await http().get(detail+'/works/'+workId).expect(200)).body.item).toBeNull();
  expect((await http().get(detail+'/portfolio').expect(200)).body.items).toMatchObject([{id:'project-1',workId,title:'Историческая работа',publishedAt:null}]);
  expect((await http().get(discussion).expect(200)).body).toMatchObject({likes:1,items:[{id:'old-comment',likes:1}]});
  expect(await readFeed({q:'историческая'})).toMatchObject([{studioId,routeKey:'project-1',workId,likes:1,commentCount:1}]);
  expect((await seqRow()).sequence).toBe(sequence);
 });
 it('profile metadata changes do not rewrite feed keys, actual current work data wins over frozen JSON',async()=>{
  const before=await seqRow(),source=(await sourceRow()).payload as any;
  await db.studioRegistry.update({where:{studioId},data:{payload:{...source,studioProfile:{...source.studioProfile,city:'Пермь',services:['Измерение DSP']}}}});
  expect(await seqRow()).toEqual(before);
  expect(await readFeed({city:'Тюмень',q:'историческая'})).toEqual([]);
  expect(await readFeed({city:'Пермь',service:'измерение dsp',q:'историческая'})).toMatchObject([{studioId,city:'Пермь',services:['Измерение DSP']}]);
  await db.$executeRaw`UPDATE "StudioPortfolioWork" SET payload=jsonb_set(payload,'{title}',to_jsonb('Обновлённый документ без JSON'::text)),revision=gen_random_uuid()::text
    WHERE "studioId"=${studioId} AND "workId"=${workId}::uuid`;
  expect((await seqRow()).sequence).toBe(sequence);
  expect(await readFeed({q:'историческая'})).toEqual([]);
  expect(await readFeed({q:'обновлённый документ'})).toMatchObject([{studioId,workId,routeKey:'project-1',title:'Обновлённый документ без JSON'}]);
  expect((await http().get(detail+'/works/project-1').expect(200)).body.item.studioProfile.works[0].title).toBe('Обновлённый документ без JSON');
  expect(((await sourceRow()).payload as any).studioProfile.works[0].title).toBe('Историческая работа');
  expect((await oldPublic()).body.settings.partners.find((x:any)=>x.id===studioId).studioProfile).not.toHaveProperty('works');
 });
 it('archive, restore and owner hide fail closed across public detail, old settings, feed and discussion, keeping reaction identity',async()=>{
  await http().put('/studio-social/studios/'+studioId+'/follow').set('Authorization',token).expect(200);
  const scope=async()=>(await http().get(detail+'/works/project-1').expect(200)).body.item;
  await db.$executeRaw`UPDATE "StudioPortfolioWork" SET membership='ARCHIVED',position=1,revision=gen_random_uuid()::text WHERE "studioId"=${studioId} AND "workId"=${workId}::uuid`;
  expect(await scope()).toBeNull();
  expect(await readFeed({q:'обновлённый документ'})).toEqual([]);
  expect((await http().get(feed+'/me').query({following:'1',q:'обновлённый документ'}).set('Authorization',token).expect(200)).body.items).toEqual([]);
  await http().get(discussion).expect(404);
  expect((await http().get(detail+'/portfolio').expect(200)).body).toMatchObject({relational:true,total:0,items:[]});
  const aggregate=(await oldPublic()).body.settings.partners.find((x:any)=>x.id===studioId);
  expect(aggregate.studioProfile).not.toHaveProperty('works');
  await db.$executeRaw`UPDATE "StudioPortfolioWork" SET membership='LISTED',position=0,revision=gen_random_uuid()::text WHERE "studioId"=${studioId} AND "workId"=${workId}::uuid`;
  expect((await seqRow()).sequence).toBe(sequence);
  expect(await scope()).not.toBeNull();await http().get(discussion).expect(200);
  const source=(await sourceRow()).payload as any;
  await db.studioRegistry.update({where:{studioId},data:{payload:{...source,hiddenByOwner:true}}});
  expect(await scope()).toBeNull();
  expect(await readFeed({q:'обновлённый документ'})).toEqual([]);
  await http().get(discussion).expect(404);
  expect((await oldPublic()).body.settings.partners.find((x:any)=>x.id===studioId)).toBeUndefined();
  await db.studioRegistry.update({where:{studioId},data:{payload:source}});
  expect(await scope()).not.toBeNull();
  expect((await http().get(discussion).expect(200)).body).toMatchObject({likes:1,items:[{id:'old-comment',likes:1}]});
  expect((await seqRow()).sequence).toBe(sequence);
 });
 it('public portfolio pages return only 24 bounded compact summaries and preserve exact direct work detail',async()=>{
  await db.$transaction(async tx=>{
   await tx.$executeRaw`INSERT INTO "StudioPortfolioWork"("studioId","workId","legacyAlias",membership,position,revision,payload,"urlKey","firstPublishedAt")
    SELECT ${studioId},id::uuid,NULL,'LISTED',n,gen_random_uuid()::text,
      jsonb_build_object('id',id,'title','Статья '||n,'description',repeat('Т',500),'url','https://example.test/number-'||n),
      'https://example.test/number-'||n,now()
    FROM (SELECT n,'f0000000-0000-4000-8000-'||lpad(to_hex(n),12,'0') id FROM generate_series(1,30) n) f`;
  });
  const first=(await http().get(detail+'/portfolio?page=0').expect(200)).body,second=(await http().get(detail+'/portfolio?page=1').expect(200)).body;
  expect(first).toMatchObject({relational:true,enabled:true,total:31,pageSize:24,nextPage:1,previousPage:null});
  expect(second).toMatchObject({relational:true,enabled:true,total:31,pageSize:24,nextPage:null,previousPage:0});
  expect(first.items).toHaveLength(24);expect(second.items).toHaveLength(7);
  const all=[...first.items,...second.items];expect(new Set(all.map(x=>x.id)).size).toBe(31);
  expect(all[0]).toMatchObject({id:'project-1',workId,publishedAt:null});
  expect(all.slice(1).every(x=>x.description.length<=240&&x.publishedAt&&!Object.hasOwn(x,'articleBlocks'))).toBe(true);
  const direct=(await http().get(detail+'/works/'+all[1].id).expect(200)).body.item.studioProfile.works;
  expect(direct).toHaveLength(1);expect(direct[0].description).toHaveLength(500);
  const owner=await db.studioApplication.findUniqueOrThrow({where:{id:studioId.slice(7)},select:{user:{select:{participantId:true}}}});
  const participant=owner.user.participantId!;expect(participant).toBeTruthy();
  await db.participant.update({where:{id:participant},data:{isPublic:false}});
  try{
   expect((await http().get(detail+'/portfolio?page=0').expect(200)).body).toMatchObject({relational:false,enabled:false,total:0,items:[]});
   expect((await http().get(detail+'/works/project-1').expect(200)).body.item).toBeNull();
   await http().get(discussion).expect(404);
  }finally{await db.participant.update({where:{id:participant},data:{isPublic:true}});}
  expect((await http().get(detail+'/portfolio?page=0').expect(200)).body).toEqual(first);
  await http().get(discussion).expect(200);
  await http().get(detail+'/portfolio?page=-1').expect(400);
 });
});
