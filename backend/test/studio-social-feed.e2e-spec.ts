import {preparePopulatedStudioOwners,canonicalLegacyStudio,acceptedPublicFixtureCards,publicStudioFixtureLegal,openFixtureProfile,fixtureParticipantId} from './studio-public-owner-fixture';
import {ValidationPipe,type INestApplication} from '@nestjs/common';
import {Reflector} from '@nestjs/core';
import {JwtService} from '@nestjs/jwt';
import {Test} from '@nestjs/testing';
import request from 'supertest';
import {JwtAuthGuard} from '../src/auth/jwt-auth.guard';
import {RolesGuard} from '../src/auth/roles.guard';
import {Prisma} from '../src/generated/prisma/client';
import {PrismaModule} from '../src/prisma/prisma.module';
import {PrismaService} from '../src/prisma/prisma.service';
import {StudioSocialController} from '../src/site-settings/studio-social.controller';
import {StudioSocialService} from '../src/site-settings/studio-social.service';
import {StudioCatalogController} from '../src/site-settings/studio-catalog.controller';
import {StudioCatalogService} from '../src/site-settings/studio-catalog.service';
import {StudioApplicationsController} from '../src/site-settings/studio-applications.controller';
import {StudioApplicationsService} from '../src/site-settings/studio-applications.service';
import {StudioGalleryService} from '../src/site-settings/studio-gallery.service';
import {MediaService} from '../src/media/media.service';

