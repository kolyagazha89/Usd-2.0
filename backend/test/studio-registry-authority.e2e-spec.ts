import {ValidationPipe,type INestApplication} from '@nestjs/common';
import {Reflector} from '@nestjs/core';
import {JwtService} from '@nestjs/jwt';
import {Test} from '@nestjs/testing';
import request from 'supertest';
import {JwtAuthGuard} from '../src/auth/jwt-auth.guard';
import {RolesGuard} from '../src/auth/roles.guard';
import {Prisma} from '../src/generated/prisma/client';
import {MediaService} from '../src/media/media.service';
import {PrismaModule} from '../src/prisma/prisma.module';
import {PrismaService} from '../src/prisma/prisma.service';
import {SiteSettingsController} from '../src/site-settings/site-settings.controller';
import {SiteSettingsService} from '../src/site-settings/site-settings.service';
import {StudioApplicationsController} from '../src/site-settings/studio-applications.controller';
import {StudioApplicationsService} from '../src/site-settings/studio-applications.service';
import {StudioGalleryService} from '../src/site-settings/studio-gallery.service';
import {StudioDiscussionController} from '../src/site-settings/studio-discussion.controller';
import {StudioDiscussionService} from '../src/site-settings/studio-discussion.service';
import {StudioCatalogController} from '../src/site-settings/studio-catalog.controller';
import {StudioCatalogService} from '../src/site-settings/studio-catalog.service';
import {readStudioProfile} from '../src/site-settings/studio-profile';

