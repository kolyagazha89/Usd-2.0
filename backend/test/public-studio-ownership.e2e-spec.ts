import {type INestApplication} from '@nestjs/common';
import {Test} from '@nestjs/testing';
import request from 'supertest';
import {PrismaService} from '../src/prisma/prisma.service';
import {ParticipantsController} from '../src/participants/participants.controller';
import {ParticipantsService} from '../src/participants/participants.service';
import {StudioCatalogService} from '../src/site-settings/studio-catalog.service';

const suite=process.env.USD_PUBLIC_STUDIO_OWNERSHIP_TEST==='1'?describe:describe.skip;
suite('public studio ownership with PostgreSQL',()=>{
 let pg:PrismaService,app:INestApplication;
 const id=(n:number)=>'a0000000-0000-4000-8000-'+String(n).padStart(12,'0');
 const studioId=(n:number)=>'studio-'+id(n);
 const card=(n:number,patch:Record<string,unknown>={})=>({id:studioId(n),name:'Студия '+n,tier:'STUDIO',isActive:true,isPublished:true,sortOrder:n,studioProfile:{city:'Тюмень',services:['DSP'],verifiedOn:'2025-01-01',contactUrl:'https://example.test/contact'},...patch}) as any;
 const legal={legalApproved:true,legalVersion:'1',documents:{photoProfileConsent:{targetId:'legal-document-photoProfileConsent-owner-badge',url:'https://example.test/policy'}}};
 const consent={isPublic:true,publicationConsent:{identity:true},publicationConsentAt:new Date(),publicationConsentVersion:'publication-v1@legal-document-photoProfileConsent-owner-badge'};
 const nav={featureControls:{usdPro:true}};
 const partners=[card(1),card(2),card(3,{hiddenByOwner:true}),card(4,{isActive:false}),card(5,{isPublished:false}),card(6),card(7),card(8),card(9,{studioProfile:{}}),card(10),card(10)];
 const read=(person='owner')=>request(app.getHttpServer()).get('/participants/'+person);
 const links=[{id:studioId(1),name:'Студия 1'},{id:studioId(2),name:'Студия 2'}];
 beforeAll(async()=>{
  const url=new URL(process.env.DATABASE_URL??'');
  if(!['127.0.0.1','localhost'].includes(url.hostname)||url.pathname!=='/usd_public_studio_ownership_test')
   throw new Error('Empty loopback usd_public_studio_ownership_test required');
  pg=new PrismaService();await pg.$connect();
  if(await pg.user.count()||await pg.participant.count()||await pg.studioApplication.count())throw new Error('Disposable empty database required');
  const compiled=await Test.createTestingModule({controllers:[ParticipantsController],providers:[ParticipantsService,{provide:PrismaService,useValue:pg}]}).compile();
  app=compiled.createNestApplication();await app.init();
  for(const person of ['owner','other','unlinked','private']){
   await pg.participant.create({data:{id:person,firstName:'Иван',lastName:'Тест',...consent,...(person==='private'?{isPublic:false}:{})}});
   if(person!=='unlinked')await pg.user.create({data:{id:'user-'+person,email:person+'@example.invalid',passwordHash:'fixture',participantId:person}});
  }
  for(const n of [1,2,3,4,5,6,7,8,9,10]){
   await pg.studioApplication.create({data:{id:id(n),userId:n===8?'user-other':'user-owner',name:'Draft name '+n,nameKey:'fixture-'+n,
    profile:{private:'secret'},state:n===6?'PENDING':n===7?'DECLINED':'ACCEPTED',partnerId:n===6||n===7?null:studioId(n),resolvedAt:n===6?null:new Date()}});
  }
  await pg.studioApplication.create({data:{id:id(11),userId:'user-other',name:'Stale association',nameKey:'stale-association',profile:{},state:'ACCEPTED',partnerId:studioId(1),resolvedAt:new Date()}});
  await pg.siteSettings.upsert({where:{id:'default'},update:{navigation:nav,legal,partners},create:{id:'default',branding:{},homepage:{},stream:{},liveResults:{},navigation:nav,contacts:{},social:{},seo:{},legal,footer:{},registration:{},partners}});
 },30000);
 afterAll(async()=>{if(app)await app.close();else if(pg)await pg.$disconnect()});
 it('derives only multiple currently published, accepted owned studios',async()=>{
  const res=await read().expect(200);
  expect(res.body.ownedStudios).toEqual(links);
  expect(res.body).not.toHaveProperty('user');
  expect(JSON.stringify(res.body)).not.toContain('Draft name');
  const catalog=new StudioCatalogService(pg);
  for(const link of links){expect((await catalog.detail(link.id)).item).toMatchObject(link);expect(await catalog.owner(link.id)).toEqual({owner:{participantId:'owner',name:'Тест Иван',hasPhoto:false}})}
  for(const n of [3,4,5,6,7,9,10])expect(await catalog.owner(studioId(n))).toEqual({owner:null});
  expect((await read('other').expect(200)).body.ownedStudios).toEqual([{id:studioId(8),name:'Студия 8'}]);
  expect((await read('unlinked').expect(200)).body.ownedStudios).toEqual([]);
  await read('private').expect(404);
 });
 it('immediately reflects unpublishing, feature off, rejected state, inactive and reassigned accounts',async()=>{
  await pg.siteSettings.update({where:{id:'default'},data:{partners:[card(1,{hiddenByOwner:true}),...partners.slice(1)]}});
  expect((await read().expect(200)).body.ownedStudios).toEqual(links.slice(1));
  await pg.siteSettings.update({where:{id:'default'},data:{navigation:{featureControls:{usdPro:false}}}});
  expect((await read().expect(200)).body.ownedStudios).toEqual([]);
  await pg.siteSettings.update({where:{id:'default'},data:{navigation:nav,partners}});
  await pg.studioApplication.update({where:{id:id(2)},data:{state:'DECLINED',partnerId:null}});
  expect((await read().expect(200)).body.ownedStudios).toEqual(links.slice(0,1));
  await pg.user.update({where:{id:'user-owner'},data:{isActive:false}});
  expect((await read().expect(200)).body.ownedStudios).toEqual([]);
  await pg.user.update({where:{id:'user-owner'},data:{isActive:true,participantId:'unlinked'}});
  expect((await read().expect(200)).body.ownedStudios).toEqual([]);
  expect((await read('unlinked').expect(200)).body.ownedStudios).toEqual(links.slice(0,1));
 });
 it('uses the active canonical source, never the frozen legacy studio',async()=>{
  await pg.$transaction(async tx=>{
   await tx.$executeRaw`SELECT set_config('usd.studio_registry_cutover','studio-registry-v1-approved',true)`;
   const payload=JSON.stringify(card(1));
   await tx.$executeRaw`INSERT INTO "StudioRegistry"("studioId","applicationId",active,"activatedAt","legacySnapshot",payload)
    VALUES (${studioId(1)},${id(1)},true,now(),${payload}::jsonb,${payload}::jsonb)`;
  });
  expect((await read('unlinked').expect(200)).body.ownedStudios).toEqual(links.slice(0,1));
  expect(await new StudioCatalogService(pg).owner(studioId(1))).toEqual({owner:{participantId:'unlinked',name:'Тест Иван',hasPhoto:false}});
  await pg.studioRegistry.update({where:{studioId:studioId(1)},data:{payload:card(1,{hiddenByOwner:true})}});
  expect((await read('unlinked').expect(200)).body.ownedStudios).toEqual([]);
  const catalog=new StudioCatalogService(pg);
  expect((await catalog.detail(studioId(1))).item).toBeNull();
  expect(await catalog.owner(studioId(1))).toEqual({owner:null});
 });
});