const suite=process.env.USD_STUDIO_SOCIAL_TEST==='1'?describe:describe.skip;
suite('studio public and private feed on a populated disposable PG18',()=>{
 const studioId='studio-a0000000-0000-4000-8000-000000000001',workId='e0000000-0000-4000-8000-000000000005';
 const user='qa-studio-other',owner='qa-studio-owner',admin='qa-studio-admin';
 let db:PrismaService,app:INestApplication,tokens:Record<string,string>={},original:Prisma.JsonArray;
 const endpoint='/studio-social/feed',follow=(id:string)=>'/studio-social/studios/'+encodeURIComponent(id)+'/follow';
 const http=()=>request(app.getHttpServer());
 const auth=(id=user)=>tokens[id];
 beforeAll(async()=>{
  const url=new URL(process.env.DATABASE_URL??'');if(url.protocol!=='postgresql:'||!['localhost','127.0.0.1'].includes(url.hostname)||url.pathname!=='/usd_studio_catalog_test'||url.search||url.hash)throw Error('Disposable loopback studio DB required');
  const module=await Test.createTestingModule({imports:[PrismaModule],controllers:[StudioSocialController,StudioCatalogController,StudioApplicationsController],providers:[StudioSocialService,StudioCatalogService,StudioApplicationsService,StudioGalleryService,{provide:MediaService,useValue:{readStudioPhoto:async()=>Buffer.from('synthetic-studio-photo')}}]}).compile();
  db=module.get(PrismaService);app=module.createNestApplication();await db.$connect();
  const version=await db.$queryRaw<{n:string}[]>`SELECT current_setting('server_version_num') AS n`;
  if(!version[0].n.startsWith('18')||await db.user.count()!==263)throw Error('Populated PG18 fixture required');
  await preparePopulatedStudioOwners(db);
  original=(await db.siteSettings.findUniqueOrThrow({where:{id:'default'}})).partners as Prisma.JsonArray;
  // The populated migration fixture and studio owners use one current legal
  // document. Reuse the real historical commentator instead of changing the
  // document (which would correctly hide every owner's studio).
  expect(await openFixtureProfile(db,user)).toBe(fixtureParticipantId(user));
  const jwt=new JwtService({secret:'disposable-studio-social-fixture'}),reflector=module.get(Reflector);
  app.useGlobalGuards(new JwtAuthGuard(jwt,reflector,db),new RolesGuard(reflector,db));app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));await app.init();
  for(const id of [user,owner,admin]){
   const fid='fixture-social-'+id;
   await db.refreshSession.create({data:{familyId:fid,userId:id,expiresAt:new Date(Date.now()+900000),tokenHash:'fixture-social-'+id}});
   tokens[id]='Bearer '+jwt.sign({sub:id,fid},{issuer:process.env.JWT_ISSUER??'usd-2.0-api',audience:process.env.JWT_AUDIENCE??'usd-2.0-client',expiresIn:'15m'});
  }
 },40000);
 afterAll(async()=>{if(app)await app.close();});
 const read=async(q:Record<string,string>={})=>(await http().get(endpoint).query(q).expect(200)).body;
 const privateRead=async(q:Record<string,string>={})=>(await http().get(endpoint+'/me').query(q).set('Authorization',auth()).expect(200)).body;
 async function partners(transform:(rows:any[])=>any[]){
  const current=(await db.siteSettings.findUniqueOrThrow({where:{id:'default'}})).partners as any[];
  await db.siteSettings.update({where:{id:'default'},data:{partners:transform(current) as Prisma.InputJsonArray}});
 }
 it('backfill keeps stable historical aliases, canonical discussion counts, no date or private payload disclosure',async()=>{
  await http().get('/studio-social/status').expect(200,{enabled:true,protocol:1});
  const result=await read({city:'ТЮМЕНЬ',service:'настройка dsp',q:'историческая'});
  expect(result.items).toHaveLength(1);
  const card=result.items[0];
  expect(card).toMatchObject({studioId,workId,routeKey:'project-1',likes:1,commentCount:1,publishedAt:null,title:'Историческая работа'});
  expect(card).not.toHaveProperty('following');expect(card).not.toHaveProperty('liked');expect(card).not.toHaveProperty('topic');
  expect(JSON.stringify(card)).not.toContain('private-visibility-token');
  expect(JSON.stringify(card)).not.toContain('rawUnknown');expect(card).not.toHaveProperty('articleBlocks');
  expect((await read({service:'Установка'})).items.filter((x:any)=>x.workId===null)).toHaveLength(2);
  expect((await privateRead({q:'историческая'})).items[0]).toMatchObject({liked:true,following:false});
  await db.participant.update({where:{id:fixtureParticipantId(user)},data:{isPublic:false}});
  expect((await read({q:'историческая'})).items[0]).toMatchObject({likes:0,commentCount:0});
  expect((await privateRead({q:'историческая'})).items[0]).toMatchObject({likes:0,commentCount:0,liked:false});
  expect(await db.studioWorkReaction.count({where:{topic:studioId+':'+workId}})).toBe(1);
  expect(await db.studioWorkComment.count({where:{topic:studioId+':'+workId}})).toBe(1);
  await db.participant.update({where:{id:fixtureParticipantId(user)},data:{isPublic:true}});
  expect((await privateRead({q:'историческая'})).items[0]).toMatchObject({likes:1,commentCount:1,liked:true});
 });
 it('supports bounded keyset pagination, exact city/service and duplicate-free pages; blocks malformed filters',async()=>{
  const template=original.find((x:any)=>x.id===studioId) as any;
  const added=Array.from({length:61},(_,i)=>({...template,id:'studio-f2000000-0000-4000-8000-'+String(i).padStart(12,'0'),name:'Проверка ленты '+i,
    studioProfile:{...template.studioProfile,city:'Москва',services:['Сборка Ёлка DSP'],works:[{id:workId,title:'Тестовая публикация '+i,url:'https://example.test/work'}]}}));
  await acceptedPublicFixtureCards(db,added);await partners(rows=>[...rows,...added]);
  let next:string|null=null,seen=new Set<string>(),sizes:number[]=[];
  do{
   const p=await read({city:'москва',service:'сборка елка dsp',q:'публикация',...(next?{cursor:next}:{})});
   sizes.push(p.items.length);for(const row of p.items){expect(seen.has(row.studioId)).toBe(false);seen.add(row.studioId);}
   next=p.nextCursor;
   expect(sizes.length).toBeLessThan(5);
  }while(next);
  expect(sizes).toEqual([24,24,13]);expect(seen.size).toBe(61);
  await http().get(endpoint).query({cursor:'-1'}).expect(400);
  await http().get(endpoint).query({cursor:'9223372036854775808'}).expect(400);
  await http().get(endpoint).query({city:'x'.repeat(81)}).expect(400);
  await http().get(endpoint).query({following:'1'}).expect(403);
  await http().get(endpoint+'/me').expect(401);
 });
 it('idempotent private subscriptions; no identities; following filter does not leak another actor',async()=>{
  await http().put(follow(studioId)).expect(401);
  const first=await http().put(follow(studioId)).set('Authorization',auth()).expect(200);
  expect(first.body).toEqual({following:true,followers:1});
  await http().put(follow(studioId)).set('Authorization',auth()).expect(200,{following:true,followers:1});
  await http().get(follow(studioId)).set('Authorization',auth(owner)).expect(200,{following:false,followers:1});
  expect((await privateRead({following:'1'})).items.map((x:any)=>x.studioId)).toEqual([studioId]);
  expect((await privateRead({q:'историческая'})).items[0].following).toBe(true);
  await http().put(follow('does-not-exist')).set('Authorization',auth()).expect(404);
  await http().delete(follow(studioId)).set('Authorization',auth()).expect(200,{following:false,followers:0});
  await http().delete(follow(studioId)).set('Authorization',auth()).expect(200,{following:false,followers:0});
  expect((await privateRead({following:'1'})).items).toEqual([]);
 });
 it('rejects unowned historical IDs, preserves canonical subscription and encoded route defenses',async()=>{
  const legacyId='legacy-студия/Пермь %',longId='legacy-'+'x'.repeat(120),id='studio-f3000000-0000-4000-8000-000000000001',template=original.find((x:any)=>x.id===studioId) as any;
  const canonical={...template,id,name:'Исторический адрес студии',studioProfile:{...template.studioProfile,works:[{id:workId,title:'Работа по историческому адресу',url:'https://example.test/legacy'}]}};
  await acceptedPublicFixtureCards(db,[canonical]);await partners(rows=>[...rows,{...canonical,id:legacyId},canonical]);
  for(const manual of [legacyId,longId]){
   expect((await http().get('/studios/public/'+encodeURIComponent(manual)).expect(200)).body.item).toBeNull();
   await http().put(follow(manual)).set('Authorization',auth()).expect(404);
   await http().get(follow(manual)).set('Authorization',auth()).expect(404);
  }
  expect((await http().get('/studios/public/'+id).expect(200)).body.item.id).toBe(id);
  await http().put(follow(id)).set('Authorization',auth()).expect(200,{following:true,followers:1});
  await http().get(follow(id)).set('Authorization',auth()).expect(200,{following:true,followers:1});
  expect((await privateRead({following:'1',q:'историческому'})).items).toMatchObject([{studioId:id,workId}]);
  await http().get(follow(encodeURIComponent(legacyId))).set('Authorization',auth()).expect(404);
  for(const bad of ['x'.repeat(161),'invalid\u0000id','..'])await http().put(follow(bad)).set('Authorization',auth()).expect(404);
  await http().delete(follow(id)).set('Authorization',auth()).expect(200,{following:false,followers:0});
 });
 it('fails closed immediately on source hiding, ambiguous alias/profile and feature off, including private views',async()=>{
  await http().put(follow(studioId)).set('Authorization',auth()).expect(200);
  await partners(rows=>rows.map(row=>row.id===studioId?{...row,hiddenByOwner:true}:row));
  expect((await read({q:'историческая'})).items).toEqual([]);
  expect((await privateRead({following:'1'})).items).toEqual([]);
  await http().get(follow(studioId)).set('Authorization',auth()).expect(404);
  await http().put(follow(studioId)).set('Authorization',auth()).expect(404);
  await http().delete(follow('does-not-exist')).set('Authorization',auth()).expect(200,{following:false,followers:0});
  await partners(rows=>rows.map(row=>row.id===studioId?{...row,hiddenByOwner:false}:row));
  expect((await privateRead({following:'1'})).items[0].routeKey).toBe('project-1');
  const current=(await db.siteSettings.findUniqueOrThrow({where:{id:'default'}})).partners as any[];
  const row=current.find(x=>x.id===studioId);
  await partners(rows=>[...rows,{...row}]);
  expect((await read({q:'историческая'})).items).toEqual([]);
  await http().get(follow(studioId)).set('Authorization',auth()).expect(404);
  await partners(rows=>rows.slice(0,-1));
  await db.siteSettings.update({where:{id:'default'},data:{navigation:{featureControls:{usdPro:false}}}});
  await http().get('/studio-social/status').expect(200,{protocol:1,enabled:false});
  expect(await read()).toEqual({protocol:1,enabled:false,items:[],nextCursor:null});
  await http().get(follow(studioId)).set('Authorization',auth()).expect(404);
  await db.siteSettings.update({where:{id:'default'},data:{navigation:{featureControls:{usdPro:true}}}});
  await db.user.update({where:{id:user},data:{isActive:false}});
  const denied=await http().get(endpoint+'/me').set('Authorization',auth());expect([401,403]).toContain(denied.status);
  await db.user.update({where:{id:user},data:{isActive:true}});
 });
 it('registry cutover and owner archive/restore and alias reorder preserve follow and exact stable topic',async()=>{
  const current=(await db.siteSettings.findUniqueOrThrow({where:{id:'default'}})).partners as any[];
  const source=current.find(x=>x.id===studioId),seq=(await db.$queryRaw<{sequence:bigint}[]>`SELECT sequence FROM "StudioFeedWork" WHERE "studioId"=${studioId} AND identity=${'uuid:'+workId}`)[0].sequence;
  await db.$transaction(async tx=>{
   await tx.$queryRaw`SELECT id FROM "SiteSettings" WHERE id='default' FOR UPDATE`;
   await tx.$queryRaw`SELECT set_config('usd.studio_registry_cutover','studio-registry-v1-approved',true)`;
   await tx.studioRegistry.update({where:{studioId},data:{payload:source,legacySnapshot:source,activatedAt:new Date(),active:true}});
  });
  const distinct='c0000000-0000-4000-8000-000000000555',another={id:distinct,title:'Новая статья',url:'https://example.test/next'};
  await db.studioRegistry.update({where:{studioId},data:{payload:{...source,studioProfile:{...source.studioProfile,works:[another,...source.studioProfile.works]}}}});
  const retained=(await read({q:'историческая'})).items[0];expect(retained).toMatchObject({routeKey:'project-1',workId,likes:1,commentCount:1});
  await db.studioRegistry.update({where:{studioId},data:{payload:{...source,studioProfile:{...source.studioProfile,works:[another]}}}});
  expect((await read({q:'историческая'})).items).toEqual([]);
  expect((await privateRead({following:'1'})).items.map((i:any)=>i.workId)).toEqual([distinct]);
  await db.studioRegistry.update({where:{studioId},data:{payload:source}});
  expect((await privateRead({following:'1'})).items[0]).toMatchObject({routeKey:'project-1',workId,likes:1,commentCount:1});
  expect((await db.$queryRaw<{sequence:bigint}[]>`SELECT sequence FROM "StudioFeedWork" WHERE "studioId"=${studioId} AND identity=${'uuid:'+workId}`)[0].sequence).toBe(seq);
 });
 it('new independent studio admission, real cabinet work, private follows, archive and owner/editor hide/restore are reflected transactionally',async()=>{
  const flag='USD_STUDIO_CANONICAL_ADMISSION_ENABLED',visibleFlag='USD_STUDIO_OWNER_VISIBILITY_ENABLED';
  const before=process.env[flag],beforeVisible=process.env[visibleFlag];
  process.env[flag]='true';process.env[visibleFlag]='true';
  try{
   const legacyBefore=(await db.siteSettings.findUniqueOrThrow({where:{id:'default'}})).partners;
   const applied=(await http().post('/studio-applications/me').set('Authorization',auth(owner)).send({
    name:'Самостоятельная студия новый тест',city:'Казань',services:['Сборка DSP'],contactUrl:'https://example.test/standalone',
    description:'Отдельная карточка',acknowledged:true,
   }).expect(201)).body;
   const moderation=(await http().patch('/studio-applications/admin/'+applied.id).set('Authorization',auth(admin)).send({
    action:'ACCEPT',reason:'Тестовая приёмка отдельного реестра',
   }).expect(200)).body;
   const id=moderation.partnerId as string,newWork='c0000000-0000-4000-8000-000000005555';
   expect(id).toBe('studio-'+applied.id);
   const registry=await db.$queryRaw<{standalonePosition:number;active:boolean}[]>`SELECT "standalonePosition",active FROM "StudioRegistry" WHERE "studioId"=${id}`;
   expect(registry[0].active).toBe(true);expect(registry[0].standalonePosition).toBeGreaterThanOrEqual(1_000_000_000);
   const cabinet='/studio-applications/me/cabinet',scope=cabinet+'/'+id;
   const fresh=async()=>((await http().get(cabinet).set('Authorization',auth(owner)).expect(200)).body.items as any[]).find(x=>x.id===id);
   let current=await fresh();expect(current).toBeDefined();
   expect((await read({q:'Самостоятельная'})).items).toEqual([]);
   await http().patch(scope+'/works/'+newWork+'/document').set('Authorization',auth(owner)).send({mode:'create',revision:current.revision,
    title:'Независимая публикация Казань',url:'https://example.test/new',blocks:[{kind:'paragraph',text:'Текст самостоятельной студии'}]}).expect(200);
   const feed=async()=>(await read({city:'КАЗАНЬ',service:'сборка dsp',q:'независимая'})).items;
   expect(await feed()).toMatchObject([{studioId:id,workId:newWork,routeKey:newWork,title:'Независимая публикация Казань'}]);
   const seq=(await db.$queryRaw<{sequence:bigint}[]>`SELECT sequence FROM "StudioFeedWork" WHERE "studioId"=${id}`)[0].sequence;
   await http().put(follow(id)).set('Authorization',auth()).expect(200,{following:true,followers:1});
   expect((await privateRead({following:'1',city:'Казань'})).items).toMatchObject([{studioId:id,following:true}]);
   const visibility=async(hidden:boolean)=>{const revision=(await fresh()).revision;return http().patch(scope+'/visibility').set('Authorization',auth(owner)).send({hidden,revision}).expect(200);};
   await visibility(true);expect(await feed()).toEqual([]);
   expect((await privateRead({following:'1',city:'Казань'})).items).toEqual([]);
   await http().get(follow(id)).set('Authorization',auth()).expect(404);
   await visibility(false);expect(await feed()).toHaveLength(1);
   const archive=async(action:string)=>{const revision=(await fresh()).revision;return http().patch(scope+'/works/'+newWork+'/visibility').set('Authorization',auth(owner)).send({action,revision}).expect(200);};
   await archive('withdraw');expect(await feed()).toEqual([]);
   await archive('restore');expect(await feed()).toHaveLength(1);
   const edit=async(published:boolean)=>{
    const reg='/studio-applications/admin/registry/'+id;
    const editorial=(await http().get(reg).set('Authorization',auth(admin)).expect(200)).body;
    await http().patch(reg+'/visibility').set('Authorization',auth(admin)).send({isPublished:published,isActive:true,revision:editorial.revision}).expect(200);
   };
   await edit(false);expect(await feed()).toEqual([]);
   await edit(true);expect(await feed()).toHaveLength(1);
   expect((await db.$queryRaw<{sequence:bigint}[]>`SELECT sequence FROM "StudioFeedWork" WHERE "studioId"=${id}`)[0].sequence).toBe(seq);
   expect((await db.siteSettings.findUniqueOrThrow({where:{id:'default'}})).partners).toEqual(legacyBefore);
  }finally{
   if(before===undefined)delete process.env[flag];else process.env[flag]=before;
   if(beforeVisible===undefined)delete process.env[visibleFlag];else process.env[visibleFlag]=beforeVisible;
  }
 });
 it('scale-only isolated 1000 independent registry studios keyset iteration',async()=>{
  const t0=Date.now();
  await db.$transaction(async tx=>{
   await tx.$executeRaw`INSERT INTO "User"(id,email,"passwordHash",role,"updatedAt","emailVerifiedAt")
     SELECT 'qa-social-scale-'||n,'qa-social-scale-'||n||'@example.invalid','synthetic','PARTICIPANT'::"UserRole",now(),now() FROM generate_series(1,1000) n`;
   await tx.$executeRaw`INSERT INTO "Participant"(id,"firstName","lastName","isPublic","publicationConsent","publicationConsentAt","publicationConsentVersion","updatedAt")
     SELECT 'fixture-public-qa-social-scale-'||n,'Владелец','Тестовый',true,'{"identity":true}'::jsonb,now(),'publication-v1@legal-document-photoProfileConsent-owner-gate-fixture',now() FROM generate_series(1,1000) n`;
   await tx.$executeRaw`UPDATE "User" SET "participantId"='fixture-public-'||id WHERE id LIKE 'qa-social-scale-%'`;
   await tx.$executeRaw`INSERT INTO "StudioApplication"(id,"userId",name,"nameKey",profile,state,"partnerId","resolvedAt")
     SELECT id,'qa-social-scale-'||n,'Студия масштаб '||n,'scale-studio-'||n,
     jsonb_build_object('city','Тестоград','verifiedOn','2025-01-01','contactUrl','https://example.test/scale','services',jsonb_build_array('Сборка тестовая')),
     'ACCEPTED','studio-'||id,now() FROM (SELECT n,'e0000000-0000-4000-8000-'||lpad(to_hex(n),12,'0') id FROM generate_series(1,1000) n) f`;
   await tx.$queryRaw`SELECT id FROM "SiteSettings" WHERE id='default' FOR UPDATE`;
   await tx.$queryRaw`SELECT set_config('usd.studio_registry_cutover','studio-canonical-admission-v1-approved',true)`;
   await tx.$executeRaw`INSERT INTO "StudioRegistry"("studioId","applicationId",active,"activatedAt","legacySnapshot",payload,"standalonePosition")
     SELECT "partnerId",id,true,now(),'null'::jsonb,
       jsonb_build_object('id',"partnerId",'name',name,'tier','STUDIO','isPublished',true,'isActive',true,'studioPlacement','USD_PRO',
       'studioProfile',profile||jsonb_build_object('works',jsonb_build_array(jsonb_build_object('id','e0000000-0000-4000-8000-100000000000',
       'title','Масштаб публикация','url','https://example.test/work')))),
       nextval('"StudioRegistry_standalone_seq"') FROM "StudioApplication" WHERE "userId" LIKE 'qa-social-scale-%' ORDER BY id`;
  },{timeout:40000});
  const inserted=Date.now()-t0,t1=Date.now();
  let next:string|null=null,seen=new Set<string>(),pages=0;
  do{
   const p=await read({city:'Тестоград',service:'сборка тестовая',q:'масштаб публикация',...(next?{cursor:next}:{})});
   expect(p.items.length).toBeLessThanOrEqual(24);
   for(const row of p.items){expect(seen.has(row.studioId)).toBe(false);seen.add(row.studioId);}
   next=p.nextCursor;pages++;expect(pages).toBeLessThan(44);
  }while(next);
  expect(seen.size).toBe(1000);expect(pages).toBe(42);
  console.log('SCALE1000: canonical writes+projection',inserted,'ms; feed',pages,'HTTP pages in',Date.now()-t1,'ms');
 },60000);

});