const suite=process.env.USD_STUDIO_REGISTRY_TEST==='1'?describe:describe.skip;
suite('per-studio canonical authority on populated disposable PostgreSQL 18',()=>{
 const appId='a0000000-0000-4000-8000-000000000001',studioId='studio-'+appId;
 const secondApp='00000000-0000-4000-8000-000000000065',secondId='studio-'+secondApp;
 const work='e0000000-0000-4000-8000-000000000005',photo='b0000000-0000-4000-8000-000000000002',
  logo='d0000000-0000-4000-8000-000000000004',archive='c0000000-0000-4000-8000-000000000003',newWork='e0000000-0000-4000-8000-000000000099';
 const owner='qa-studio-owner',second='qa-owner-1',other='qa-studio-other',admin='qa-studio-admin';
 const cabinet='/studio-applications/me/cabinet',detail='/studios/public/'+studioId,publicPhoto='/studio-applications/public/'+studioId+'/photos/'+photo;
 const discussion='/studio-discussions/studios/'+studioId+'/works/project-1/discussion';
 const flag='USD_STUDIO_OWNER_VISIBILITY_ENABLED',prior=process.env[flag];
 let db:PrismaService,app:INestApplication;
 const tokens:Record<string,string>={};
 beforeAll(async()=>{
  const url=new URL(process.env.DATABASE_URL??'');
  if(!['postgres:','postgresql:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)||
   url.pathname!=='/usd_studio_catalog_test'||url.search||url.hash)throw new Error('Disposable loopback studio registry rehearsal required');
  process.env[flag]='true';
  const module=await Test.createTestingModule({imports:[PrismaModule],controllers:[StudioCatalogController,StudioApplicationsController,SiteSettingsController,StudioDiscussionController],
   providers:[StudioCatalogService,StudioApplicationsService,SiteSettingsService,StudioGalleryService,StudioDiscussionService,
    {provide:MediaService,useValue:{readStudioPhoto:async()=>Buffer.from('synthetic-studio-photo')}}]}).compile();
  db=module.get(PrismaService);app=module.createNestApplication();await db.$connect();
  if(await db.studioRegistry.count()!==261||await db.studioRegistry.count({where:{active:true}})!==0||await db.user.count()!==263)throw new Error('Run qa-studio-registry-upgrade.mjs first');
  const jwt=new JwtService({secret:'disposable-studio-registry-fixture'}),reflector=module.get(Reflector);
  app.useGlobalGuards(new JwtAuthGuard(jwt,reflector,db),new RolesGuard(reflector,db));
  app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));await app.init();
  for(const id of [owner,second,other,admin]){
   const fid='fixture-registry-'+id;
   await db.refreshSession.create({data:{familyId:fid,userId:id,expiresAt:new Date(Date.now()+900000),tokenHash:'fixture-'+id}});
   tokens[id]='Bearer '+jwt.sign({sub:id,fid},{issuer:process.env.JWT_ISSUER??'usd-2.0-api',audience:process.env.JWT_AUDIENCE??'usd-2.0-client',expiresIn:'15m'});
  }
 },40000);
 afterAll(async()=>{if(app)await app.close();if(prior===undefined)delete process.env[flag];else process.env[flag]=prior});
 async function legacy(){return (await db.siteSettings.findUniqueOrThrow({where:{id:'default'}})).partners as Prisma.JsonArray;}
 // This deliberate cutover helper exists only in the isolated test. There is
 // no API, production environment switch or automated activation in the PR.
 async function activate(id:string){
  return db.$transaction(async tx=>{
   await tx.$queryRaw`SELECT id FROM "SiteSettings" WHERE id='default' FOR UPDATE`;
   const raw=(await tx.siteSettings.findUniqueOrThrow({where:{id:'default'},select:{partners:true}})).partners as Prisma.JsonArray;
   const matches=raw.filter(value=>value&&typeof value==='object'&&!Array.isArray(value)&&(value as Prisma.JsonObject).id===id) as Prisma.JsonObject[];
   expect(matches).toHaveLength(1);expect(readStudioProfile(matches[0].studioProfile)).not.toBeNull();
   await tx.$queryRaw`SELECT set_config('usd.studio_registry_cutover','studio-registry-v1-approved',true)`;
   return tx.studioRegistry.update({where:{studioId:id},data:{active:true,activatedAt:new Date(),legacySnapshot:matches[0] as Prisma.InputJsonObject,payload:matches[0] as Prisma.InputJsonObject}});
  });
 }
 it('explicit isolated authority switch preserves exact pre-cutover revisions, photos, archive and existing route aliases; stale and unapproved cutover blocked',async()=>{
  const http=request(app.getHttpServer());
  const own=async(actor:string)=>(await http.get(cabinet).set('Authorization',tokens[actor]).expect(200)).body.items[0];
  const original=await own(owner),originalSecond=await own(second),partners=await legacy();
  await expect(db.studioRegistry.update({where:{studioId:idForTest()},data:{active:true,activatedAt:new Date()}})).rejects.toThrow();
  // Before activating, another old writer updates the source. Initial staged
  // snapshot must never win over the new canonical value.
  const changed=partners.map((row:any)=>row.id===studioId?{...row,description:'Новая legacy версия перед активацией'}:row);
  await db.siteSettings.update({where:{id:'default'},data:{partners:changed as Prisma.InputJsonArray}});
  await expect(db.$transaction(async tx=>{
   await tx.$queryRaw`SELECT set_config('usd.studio_registry_cutover','studio-registry-v1-approved',true)`;
   return tx.studioRegistry.update({where:{studioId},data:{active:true,activatedAt:new Date()}});
  })).rejects.toThrow();
  expect((await db.studioRegistry.findUniqueOrThrow({where:{studioId}})).active).toBe(false);
  const latest=await own(owner);expect(latest.description).toBe('Новая legacy версия перед активацией');
  const exact=await activate(studioId),exactSecond=await activate(secondId);
  expect(exact.payload).toEqual(changed.find((row:any)=>row.id===studioId));expect(exact.legacySnapshot).toEqual(exact.payload);
  expect(await own(owner)).toEqual(latest);expect(await own(second)).toEqual(originalSecond);
  expect(original.profile.works[0].id).toBe(work);expect(latest.archivedWorks).toEqual([{id:archive,title:'Архив не меняется'}]);
  expect(exactSecond.active).toBe(true);expect(await db.studioRegistry.count({where:{active:true}})).toBe(2);
  expect((await http.get(detail+'/works/project-1').expect(200)).body.item.studioProfile.works[0].id).toBe('project-1');
  await http.get(publicPhoto).expect(200);expect((await http.get(discussion).expect(200)).body).toMatchObject({likes:1,items:[{id:'old-comment',likes:1}]});
  expect((await http.get('/studios/public').expect(200)).body.total).toBe(264);
  expect(await legacy()).toEqual(changed);
 });
 function idForTest(){return studioId;}
 it('active owner writes serialize only per studio, not unrelated studios or the historical JSON; stale and foreign writes fail',async()=>{
  const http=request(app.getHttpServer());
  const own=async(actor:string)=>(await http.get(cabinet).set('Authorization',tokens[actor]).expect(200)).body.items[0];
  const patch=(actor:string,id:string,revision:string,description:string)=>http.patch(cabinet+'/'+id).set('Authorization',tokens[actor]).send({scope:'profile',revision,description,services:['DSP']});
  const primary=await own(owner),secondary=await own(second),raw=await legacy();
  let entered!:()=>void,release!:()=>void;
  const ready=new Promise<void>(r=>entered=r),hold=new Promise<void>(r=>release=r);
  const blocker=db.$transaction(async tx=>{await tx.$queryRaw`SELECT "studioId" FROM "StudioRegistry" WHERE "studioId"=${studioId} FOR UPDATE`;entered();await hold;},{timeout:10000});
  await ready;
  let primaryFinished=false;
  const first=patch(owner,studioId,primary.revision,'Первый владелец').then(result=>{primaryFinished=true;return result});
  let deadline:ReturnType<typeof setTimeout>|undefined;
  try{
   const independent=await Promise.race([patch(second,secondId,secondary.revision,'Второй владелец').then(result=>result.status),
    new Promise<number>(resolve=>{deadline=setTimeout(()=>resolve(0),3000);})]);
   expect(independent).toBe(200);expect(primaryFinished).toBe(false);
  }finally{clearTimeout(deadline);release();await blocker;}
  expect((await first).status).toBe(200);
  expect((await own(owner)).description).toBe('Первый владелец');expect((await own(second)).description).toBe('Второй владелец');
  expect(await legacy()).toEqual(raw);
  const fresh=await own(owner);const race=await Promise.all([patch(owner,studioId,fresh.revision,'Вкладка A'),patch(owner,studioId,fresh.revision,'Вкладка B')]);
  expect(race.map(r=>r.status).sort()).toEqual([200,409]);
  await patch(second,studioId,(await own(owner)).revision,'Чужая студия').expect(404);
  expect((await own(owner)).description).not.toBe('Чужая студия');
  await http.get(cabinet+'/'+studioId+'/photos/'+photo).set('Authorization',tokens[second]).expect(404);
  expect(await legacy()).toEqual(raw);
 });
 it('all active owner mutations and both public reader generations use the canonical row, keeping private archive and discussion identity',async()=>{
  const http=request(app.getHttpServer());
  const own=async()=>(await http.get(cabinet).set('Authorization',tokens[owner]).expect(200)).body.items[0];
  const patch=(path:string,data:object)=>http.patch(cabinet+'/'+studioId+path).set('Authorization',tokens[owner]).send(data).expect(200);
  const raw=await legacy();let current=await own();
  await patch('/logo',{revision:current.revision,logoPhotoId:null});
  await http.get('/studio-applications/public/'+studioId+'/photos/'+logo).expect(404);
  await patch('/logo',{revision:(await own()).revision,logoPhotoId:logo});
  await http.get('/studio-applications/public/'+studioId+'/photos/'+logo).expect(200);
  await patch('/visibility',{revision:(await own()).revision,hidden:true});
  expect((await http.get(detail).expect(200)).body.item).toBeNull();
  expect((await http.get('/site-settings/public?view=site').expect(200)).body.settings.partners.find((row:any)=>row.id===studioId)).toBeUndefined();
  await http.get(publicPhoto).expect(404);await http.get(discussion).expect(404);
  await http.get(cabinet+'/'+studioId+'/photos/'+photo).set('Authorization',tokens[owner]).expect(200);
  await patch('/visibility',{revision:(await own()).revision,hidden:false});
  expect((await http.get(detail).expect(200)).body.item).not.toBeNull();await http.get(discussion).expect(200);
  await patch('/works/'+newWork+'/document',{revision:(await own()).revision,mode:'create',title:'Новая статья реестра',url:'https://example.test/registry',blocks:[{kind:'paragraph',text:'Текст новой статьи'}]});
  expect((await http.get(detail+'/works/'+newWork).expect(200)).body.item.studioProfile.works[0].title).toBe('Новая статья реестра');
  await patch('/works/'+newWork+'/visibility',{revision:(await own()).revision,action:'withdraw'});
  expect((await own()).archivedWorks).toContainEqual({id:newWork,title:'Новая статья реестра'});
  expect((await http.get(detail+'/works/'+newWork).expect(200)).body.item).toBeNull();
  await patch('/works/'+newWork+'/visibility',{revision:(await own()).revision,action:'restore'});
  await patch('/works/order',{revision:(await own()).revision,workIds:[newWork,work]});
  current=await own();expect(current.profile.works.map((w:any)=>w.id)).toEqual([newWork,work]);
  const original=(await http.get(detail+'/works/project-1').expect(200)).body.item;
  expect(original.studioProfile.works[0]).toMatchObject({id:'project-1',title:'Историческая работа',photos:[{id:photo,caption:'Фронт'}]});
  expect((await http.get(discussion).expect(200)).body).toMatchObject({likes:1,items:[{id:'old-comment',likes:1}]});
  expect(await legacy()).toEqual(raw);
  expect((await db.studioRegistry.findUniqueOrThrow({where:{studioId}})).payload).toMatchObject({studioProfile:{works:[{id:newWork},{id:work,legacyKey:'project-1',rawUnknown:{mustSurvive:['legacy']}}]}});
 });
 it('legacy writer floor blocks replacement, duplicate, removal, active deletion and authority rollback, while normal editor moderation still works',async()=>{
  const http=request(app.getHttpServer());
  const raw=await legacy();const active=await db.studioRegistry.findUniqueOrThrow({where:{studioId}});
  const changed=raw.map((row:any)=>row.id===studioId?{...row,description:'Старый writer затирает'}:row);
  for(const unsafe of [changed,raw.filter((row:any)=>row.id!==studioId),[...raw,raw.find((row:any)=>row.id===studioId)!]])
   await expect(db.siteSettings.update({where:{id:'default'},data:{partners:unsafe as Prisma.InputJsonArray}})).rejects.toThrow();
  await expect(db.studioRegistry.update({where:{studioId},data:{active:false,activatedAt:null}})).rejects.toThrow();
  await expect(db.user.delete({where:{id:owner}})).rejects.toThrow();
  expect(await legacy()).toEqual(raw);expect((await db.studioRegistry.findUniqueOrThrow({where:{studioId}})).payload).toEqual(active.payload);
  // The >200 source fixture deliberately exercises the *dormant* legacy cap;
  // use a clean small synthetic subset for the existing CMS form contract.
  const small=raw.filter((row:any)=>[studioId,secondId,'general-sponsor'].includes(row.id));
  await db.siteSettings.update({where:{id:'default'},data:{partners:small as Prisma.InputJsonArray}});
  try{
   const settings=(await http.get('/site-settings').set('Authorization',tokens[admin]).expect(200)).body.settings;
   const effective=settings.partners.find((row:any)=>row.id===studioId);
   expect(effective.studioProfile.works[0].id).toBe(newWork);
   await http.patch('/site-settings').set('Authorization',tokens[admin]).send({_partnersRevision:settings._partnersRevision,
    partners:settings.partners.map((row:any)=>row.id===studioId?{...row,isPublished:false}:row)}).expect(200);
   expect((await http.get(detail).expect(200)).body.item).toBeNull();await http.get(discussion).expect(404);
   const legacySlot=(await legacy()).find((row:any)=>row.id===studioId);expect(legacySlot).toEqual(raw.find((row:any)=>row.id===studioId));
   const moderated=(await http.get('/site-settings').set('Authorization',tokens[admin]).expect(200)).body.settings;
   await http.patch('/site-settings').set('Authorization',tokens[admin]).send({_partnersRevision:moderated._partnersRevision,
    partners:moderated.partners.map((row:any)=>row.id===studioId?{...row,isPublished:true}:row)}).expect(200);
   expect((await http.get(detail).expect(200)).body.item).not.toBeNull();await http.get(discussion).expect(200);
  }finally{await db.siteSettings.update({where:{id:'default'},data:{partners:raw as Prisma.InputJsonArray}});}
  expect(await db.studioRegistry.count({where:{active:true}})).toBe(2);
  expect((await http.get('/studios/public').expect(200)).body.total).toBe(264);
  expect((await db.studioApplication.findUniqueOrThrow({where:{id:appId}})).profile).toMatchObject({studioWorkArchive:[{id:archive,title:'Архив не меняется'}]});
 });
});
