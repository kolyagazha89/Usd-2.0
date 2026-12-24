import {ValidationPipe,type INestApplication} from '@nestjs/common';
import {Reflector} from '@nestjs/core';
import {JwtService} from '@nestjs/jwt';
import {Test} from '@nestjs/testing';
import request from 'supertest';
import {JwtAuthGuard} from '../src/auth/jwt-auth.guard';
import {RolesGuard} from '../src/auth/roles.guard';
import {MediaService} from '../src/media/media.service';
import {PrismaModule} from '../src/prisma/prisma.module';
import {PrismaService} from '../src/prisma/prisma.service';
import {SiteSettingsController} from '../src/site-settings/site-settings.controller';
import {SiteSettingsService} from '../src/site-settings/site-settings.service';
import {StudioApplicationsController} from '../src/site-settings/studio-applications.controller';
import {StudioApplicationsService} from '../src/site-settings/studio-applications.service';
import {StudioGalleryService} from '../src/site-settings/studio-gallery.service';

const suite=process.env.USD_STUDIO_OWNER_VISIBILITY_TEST==='1'?describe:describe.skip;
suite('studio owner visibility on disposable PostgreSQL 18',()=>{
 const appId='a0000000-0000-4000-8000-000000000001',studioId='studio-'+appId;
 const pic='b0000000-0000-4000-8000-000000000002',archiveId='c0000000-0000-4000-8000-000000000003';
 const owner='studio-owner',other='studio-stranger',admin='studio-admin';
 const portPath='/studio-applications/me/cabinet';
 const photoPath='/studio-applications/public/'+studioId+'/photos/'+pic;
 const ownerPhoto=portPath+'/'+studioId+'/photos/'+pic;
 const target=portPath+'/'+studioId+'/visibility';
 const photoBytes=Buffer.from('synthetic-studio-image');
 const rawWork={title:'Distinct private candidate project',url:'https://example.test/work',photos:[{id:pic,caption:'Фронт'}],
  rawUnknown:{keep:['A']}};
 const studio={id:studioId,name:'Distinct candidate studio',tier:'STUDIO',isActive:true,isPublished:true,sortOrder:0,
  studioProfile:{city:'Тюмень',services:['DSP'],verifiedOn:'2025-01-01',contactUrl:'https://example.test/contact',works:[rawWork]}};
 const archiveProfile={studioWorkArchive:[{id:archiveId,title:'Архив'}],studioWorkUploads:[{id:pic,contentType:'image/png'}]};
 const flag='USD_STUDIO_OWNER_VISIBILITY_ENABLED',prior=process.env[flag];
 let pg:PrismaService,app:INestApplication;
 let byteRead=0;
 const tokens:Record<string,string>={};
 beforeAll(async()=>{
  const url=new URL(process.env.DATABASE_URL??'');
  if(!['postgres:','postgresql:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)||
   url.pathname!=='/usd_studio_owner_visibility_test'||url.search||url.hash)throw new Error('Empty loopback usd_studio_owner_visibility_test database required');
  delete process.env[flag];
  const compiled=await Test.createTestingModule({imports:[PrismaModule],controllers:[StudioApplicationsController,SiteSettingsController],providers:[
   StudioApplicationsService,SiteSettingsService,StudioGalleryService,
   {provide:MediaService,useValue:{readStudioPhoto:async()=>{byteRead++;return photoBytes;}}},
  ]}).compile();
  pg=compiled.get(PrismaService);app=compiled.createNestApplication();
  await pg.$connect();
  const [version]=await pg.$queryRaw<{number:string}[]>`SELECT current_setting('server_version_num') AS number`;
  if(Number(version.number)<180000||Number(version.number)>=190000||await pg.user.count()||await pg.studioApplication.count())
   throw new Error('Empty PostgreSQL 18 fixture required');
  const jwt=new JwtService({secret:'disposable-studio-visibility-fixture-key'});
  const reflector=compiled.get(Reflector);
  app.useGlobalGuards(new JwtAuthGuard(jwt,reflector,pg),new RolesGuard(reflector,pg));
  app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));
  await app.init();
  const r=await pg.role.create({data:{key:'privacy-test-judge',name:'Fixture judge',permissions:{stages:['view']}}});
  for(const id of [owner,other,admin]){
   await pg.user.create({data:{id,email:id+'@example.invalid',role:id===admin?'ADMIN':'PARTICIPANT',
    emailVerifiedAt:new Date(),passwordHash:'synthetic-fixture',customRoleId:id===owner?r.id:null}});
   const fid='family-'+id;
   await pg.refreshSession.create({data:{familyId:fid,userId:id,expiresAt:new Date(Date.now()+900000),tokenHash:'fixture-'+id}});
   tokens[id]='Bearer '+jwt.sign({sub:id,fid},{issuer:process.env.JWT_ISSUER??'usd-2.0-api',
    audience:process.env.JWT_AUDIENCE??'usd-2.0-client',expiresIn:'15m'});
  }
  await pg.studioApplication.create({data:{id:appId,userId:owner,name:studio.name,nameKey:'fixture-unique-name',
   state:'ACCEPTED',partnerId:studioId,profile:archiveProfile,resolvedAt:new Date()}});
  const navigation={featureControls:{usdPro:true}},partners=[studio];
  await pg.siteSettings.upsert({where:{id:'default'},update:{navigation,partners},create:{id:'default',
   branding:{},homepage:{},stream:{},liveResults:{},navigation,contacts:{},social:{},seo:{},legal:{},footer:{},registration:{},partners}});
 },40000);
 afterAll(async()=>{
  if(app)await app.close();
  if(prior===undefined)delete process.env[flag];else process.env[flag]=prior;
 });
 it('hides the published studio and direct photo, keeps the editable works, and never lifts moderation',async()=>{
  const http=request(app.getHttpServer());
  const get=(url:string,actor:string)=>http.get(url).set('Authorization',tokens[actor]);
  const privateCabinet=async()=>(await get(portPath,owner).expect(200).expect('Cache-Control','private, no-store')).body.items[0];
  const patch=(revision:string,hidden:boolean,actor=owner)=>
   http.patch(target).set('Authorization',tokens[actor]).send({revision,hidden});
  const publicSettings=(view='site')=>http.get('/site-settings/public?view='+view).expect(200).expect('Cache-Control','no-store');
  const adminSave=async(isPublished:boolean)=>{
   const settings=(await get('/site-settings',admin).expect(200)).body.settings;
   const {hiddenByOwner:_,ownerVisibilityRevision:_rev,ownerVisibilityVersion:_version,...plain}=settings.partners[0];
   await http.patch('/site-settings').set('Authorization',tokens[admin])
    .send({_partnersRevision:settings._partnersRevision,partners:[{...plain,isPublished,ownerVisibilityVersion:777}]}).expect(200);
  };
  const expectedPublic=async(present:boolean,ownerVisibilityVersion?:number)=>{
   for(const view of ['site','documents','all']){
    const result=await publicSettings(view);
    const entry=result.body.settings.partners.find((x:{id:string})=>x.id===studioId);
    expect(entry!==undefined).toBe(present);
    expect(entry?.ownerVisibilityVersion).toBe(ownerVisibilityVersion);
    if(present){expect(entry).not.toHaveProperty('ownerVisibilityRevision');expect(entry).not.toHaveProperty('hiddenByOwner');}
    if(!present){expect(result.text).not.toContain(studio.name);expect(result.text).not.toContain(rawWork.title);}
   }
  };
  const initial=await privateCabinet();
  expect(initial).toMatchObject({ownerHidden:false,ownerVisibilityVersion:0,canManageStudioVisibility:false,isPublished:true,isActive:true});
  await expectedPublic(true);await http.get(photoPath).expect(200).expect('Cache-Control','no-store');
  await patch(initial.revision,true).expect(404);
  process.env[flag]='true';
  expect(await privateCabinet()).toMatchObject({canManageStudioVisibility:true});
  await patch(initial.revision,true,other).expect(404);
  await patch(initial.revision,true,admin).expect(404);
  await http.patch(target).send({revision:initial.revision,hidden:true}).expect(401);
  await http.patch(target).set('Authorization',tokens[owner]).send({revision:initial.revision,hidden:'true'}).expect(400);
  const responses=await Promise.all([patch(initial.revision,true),patch(initial.revision,true)]);
  expect(responses.map(r=>r.status).sort()).toEqual([200,409]);
  const hidden=responses.find(r=>r.status===200)!.body;
  expect(hidden).toMatchObject({ownerHidden:true,ownerVisibilityVersion:1,isPublished:true,isActive:true,profile:{works:[{title:rawWork.title}]}});
  await expectedPublic(false);
  const n=byteRead;await http.get(photoPath).expect(404);
  expect(byteRead).toBe(n);
  await get(ownerPhoto,owner).expect(200);await get(ownerPhoto,other).expect(404);
  expect((await privateCabinet()).archivedWorks).toEqual([{id:archiveId,title:'Архив'}]);
  await patch(initial.revision,false).expect(409);
  process.env[flag]='false';
  expect(await privateCabinet()).toMatchObject({ownerHidden:true,canManageStudioVisibility:false});
  await patch(hidden.revision,false).expect(404);
  await expectedPublic(false);
  process.env[flag]='true';
  await adminSave(false);
  const moderated=await privateCabinet();
  expect(moderated).toMatchObject({ownerHidden:true,ownerVisibilityVersion:1,isPublished:false});
  await patch(moderated.revision,false).expect(200).expect(res=>{expect(res.body).toMatchObject({ownerHidden:false,ownerVisibilityVersion:2,isPublished:false})});
  await expectedPublic(false);
  await http.get(photoPath).expect(404);
  await adminSave(true);
  await expectedPublic(true,2);await http.get(photoPath).expect(200);
  const current=await privateCabinet();
  expect(current).toMatchObject({ownerHidden:false,isPublished:true});
  await patch(initial.revision,true).expect(409);
  const persisted=await pg.siteSettings.findUniqueOrThrow({where:{id:'default'}});
  expect(persisted.partners).toEqual([expect.objectContaining({studioProfile:studio.studioProfile})]);
  expect((await pg.studioApplication.findUniqueOrThrow({where:{id:appId}})).profile).toEqual(archiveProfile);
  expect(await pg.auditLog.count({where:{entityId:appId,action:'STUDIO_OWNER_VISIBILITY_CHANGED'}})).toBe(2);
 });

 it('accepts a real application only through editorial publication and preserves the separate partner and private studio paths',async()=>{
  process.env[flag]='true'; // This case also runs alone with --testNamePattern.
  const http=request(app.getHttpServer()),base='/studio-applications',publicPath='/site-settings/public?view=site';
  const send=(actor:string,input:Record<string,unknown>)=>http.post(base+'/me').set('Authorization',tokens[actor]).send(input);
  const review=(actor:string,id:string,action:'ACCEPT'|'DECLINE',reason='Проверили контакт')=>
   http.patch(base+'/admin/'+id).set('Authorization',tokens[actor]).send({action,reason});
  const read=(actor:string,path:string)=>http.get(path).set('Authorization',tokens[actor]).expect(200).expect('Cache-Control','private, no-store');
  const getPublic=async()=> (await http.get(publicPath).expect(200).expect('Cache-Control','no-store')).body.settings.partners;
  const adminSettings=async()=> (await http.get('/site-settings').set('Authorization',tokens[admin]).expect(200)).body.settings;
  const adminPatch=(input:Record<string,unknown>)=>http.patch('/site-settings').set('Authorization',tokens[admin]).send(input);
  const profile={city:'Тюмень',services:['Настройка DSP'],verifiedOn:'2025-01-01',contactUrl:'https://example.test/partner'};
  const official={id:'official-qa-studio',name:'Официальная студия-партнёр QA',tier:'STUDIO',studioPlacement:'PARTNERS',isPublished:true,isActive:true,sortOrder:1,studioProfile:profile};
  const settings=await adminSettings();
  await adminPatch({_partnersRevision:settings._partnersRevision,partners:[...settings.partners,official]}).expect(200);
  expect((await getPublic()).find((p:{id:string})=>p.id===official.id)).toMatchObject({studioPlacement:'PARTNERS'});
  const data={name:'Студия нового участника QA',city:'Тюмень',services:['Настройка DSP'],contactUrl:'https://example.test/contact',
   portfolioUrl:'https://example.test/qa-work',description:'Синтетическое описание',acknowledged:true};
  await http.post(base+'/me').send(data).expect(401);
  await send(other,{...data,acknowledged:false}).expect(400);
  const submissions=await Promise.all([send(other,data).expect(201),send(other,data).expect(201)]);
  const pending=submissions[0].body;
  expect(submissions[1].body.id).toBe(pending.id);
  expect(pending).toMatchObject({name:data.name,state:'PENDING',partnerId:null});
  const acceptedId='studio-'+pending.id;
  expect((await read(other,base+'/me')).body.items).toEqual([expect.objectContaining({id:pending.id,state:'PENDING'})]);
  expect((await read(other,portPath)).body.items).toEqual([]);
  expect((await getPublic()).some((p:{name:string})=>p.name===data.name)).toBe(false);
  await http.get(base+'/admin').set('Authorization',tokens[other]).expect(403);
  await review(other,pending.id,'ACCEPT').expect(403);
  await review(admin,pending.id,'ACCEPT','').expect(400);
  expect((await read(admin,base+'/admin')).body.items).toContainEqual(expect.objectContaining({id:pending.id,state:'PENDING'}));
  await review(admin,pending.id,'ACCEPT').expect(200).expect(r=>expect(r.body).toMatchObject({id:pending.id,state:'ACCEPTED',partnerId:acceptedId}));
  await review(admin,pending.id,'ACCEPT').expect(409);
  expect((await read(admin,base+'/admin')).body.items).not.toContainEqual(expect.objectContaining({id:pending.id}));
  expect((await read(other,base+'/me')).body.items).toContainEqual(expect.objectContaining({id:pending.id,state:'ACCEPTED',partnerId:acceptedId}));
  expect((await read(owner,base+'/me')).body.items).not.toContainEqual(expect.objectContaining({id:pending.id}));
  const cabinet=async()=> (await read(other,portPath)).body.items[0];
  const initial=await cabinet();
  expect(initial).toMatchObject({id:acceptedId,isActive:true,isPublished:true,ownerHidden:false,archivedWorks:[],profile:{services:data.services,contactUrl:data.contactUrl}});
  expect((await read(other,portPath)).body.items).toHaveLength(1);
  expect((await read(owner,portPath)).body.items).not.toContainEqual(expect.objectContaining({id:acceptedId}));
  const live=(await getPublic()).find((p:{id:string})=>p.id===acceptedId);
  expect(live).toMatchObject({name:data.name,studioPlacement:'USD_PRO',studioProfile:{city:data.city,services:data.services,contactUrl:data.contactUrl}});
  expect(live).not.toHaveProperty('decisionReason');expect(live).not.toHaveProperty('userId');expect(live.studioProfile).not.toHaveProperty('studioWorkUploads');
  const declined=(await send(other,{...data,name:'Отклонённая заявка QA'}).expect(201)).body;
  await review(admin,declined.id,'DECLINE','Проверочный отказ').expect(200);
  expect((await read(other,base+'/me')).body.items).toContainEqual(expect.objectContaining({id:declined.id,state:'DECLINED',partnerId:null}));
  expect((await getPublic()).some((p:{name:string})=>p.name===declined.name)).toBe(false);

  // The actual feature gate keeps accepted data and official partners; it refuses new applications.
  await adminPatch({featureControls:{usdPro:false}}).expect(200);
  const disabled=await getPublic();
  expect(disabled).not.toContainEqual(expect.objectContaining({id:acceptedId}));
  expect(disabled).toContainEqual(expect.objectContaining({id:official.id,studioPlacement:'PARTNERS'}));
  await send(other,{...data,name:'Заявка на выключенном каталоге QA'}).expect(404);
  expect(await cabinet()).toEqual(initial);
  await adminPatch({featureControls:{usdPro:true}}).expect(200);
  const enabled=await getPublic();
  expect(enabled).toContainEqual(expect.objectContaining({id:acceptedId,studioPlacement:'USD_PRO'}));
  expect(enabled).toContainEqual(expect.objectContaining({id:official.id,studioPlacement:'PARTNERS'}));

  const moderationSettings=await adminSettings();
  // Even with no public works and no owner pause, erasing a claimed card
  // would strand the accepted owner and every future/private archive entry.
  await adminPatch({_partnersRevision:moderationSettings._partnersRevision,partners:moderationSettings.partners.filter(
   (p:{id:string})=>p.id!==acceptedId)}).expect(409);
  await adminPatch({_partnersRevision:moderationSettings._partnersRevision,partners:moderationSettings.partners.map(
   (p:{id:string})=>p.id===acceptedId?{...p,isPublished:false,studioProfile:null}:p)}).expect(409);
  expect(await cabinet()).toEqual(initial);
  await adminPatch({_partnersRevision:moderationSettings._partnersRevision,partners:moderationSettings.partners.map(
   (p:{id:string})=>p.id===acceptedId?{...p,isPublished:false}:p)}).expect(200);
  expect((await getPublic()).some((p:{id:string})=>p.id===acceptedId)).toBe(false);
  const moderated=await cabinet();
  expect(moderated).toMatchObject({id:acceptedId,isPublished:false,profile:initial.profile});
  await http.patch(portPath+'/'+acceptedId+'/visibility').set('Authorization',tokens[other]).send({revision:moderated.revision,hidden:false}).expect(200);
  expect((await getPublic()).some((p:{id:string})=>p.id===acceptedId)).toBe(false);
  expect((await pg.studioApplication.findUniqueOrThrow({where:{id:pending.id}})).state).toBe('ACCEPTED');
  expect(await pg.auditLog.count({where:{entityId:pending.id,action:'STUDIO_APPLICATION_ACCEPTED'}})).toBe(1);
 },40000);
});
