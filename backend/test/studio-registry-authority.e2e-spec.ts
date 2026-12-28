import {preparePopulatedStudioOwners,canonicalLegacyStudio,acceptedPublicFixtureCards,publicStudioFixtureLegal,openFixtureProfile,fixtureParticipantId} from './studio-public-owner-fixture';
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
 const owner='qa-studio-owner',second='qa-owner-1',other='qa-studio-other',admin='qa-studio-admin',mixedOwner='qa-owner-2';
 const cabinet='/studio-applications/me/cabinet',detail='/studios/public/'+studioId,publicPhoto='/studio-applications/public/'+studioId+'/photos/'+photo;
 const discussion='/studio-discussions/studios/'+studioId+'/works/project-1/discussion';
 const flag='USD_STUDIO_OWNER_VISIBILITY_ENABLED',prior=process.env[flag];
 const admissionFlag='USD_STUDIO_CANONICAL_ADMISSION_ENABLED',priorAdmission=process.env[admissionFlag];
 let db:PrismaService,app:INestApplication;
 const tokens:Record<string,string>={};
 beforeAll(async()=>{
  const url=new URL(process.env.DATABASE_URL??'');
  if(!['postgres:','postgresql:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)||
   url.pathname!=='/usd_studio_catalog_test'||url.search||url.hash)throw new Error('Disposable loopback studio registry rehearsal required');
  process.env[flag]='true';delete process.env[admissionFlag];
  const module=await Test.createTestingModule({imports:[PrismaModule],controllers:[StudioCatalogController,StudioApplicationsController,SiteSettingsController,StudioDiscussionController],
   providers:[StudioCatalogService,StudioApplicationsService,SiteSettingsService,StudioGalleryService,StudioDiscussionService,
    {provide:MediaService,useValue:{readStudioPhoto:async()=>Buffer.from('synthetic-studio-photo'),writeStudioPhoto:async()=>{}}}]}).compile();
  db=module.get(PrismaService);app=module.createNestApplication();await db.$connect();
  if(await db.studioRegistry.count()!==261||await db.studioRegistry.count({where:{active:true}})!==0||await db.user.count()!==263)throw new Error('Run qa-studio-registry-upgrade.mjs first');
  await preparePopulatedStudioOwners(db);
  const jwt=new JwtService({secret:'disposable-studio-registry-fixture'}),reflector=module.get(Reflector);
  app.useGlobalGuards(new JwtAuthGuard(jwt,reflector,db),new RolesGuard(reflector,db));
  app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));await app.init();
  for(const id of [owner,second,other,admin,mixedOwner]){
   const fid='fixture-registry-'+id;
   await db.refreshSession.create({data:{familyId:fid,userId:id,expiresAt:new Date(Date.now()+900000),tokenHash:'fixture-'+id}});
   tokens[id]='Bearer '+jwt.sign({sub:id,fid},{issuer:process.env.JWT_ISSUER??'usd-2.0-api',audience:process.env.JWT_AUDIENCE??'usd-2.0-client',expiresIn:'15m'});
  }
 },40000);
 afterAll(async()=>{if(app)await app.close();if(prior===undefined)delete process.env[flag];else process.env[flag]=prior;if(priorAdmission===undefined)delete process.env[admissionFlag];else process.env[admissionFlag]=priorAdmission});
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
  const ownerPath=(id:string)=>'/studio-applications/admin/owner/'+encodeURIComponent(id);
  await http.get(ownerPath(studioId)).expect(401);
  await http.get(ownerPath(studioId)).set('Authorization',tokens[other]).expect(403);
  const adminOwner=async(id:string)=>(await http.get(ownerPath(id)).set('Authorization',tokens[admin]).expect(200).expect('Cache-Control','private, no-store')).body;
  const person=await db.user.findUniqueOrThrow({where:{id:owner},select:{participantId:true}});
  expect(await adminOwner(studioId)).toEqual({studioId,owner:{participantId:person.participantId,name:'Тестовый Участник',hasPhoto:false,accountActive:true,publicProfile:true}});
  expect(await adminOwner('manual-both')).toEqual({studioId:'manual-both',owner:null});
  await http.get(ownerPath('nonexistent-studio')).set('Authorization',tokens[admin]).expect(404);
  await db.participant.update({where:{id:person.participantId!},data:{isPublic:false}});
  try{expect(await adminOwner(studioId)).toMatchObject({studioId,owner:{participantId:person.participantId,publicProfile:false}})}
  finally{await db.participant.update({where:{id:person.participantId!},data:{isPublic:true}});}
  await db.user.update({where:{id:owner},data:{participantId:null}});
  try{expect(await adminOwner(studioId)).toMatchObject({studioId,owner:{participantId:null,hasPhoto:false,publicProfile:false}})}
  finally{await db.user.update({where:{id:owner},data:{participantId:person.participantId}});}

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
  expect(await adminOwner(studioId)).toMatchObject({studioId,owner:{participantId:person.participantId,publicProfile:true}});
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
 // The large legacy source is already over the original 200-partner ceiling.
 // Exercise the new admission and authorization via actual guarded HTTP routes,
 // not a fixture-only manual registry INSERT or direct activation flag in SQL.
 it('admits canonical-only studios beyond 200, keeps a mixed cabinet intact and atomically rejects duplicate admissions',async()=>{
  const http=request(app.getHttpServer()),base='/studio-applications',registry=base+'/admin/registry';
  const raw=await legacy();expect(raw.length).toBeGreaterThan(200);
  const initialLegacy=(await http.get(cabinet).set('Authorization',tokens[mixedOwner]).expect(200)).body.items;
  expect(initialLegacy).toHaveLength(1);
  const dormant=await db.studioRegistry.findUniqueOrThrow({where:{studioId:initialLegacy[0].id}});expect(dormant.active).toBe(false);
  const initialTotal=(await http.get('/studios/public').expect(200)).body.total;
  const application={name:'Новая студия QA 26',city:'Москва',services:['DSP'],contactUrl:'https://example.test/qa-studio26',description:'Новая независимая запись',acknowledged:true};
  const submit=async(actor:string,name=application.name)=>(await http.post(base+'/me').set('Authorization',tokens[actor]).send({...application,name}).expect(201)).body;
  const decide=(id:string)=>http.patch(base+'/admin/'+id).set('Authorization',tokens[admin]).send({action:'ACCEPT',reason:'Изолированная QA-проверка'});
  const pending=await submit(mixedOwner),id='studio-'+pending.id;
  await http.get(registry.replace('/registry','/owner/')+id).set('Authorization',tokens[admin]).expect(404);

  // Before the separately approved rollout, the legacy admission path is still bounded.
  await decide(pending.id).expect(409);
  expect((await db.studioApplication.findUniqueOrThrow({where:{id:pending.id}})).state).toBe('PENDING');
  process.env[admissionFlag]='true';
  try{
   await http.patch(base+'/admin/'+pending.id).set('Authorization',tokens[other]).send({action:'ACCEPT',reason:'Чужая роль'}).expect(403);
   expect((await decide(pending.id).expect(200)).body).toMatchObject({state:'ACCEPTED',partnerId:id});
   const standaloneOwner=await db.user.findUniqueOrThrow({where:{id:mixedOwner},select:{participantId:true}});
   expect((await http.get(registry.replace('/registry','/owner/')+id).set('Authorization',tokens[admin]).expect(200)).body).toMatchObject({studioId:id,owner:{participantId:standaloneOwner.participantId,publicProfile:true}});

   const own=(await http.get(cabinet).set('Authorization',tokens[mixedOwner]).expect(200)).body.items;
   expect(own.map((item:any)=>item.id).sort()).toEqual([id,initialLegacy[0].id].sort());
   expect(own.find((item:any)=>item.id===initialLegacy[0].id)).toEqual(initialLegacy[0]);
   expect((await http.get(cabinet).set('Authorization',tokens[other]).expect(200)).body.items.some((item:any)=>item.id===id)).toBe(false);
   const canonical=await db.studioRegistry.findUniqueOrThrow({where:{studioId:id}});
   expect(canonical.active).toBe(true);expect(canonical.legacySnapshot).toBeNull();
   expect(canonical.standalonePosition).toBeGreaterThanOrEqual(1_000_000_000);
   expect(await legacy()).toEqual(raw);
   expect((await http.get('/studios/public').expect(200)).body.total).toBe(initialTotal+1);
   expect((await http.get('/studios/public').query({q:'Новая студия QA 26',city:'Москва'}).expect(200)).body.items.map((row:any)=>row.id)).toEqual([id]);
   expect((await http.get('/studios/public/'+id).expect(200)).body.item.id).toBe(id);
   await http.get(registry).set('Authorization',tokens[other]).expect(403);
   expect((await http.get(registry).set('Authorization',tokens[admin]).expect(200)).body).toMatchObject({enabled:true,items:[{id,name:application.name}]});
   const adminSettings=(await http.get('/site-settings').set('Authorization',tokens[admin]).expect(200)).body.settings;
   expect(adminSettings.partners.some((row:any)=>row.id===id)).toBe(false);
   await http.patch('/site-settings').set('Authorization',tokens[admin]).send({contacts:{...adminSettings.contacts,telegram:'https://example.test/qa-contact'}}).expect(200);
   // The unrelated settings save must not copy independent studios into partners.
   expect(await legacy()).toEqual(raw);
   expect((await db.studioRegistry.findUniqueOrThrow({where:{studioId:id}})).payload).toEqual(canonical.payload);
   const duplicate=await submit(other,application.name.toLowerCase());await decide(duplicate.id).expect(409);
   expect((await db.studioApplication.findUniqueOrThrow({where:{id:duplicate.id}})).state).toBe('PENDING');
   const a=await submit(mixedOwner,'Конкурентная студия 26'),b=await submit(other,'Конкурентная студия 26');
   const decisions=await Promise.all([decide(a.id),decide(b.id)]);
   expect(decisions.map(result=>result.status).sort()).toEqual([200,409]);
   expect(await db.studioRegistry.count({where:{applicationId:{in:[a.id,b.id]},active:true}})).toBe(1);
   expect(await legacy()).toEqual(raw);
   // Old binaries cannot inject a second legacy copy or delete a canonical owner.
   await expect(db.siteSettings.update({where:{id:'default'},data:{partners:[...raw,canonical.payload] as Prisma.InputJsonArray}})).rejects.toThrow();
   const oldAdmission={...(canonical.payload as Prisma.JsonObject),id:'studio-'+duplicate.id,name:'Old binary attempt'};
   await expect(db.siteSettings.update({where:{id:'default'},data:{partners:[...raw,oldAdmission] as Prisma.InputJsonArray}})).rejects.toThrow();
   await expect(db.studioRegistry.update({where:{studioId:id},data:{active:false,activatedAt:null}})).rejects.toThrow();
   await expect(db.studioApplication.delete({where:{id:pending.id}})).rejects.toThrow();
   await expect(db.user.delete({where:{id:mixedOwner}})).rejects.toThrow();
   expect((await db.studioRegistry.findUniqueOrThrow({where:{studioId:id}})).payload).toEqual(canonical.payload);
   expect((await http.get(detail+'/works/project-1').expect(200)).body.item.studioProfile.works[0].id).toBe('project-1');
   expect((await http.get(discussion).expect(200)).body).toMatchObject({likes:1,items:[{id:'old-comment',likes:1}]});
  }finally{delete process.env[admissionFlag];}
  // A rollback of the admission flag freezes new admissions, not existing rows.
  const later=await submit(mixedOwner,'Следующая заявка 26');await decide(later.id).expect(409);
  expect((await http.get(registry).set('Authorization',tokens[admin]).expect(200)).body.enabled).toBe(true);
  expect((await http.get('/studios/public/'+id).expect(200)).body.item.id).toBe(id);
 });
 it('canonical-only owner and editorial revisions, photo ACL and discussion persist after admission freeze',async()=>{
  const http=request(app.getHttpServer()),base='/studio-applications',registry=base+'/admin/registry';
  const accepted=await db.studioApplication.findFirstOrThrow({where:{userId:mixedOwner,name:'Новая студия QA 26',state:'ACCEPTED'}}),id=accepted.partnerId!;
  const own=async()=>(await http.get(cabinet).set('Authorization',tokens[mixedOwner]).expect(200)).body.items.find((row:any)=>row.id===id);
  const patch=(suffix:string,body:object,actor:string=mixedOwner)=>http.patch(cabinet+'/'+id+suffix).set('Authorization',tokens[actor]).send(body);
  const sourceBefore=await legacy(),first=await own();expect(first).toBeDefined();
  expect(process.env[admissionFlag]).toBeUndefined();
  await patch('',{description:'Старая вкладка без ревизии',services:['DSP'],works:[]}).expect(409);
  expect(await own()).toEqual(first);
  await patch('',{scope:'profile',revision:first.revision,description:'Профиль обновлён',services:['DSP']}).expect(200);
  await patch('',{scope:'profile',revision:first.revision,description:'Старая вкладка после записи',services:['DSP']}).expect(409);
  await patch('',{scope:'profile',revision:(await own()).revision,description:'Чужой профиль',services:['DSP']},other).expect(404);
  const asset=(await http.post(cabinet+'/'+id+'/photos').set('Authorization',tokens[mixedOwner])
   .attach('file',Buffer.from('synthetic-content'),{filename:'qa.png',contentType:'image/png'}).expect(201)).body.id;
  const photoUrl=base+'/public/'+id+'/photos/'+asset,ownerPhoto=cabinet+'/'+id+'/photos/'+asset;
  await http.get(photoUrl).expect(404);await http.get(ownerPhoto).set('Authorization',tokens[other]).expect(404);
  await http.get(ownerPhoto).set('Authorization',tokens[mixedOwner]).expect(200);
  const project='e0000000-0000-4000-8000-000000000066',workPath='/studios/public/'+id+'/works/'+project;
  const workDiscussion='/studio-discussions/studios/'+id+'/works/'+project;
  await patch('/works/'+project+'/document',{revision:(await own()).revision,mode:'create',title:'Независимая работа',blocks:[{kind:'image',assetId:asset,caption:'QA',alt:'',cover:true}]}).expect(200);
  await http.get(photoUrl).expect(200);expect((await http.get(workPath).expect(200)).body.item.studioProfile.works[0].id).toBe(project);
  // The actual historical commentator is initially public. Closing their
  // profile must deny a new comment without inventing a second identity.
  const commenter=await db.user.findUniqueOrThrow({where:{id:other},select:{participantId:true}});
  expect(commenter.participantId).toBe('fixture-public-'+other);
  await db.participant.update({where:{id:commenter.participantId!},data:{isPublic:false}});
  try{
   await http.post(workDiscussion+'/comments').set('Authorization',tokens[other]).send({requestKey:'d0000000-0000-4000-8000-000000000098',body:'Закрытый профиль'}).expect(403);
  }finally{await db.participant.update({where:{id:commenter.participantId!},data:{isPublic:true}});}
  const added=(await http.post(workDiscussion+'/comments').set('Authorization',tokens[other]).send({requestKey:'d0000000-0000-4000-8000-000000000099',body:'Новый комментарий'}).expect(201)).body;
  await http.put(workDiscussion+'/reaction').set('Authorization',tokens[other]).expect(200);
  const topic=id+':'+project;
  expect(await db.studioWorkComment.findUniqueOrThrow({where:{id:added.id},select:{topic:true}})).toEqual({topic});
  const editorialUrl=registry+'/'+id+'/visibility';
  const editorial=async()=>(await http.get(registry+'/'+id).set('Authorization',tokens[admin]).expect(200)).body;
  const editEditorial=async(actor:string,isPublished:boolean,expected:number)=>{const revision=(await editorial()).revision;return http.patch(editorialUrl).set('Authorization',tokens[actor]).send({revision,isPublished,isActive:true}).expect(expected);};
  const ed=await editorial();expect(ed.isPublished).toBe(true);
  await patch('/visibility',{revision:(await own()).revision,hidden:true}).expect(200);
  expect((await http.get('/studios/public/'+id).expect(200)).body.item).toBeNull();
  expect((await http.get(workPath).expect(200)).body.item).toBeNull();
  await http.get(photoUrl).expect(404);await http.get(workDiscussion+'/discussion').expect(404);
  await http.put(workDiscussion+'/reaction').set('Authorization',tokens[other]).expect(404);
  expect(await db.studioWorkReaction.count({where:{topic}})).toBe(1);
  await http.get(ownerPhoto).set('Authorization',tokens[mixedOwner]).expect(200);
  await http.patch(editorialUrl).set('Authorization',tokens[admin]).send({revision:ed.revision,isPublished:false,isActive:true}).expect(409);
  await editEditorial(other,false,403);
  await editEditorial(admin,false,200);
  await patch('/visibility',{revision:(await own()).revision,hidden:false}).expect(200);
  // An owner cannot override an independent editor's unpublish decision.
  await http.get(workDiscussion+'/discussion').expect(404);await http.get(photoUrl).expect(404);
  await editEditorial(admin,true,200);
  expect((await http.get(workDiscussion+'/discussion').expect(200)).body).toMatchObject({likes:1,items:[{id:added.id}]});
  await patch('/works/'+project+'/visibility',{revision:(await own()).revision,action:'withdraw'}).expect(200);
  await http.get(photoUrl).expect(404);await http.get(workDiscussion+'/discussion').expect(404);
  await patch('/works/'+project+'/visibility',{revision:(await own()).revision,action:'restore'}).expect(200);
  await http.get(photoUrl).expect(200);expect((await http.get(workDiscussion+'/discussion').expect(200)).body).toMatchObject({likes:1,items:[{id:added.id}]});
  expect(await legacy()).toEqual(sourceBefore);
 });
});
