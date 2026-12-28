import {publicStudioFixtureLegal,openFixtureProfile} from './studio-public-owner-fixture';
import {ValidationPipe,type INestApplication} from '@nestjs/common';
import {Reflector} from '@nestjs/core';
import {JwtService} from '@nestjs/jwt';
import {Test} from '@nestjs/testing';
import request from 'supertest';
import {JwtAuthGuard} from '../src/auth/jwt-auth.guard';
import {RolesGuard} from '../src/auth/roles.guard';
import {PrismaModule} from '../src/prisma/prisma.module';
import {PrismaService} from '../src/prisma/prisma.service';
import {StudioApplicationsController} from '../src/site-settings/studio-applications.controller';
import {StudioApplicationsService} from '../src/site-settings/studio-applications.service';
import {StudioGalleryService} from '../src/site-settings/studio-gallery.service';
import {publicPartner} from '../src/site-settings/studio-placement';

const suite=process.env.USD_STUDIO_ORDER_TEST==='1'?describe:describe.skip;
suite('cabinet work order on isolated PostgreSQL 18',()=>{
 const appId='a0000000-0000-4000-8000-000000000001',studioId='studio-'+appId;
 const publishedId='b0000000-0000-4000-8000-000000000002',archiveId='c0000000-0000-4000-8000-000000000003';
 const owner='studio-order-owner',stranger='studio-order-stranger',admin='studio-order-admin';
 const cabinet='/studio-applications/me/cabinet';
 const endpoint=cabinet+'/'+studioId+'/works/order';
 const published={id:publishedId,articleFormat:2,title:'Кейс настройки',url:'https://example.test/work',
  articleBlocks:[{kind:'paragraph',text:'Исходный текст',runs:[{text:'Исходный текст',bold:true}]}],
  publishedAt:'2026-01-19T13:00:00Z',updatedAt:'2026-02-01T10:00:00Z'};
 const legacy={title:'Прежняя работа',url:'https://example.test/legacy',unknownData:['keep']};
 const archives={studioWorkArchive:[{...published,id:archiveId.toUpperCase(),title:'Архив',legacyKey:'project-8'}],studioWorkUploads:[]};
 const partners=[{id:studioId,name:'Тестовая мастерская',tier:'STUDIO',isActive:true,isPublished:true,
  studioProfile:{city:'Тюмень',services:['DSP'],verifiedOn:'2025-01-01',contactUrl:'https://example.test/contact',works:[legacy,published]}},
  {id:'other-fixture',name:'Другая карточка',tier:'TEAM'}];
 const jwt=new JwtService({secret:'disposable-studio-order-fixture-signing-key'});
 const tokens:Record<string,string>={};
 let app:INestApplication;
 let db:PrismaService;
 beforeAll(async()=>{
  const url=new URL(process.env.DATABASE_URL??'');
  if(!['postgres:','postgresql:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)||
   url.pathname!=='/usd_studio_order_test'||url.search||url.hash)throw new Error('Empty loopback usd_studio_order_test database required');
  const mod=await Test.createTestingModule({imports:[PrismaModule],controllers:[StudioApplicationsController],providers:[
   StudioApplicationsService,{provide:StudioGalleryService,useValue:{}},
  ]}).compile();
  db=mod.get(PrismaService);app=mod.createNestApplication();
  app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));
  const reflector=mod.get(Reflector);
  app.useGlobalGuards(new JwtAuthGuard(jwt,reflector,db),new RolesGuard(reflector,db));
  await db.$connect();
  const [version]=await db.$queryRaw<{number:string}[]>`SELECT current_setting('server_version_num') AS number`;
  if(Number(version.number)<180000||Number(version.number)>=190000||await db.user.count()||await db.studioApplication.count())
   throw new Error('An empty PostgreSQL 18 fixture is required');
  await app.init();
  const flags={featureControls:{usdPro:true}};
  await db.siteSettings.upsert({where:{id:'default'},update:{navigation:flags,partners,legal:publicStudioFixtureLegal},create:{
   id:'default',branding:{},homepage:{},stream:{},liveResults:{},navigation:flags,contacts:{},social:{},seo:{},legal:publicStudioFixtureLegal,footer:{},registration:{},partners,
  }});
  const judge=await db.role.create({data:{key:'order-judge',name:'Fixture judge',permissions:{stages:['view']}}});
  for(const id of [owner,stranger,admin]){
   await db.user.create({data:{id,email:id+'@example.invalid',role:id===admin?'ADMIN':'PARTICIPANT',passwordHash:'fixture',
    emailVerifiedAt:new Date(),customRoleId:id===owner?judge.id:null}});
   if(id!==admin)await openFixtureProfile(db,id);
   const fid='order-family-'+id;
   await db.refreshSession.create({data:{familyId:fid,userId:id,tokenHash:'fixture-'+id,expiresAt:new Date(Date.now()+600000)}});
   tokens[id]='Bearer '+jwt.sign({sub:id,fid},{issuer:process.env.JWT_ISSUER??'usd-2.0-api',
    audience:process.env.JWT_AUDIENCE??'usd-2.0-client',expiresIn:'10m'});
  }
  await db.studioApplication.create({data:{id:appId,userId:owner,name:partners[0].name,nameKey:'fixture-unique-name',
   state:'ACCEPTED',partnerId:studioId,profile:archives,resolvedAt:new Date()}});
 },30000);
 afterAll(async()=>{if(app)await app.close();});
 it('permutes the article and legacy independently without changing raw data, links, ownership or the archive',async()=>{
  const http=request(app.getHttpServer());
  const first=(await http.get(cabinet).set('Authorization',tokens[owner]).expect(200)).body.items[0];
  expect(first.canOrderStudioWorks).toBe(true);
  const old=first.profile.works[0].id;
  const order={revision:first.revision,workIds:[publishedId,old]};
  const submit=(actor:string,body:unknown=order)=>http.patch(endpoint).set('Authorization',tokens[actor]).send(body);
  await http.patch(endpoint).send(order).expect(401);
  await submit(stranger).expect(404);
  await submit(admin).expect(404);
  await submit(owner,{...order,articleBlocks:[]}).expect(400);
  await submit(owner,{...order,workIds:['project-1',publishedId]}).expect(400);
  for(const workIds of [[old],[old,old],[archiveId,publishedId]])await submit(owner,{...order,workIds}).expect(409);
  await db.siteSettings.update({where:{id:'default'},data:{navigation:{featureControls:{usdPro:false}}}});
  await submit(owner).expect(404);
  await db.siteSettings.update({where:{id:'default'},data:{navigation:{featureControls:{usdPro:true}}}});
  const before=await db.siteSettings.findUniqueOrThrow({where:{id:'default'}});
  await submit(owner,{...order,workIds:[old,publishedId]}).expect(200);
  expect((await db.siteSettings.findUniqueOrThrow({where:{id:'default'}})).updatedAt).toEqual(before.updatedAt);
  const responses=await Promise.all([submit(owner),submit(owner)]);
  expect(responses.map(res=>res.status).sort()).toEqual([200,409]);
  const success=responses.find(res=>res.status===200)!;
  expect(success.headers['cache-control']).toBe('private, no-store');
  expect(success.body.revision).not.toBe(first.revision);
  expect(success.body.profile.works.map((work:{id:string})=>work.id)).toEqual(order.workIds);
  const saved=(await db.siteSettings.findUniqueOrThrow({where:{id:'default'}})).partners as Record<string,unknown>[];
  expect(saved[0]).toEqual({...partners[0],studioProfile:{...partners[0].studioProfile,works:[published,{...legacy,id:old,legacyKey:'project-1'}]}});
  expect(saved[1]).toEqual(partners[1]);
  expect(publicPartner(saved[0],true)!.studioProfile!.works!.map(work=>[work.id,work.title]))
   .toEqual([[publishedId,published.title],['project-1',legacy.title]]);
  expect((await db.studioApplication.findUniqueOrThrow({where:{id:appId}})).profile).toEqual(archives);
 });
 it('serializes competing studio visibility and portfolio order writes on the same revision',async()=>{
  const flag='USD_STUDIO_OWNER_VISIBILITY_ENABLED',prior=process.env[flag];
  process.env[flag]='true';
  try{
   const http=request(app.getHttpServer()),ownerAuth=tokens[owner];
   const read=async()=>(await http.get(cabinet).set('Authorization',ownerAuth).expect(200)).body.items[0];
   const first=await read(),workIds=first.profile.works.map((work:{id:string})=>work.id).reverse();
   const hide=(revision:string,hidden:boolean)=>http.patch(cabinet+'/'+studioId+'/visibility').set('Authorization',ownerAuth).send({revision,hidden});
   const order=(revision:string)=>http.patch(endpoint).set('Authorization',ownerAuth).send({revision,workIds});
   const [hidden,ordered]=await Promise.all([hide(first.revision,true),order(first.revision)]);
   expect([hidden.status,ordered.status].sort()).toEqual([200,409]);
   const intermediate=await read();
   if(hidden.status===409)await hide(intermediate.revision,true).expect(200);
   else await order(intermediate.revision).expect(200);
   const privateSnapshot=await read();
   expect(privateSnapshot).toMatchObject({ownerHidden:true,ownerVisibilityVersion:1,canOrderStudioWorks:true,canManageStudioVisibility:true});
   expect(privateSnapshot.profile.works.map((work:{id:string})=>work.id)).toEqual(workIds);
   const hiddenRow=((await db.siteSettings.findUniqueOrThrow({where:{id:'default'}})).partners as Record<string,unknown>[])[0];
   expect(publicPartner(hiddenRow,true)).toBeNull();
   await hide(privateSnapshot.revision,false).expect(200);
   const visible=await read();
   expect(visible).toMatchObject({ownerHidden:false,ownerVisibilityVersion:2});
   expect(visible.profile.works.map((work:{id:string})=>work.id)).toEqual(workIds);
   expect((await db.studioApplication.findUniqueOrThrow({where:{id:appId}})).profile).toEqual(archives);
  }finally{if(prior===undefined)delete process.env[flag];else process.env[flag]=prior;}
 });
 it('reserves the archived work identity across both legacy portfolio writers and the article editor',async()=>{
  const http=request(app.getHttpServer()),auth=tokens[owner];
  const before=(await http.get(cabinet).set('Authorization',auth).expect(200)).body.items[0];
  expect(before.archivedWorks).toContainEqual({id:archiveId,title:'Архив'});
  const fields={revision:before.revision,services:before.profile.services,description:before.description,
   works:[...before.profile.works,{id:archiveId,title:'Новая работа',url:'https://example.test/another'}]};
  for(const scope of [undefined,'portfolio'])
   await http.patch(cabinet+'/'+studioId).set('Authorization',auth).send({...fields,scope}).expect(409).expect(r=>expect(r.body.message).toMatch(/в архиве/));
  await http.patch(cabinet+'/'+studioId+'/works/'+archiveId.toUpperCase()+'/document').set('Authorization',auth)
   .send({revision:before.revision,mode:'create',title:'Новая работа',url:'https://example.test/another',
    blocks:[{kind:'paragraph',text:'Отдельная работа'}]}).expect(409);
  expect((await http.get(cabinet).set('Authorization',auth).expect(200)).body.items[0]).toEqual(before);
 });
 it('a cabinet read interleaved with an archive commit never loses the work or shows it twice',async()=>{
  const actor={sub:owner,role:'PARTICIPANT'} as const;
  const service=app.get(StudioApplicationsService);
  const before=(await service.cabinet(actor)).items[0];
  const move=()=>service.saveDocument(actor,studioId,publishedId,{action:'withdraw',revision:before.revision});
  // Put the commit precisely between the accepted-application read and the
  // public row read. Both writer and reader use real independent connections.
  let commits=0;
  const instrumented=db.$extends({query:{studioApplication:{async findMany({args,query}){
   const rows=await query(args);
   if(++commits===1)await move();
   return rows;
  }}}});
  const reader=new StudioApplicationsService(instrumented as unknown as PrismaService);
  const overlap=(await reader.cabinet(actor)).items[0];
  expect(commits).toBe(1);
  const after=(await service.cabinet(actor)).items[0];
  expect(overlap).toEqual(before);
  expect(after.profile.works!.some(w=>w.id===publishedId)).toBe(false);
  expect(after.archivedWorks).toContainEqual({id:publishedId,title:published.title});
 });

});
