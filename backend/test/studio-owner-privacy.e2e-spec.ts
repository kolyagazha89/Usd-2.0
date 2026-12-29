import {ParticipantsService} from '../src/participants/participants.service';
import type {AuthenticatedRequest} from '../src/auth/authenticated-request';
import {publicStudioFixtureLegal,openFixtureProfile,fixtureParticipantId,publicFixtureConsent} from './studio-public-owner-fixture';
import {StudioSocialController} from '../src/site-settings/studio-social.controller';
import {StudioSocialService} from '../src/site-settings/studio-social.service';
import {ValidationPipe,type INestApplication} from '@nestjs/common';
import {Reflector} from '@nestjs/core';
import {JwtService} from '@nestjs/jwt';
import {Test} from '@nestjs/testing';
import request from 'supertest';
import {JwtAuthGuard} from '../src/auth/jwt-auth.guard';
import {RolesGuard} from '../src/auth/roles.guard';
import {randomUUID} from 'node:crypto';
import {normalizeStudioImage} from '../src/media/studio-image-normalization';
import {StudioDiscussionController} from '../src/site-settings/studio-discussion.controller';
import {StudioDiscussionService} from '../src/site-settings/studio-discussion.service';
import {MediaService} from '../src/media/media.service';
import {PrismaModule} from '../src/prisma/prisma.module';
import {PrismaService} from '../src/prisma/prisma.service';
import {SiteSettingsController} from '../src/site-settings/site-settings.controller';
import {SiteSettingsService} from '../src/site-settings/site-settings.service';
import {StudioApplicationsController} from '../src/site-settings/studio-applications.controller';
import {StudioApplicationsService} from '../src/site-settings/studio-applications.service';
import {StudioGalleryService} from '../src/site-settings/studio-gallery.service';
import {StudioCatalogController} from '../src/site-settings/studio-catalog.controller';
import {StudioCatalogService} from '../src/site-settings/studio-catalog.service';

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
 const rawWork={id:'e0000000-0000-4000-8000-000000000075',legacyKey:'project-1',title:'Distinct private candidate project',url:'https://example.test/work',photos:[{id:pic,caption:'Фронт'}],
  rawUnknown:{keep:['A']}};
 const studio={id:studioId,name:'Distinct candidate studio',tier:'STUDIO',isActive:true,isPublished:true,sortOrder:0,
  studioProfile:{city:'Тюмень',services:['DSP'],verifiedOn:'2025-01-01',contactUrl:'https://example.test/contact',works:[rawWork]}};
 const archiveProfile={studioWorkArchive:[{id:archiveId,title:'Архив'}],studioWorkUploads:[{id:pic,contentType:'image/png'}]};
 const flag='USD_STUDIO_OWNER_VISIBILITY_ENABLED',prior=process.env[flag];
 let pg:PrismaService,app:INestApplication;
 let byteRead=0;
 const logoObjects=new Map<string,Buffer>();
 const logoFixture=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC','base64');
 const logoReplacement=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNg+M8AAAICAQB7CYF4AAAAAElFTkSuQmCC','base64');
 const tokens:Record<string,string>={};
 beforeAll(async()=>{
  const url=new URL(process.env.DATABASE_URL??'');
  if(!['postgres:','postgresql:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)||
   url.pathname!=='/usd_studio_owner_visibility_test'||url.search||url.hash)throw new Error('Empty loopback usd_studio_owner_visibility_test database required');
  delete process.env[flag];
  const compiled=await Test.createTestingModule({imports:[PrismaModule],controllers:[StudioApplicationsController,SiteSettingsController,StudioDiscussionController,StudioCatalogController,StudioSocialController],providers:[
   StudioApplicationsService,SiteSettingsService,StudioGalleryService,StudioDiscussionService,StudioCatalogService,StudioSocialService,
   {provide:MediaService,useValue:{readStudioPhoto:async(key:string)=>{byteRead++;return logoObjects.get(key)??photoBytes;},
    writeStudioPhoto:async(key:string,bytes:Buffer,type:string)=>{logoObjects.set(key,normalizeStudioImage(bytes,type));}}},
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
  await openFixtureProfile(pg,owner);
  const navigation={featureControls:{usdPro:true}},partners=[studio];
  await pg.siteSettings.upsert({where:{id:'default'},update:{navigation,partners,legal:publicStudioFixtureLegal},create:{id:'default',
   branding:{},homepage:{},stream:{},liveResults:{},navigation,contacts:{},social:{},seo:{},legal:publicStudioFixtureLegal,footer:{},registration:{},partners}});
 },40000);
 afterAll(async()=>{
  if(app)await app.close();
  if(prior===undefined)delete process.env[flag];else process.env[flag]=prior;
 });
 it('identifies existing submitters only in the authenticated admin queue and publishes only a currently open owner',async()=>{
  const http=request(app.getHttpServer()),ownerPath='/studios/public/'+studioId+'/owner';
  const readOwner=()=>http.get(ownerPath).expect(200).expect('Cache-Control','no-store');
  const person='studio-people-fixture',account='studio-people-account';
  const document='legal-document-photoProfileConsent-studio-people';
  const legal={legalApproved:true,legalVersion:'1',documents:{photoProfileConsent:{targetId:document,url:'https://example.test/consent'}}};
  const consent={isPublic:true,publicationConsent:{identity:true,profilePhoto:true},publicationConsentAt:new Date(),publicationConsentVersion:'publication-v1@'+document};
  const pending=['identity-old-1','identity-old-2','identity-old-3'];
  try{
   await pg.participant.create({data:{id:person,firstName:'Иван',lastName:'Владелец',photoUrl:'private-s3-key-never-returned',...consent}});
   await pg.user.update({where:{id:owner},data:{participantId:person}});
   await pg.user.create({data:{id:account,name:'Второй отправитель',email:'account@example.invalid',passwordHash:'fixture',isActive:true}});
   await pg.siteSettings.update({where:{id:'default'},data:{legal}});
   await pg.studioApplication.createMany({data:pending.map((id,i)=>({id,userId:[owner,account,other][i],name:'Студия '+i,nameKey:'identity-test-'+i,profile:{studioWorkUploads:[{id:'secret-upload'}],contactUrl:'https://example.test'},createdAt:new Date('2025-01-0'+(i+1))}))});
   await http.get('/studio-applications/admin').expect(401);
   await http.get('/studio-applications/admin').set('Authorization',tokens[other]).expect(403);
   const queue=(await http.get('/studio-applications/admin').set('Authorization',tokens[admin]).expect(200).expect('Cache-Control','private, no-store')).body.items;
   expect(queue).toHaveLength(3);
   expect(queue[0].submitter).toEqual({name:'Владелец Иван',verifiedEmail:null,accountVerified:true,accountActive:true,participantId:person,hasPhoto:true});
   expect(queue[1].submitter).toMatchObject({name:'Второй отправитель',accountVerified:false,participantId:null,hasPhoto:false});
   expect(queue[2].submitter).toMatchObject({name:null,verifiedEmail:other+'@example.invalid',accountVerified:true,participantId:null,hasPhoto:false});
   for(const row of queue){expect(row).not.toHaveProperty('user');expect(row).not.toHaveProperty('userId');expect(row.profile).not.toHaveProperty('studioWorkUploads')}
   expect(JSON.stringify(queue)).not.toContain('private-s3-key-never-returned');
   const mine=(await http.get('/studio-applications/me').set('Authorization',tokens[owner]).expect(200)).body.items;
   expect(mine.every((row:any)=>!('submitter' in row))).toBe(true);
   const open=await readOwner();
   expect(open.body).toEqual({owner:{participantId:person,name:'Владелец Иван',hasPhoto:true}});
   expect(open.text).not.toMatch(/example.invalid|private-s3-key|publicationConsent|studio-owner/);
   await pg.participant.update({where:{id:person},data:{publicationConsent:{identity:true,profilePhoto:false}}});
   expect((await readOwner()).body).toEqual({owner:{participantId:person,name:'Владелец Иван',hasPhoto:false}});
   await pg.participant.update({where:{id:person},data:{isPublic:false}});
   expect((await readOwner()).body).toEqual({owner:null});
   // The applicant's admin identity remains accessible, but the public link is not disclosed.
   const closedQueue=(await http.get('/studio-applications/admin').set('Authorization',tokens[admin]).expect(200)).body.items;
   expect(closedQueue[0].submitter.participantId).toBe(person);
   await pg.participant.update({where:{id:person},data:{...consent,publicationRestrictions:'closed'}});
   expect((await readOwner()).body).toEqual({owner:null});
   await pg.participant.update({where:{id:person},data:{publicationRestrictions:null}});
   await pg.siteSettings.update({where:{id:'default'},data:{partners:[{...studio,hiddenByOwner:true}]}});
   expect((await readOwner()).body).toEqual({owner:null});
   await pg.siteSettings.update({where:{id:'default'},data:{partners:[studio],navigation:{featureControls:{usdPro:false}}}});
   expect((await readOwner()).body).toEqual({owner:null});
   await pg.siteSettings.update({where:{id:'default'},data:{navigation:{featureControls:{usdPro:true}}}});
   await pg.user.update({where:{id:owner},data:{isActive:false}});
   expect((await readOwner()).body).toEqual({owner:null});
   await pg.user.update({where:{id:owner},data:{isActive:true,participantId:null}});
   expect((await readOwner()).body).toEqual({owner:null});
   expect((await http.get('/studios/public/manual-studio/owner').expect(200)).body).toEqual({owner:null});
  }finally{
   await pg.studioApplication.deleteMany({where:{id:{in:pending}}});
   await pg.user.update({where:{id:owner},data:{participantId:fixtureParticipantId(owner),isActive:true}});
   await pg.user.deleteMany({where:{id:account}});
   await pg.participant.deleteMany({where:{id:person}});
   await pg.siteSettings.update({where:{id:'default'},data:{legal:publicStudioFixtureLegal,navigation:{featureControls:{usdPro:true}},partners:[studio]}});
  }
 });
 it('fails closed across every public surface when actual linked owner closes/revokes/relinks; preserves private and editorial authority',async()=>{
  const http=request(app.getHttpServer()),base='/studio-applications',list='/studios/public',detail=list+'/'+studioId,discussion='/studio-discussions/studios/'+studioId+'/works/project-1/discussion';
  const actor=(method:'get'|'post'|'patch',path:string,id=owner)=>http[method](path).set('Authorization',tokens[id]);
  const mine=async()=>(await actor('get',portPath).expect(200)).body.items[0];
  const original=await mine(),settings=await pg.siteSettings.findUniqueOrThrow({where:{id:'default'}}),person=fixtureParticipantId(owner);
  const manual={...studio,id:'manual-unowned-studio',name:'Ручная студия',studioPlacement:'BOTH',photoUrl:'/fixture-partner-logo.png'};
  const logoId='d0000000-0000-4000-8000-000000000075',logoPath=base+'/public/'+studioId+'/photos/'+logoId;
  await pg.studioApplication.update({where:{id:appId},data:{profile:{...archiveProfile,studioLogoUploads:[{id:logoId,contentType:'image/png'}]}}});
  await pg.siteSettings.update({where:{id:'default'},data:{partners:[{...studio,studioProfile:{...studio.studioProfile,logoPhotoId:logoId}},manual]}});
  const publicCard=async()=> (await http.get('/site-settings/public?view=site').expect(200)).body.settings.partners;
  const visible=async(expected:boolean)=>{
   const directory=(await http.get(list).expect(200)).body;expect(directory.total).toBe(expected?1:0);expect(directory.items.map((row:any)=>row.id)).toEqual(expected?[studioId]:[]);
   expect(directory.cities).toEqual(expected?['Тюмень']:[]);
   expect((await http.get(list).query({q:'Distinct'}).expect(200)).body.total).toBe(expected?1:0);
   expect((await http.get(list+'/cities').expect(200)).body.total).toBe(expected?1:0);
   expect(Boolean((await http.get(detail).expect(200)).body.item)).toBe(expected);
   expect(Boolean((await http.get(detail+'/owner').expect(200)).body.owner)).toBe(expected);
   expect(Boolean((await http.get(detail+'/works/project-1').expect(200)).body.item)).toBe(expected);
   const feed=(await http.get('/studio-social/feed').expect(200)).body.items;expect(feed.some((row:any)=>row.studioId===studioId)).toBe(expected);
   await http.get(photoPath).expect(expected?200:404);await http.get(logoPath).expect(expected?200:404);await http.get(discussion).expect(expected?200:404);
   const rows=await publicCard();expect(rows.some((row:any)=>row.id===studioId)).toBe(expected);const partner=rows.find((row:any)=>row.id===manual.id);expect(partner.photoUrl).toBe(manual.photoUrl);expect(partner).not.toHaveProperty('studioProfile');
   expect((await http.get(list+'/'+manual.id).expect(200)).body.item).toBeNull();
  };
  try{
   await visible(true);
   // Drive the actual Consents canonical write through the participant service,
   // not only database flag edits: all public studio readers must follow it.
   const service=new ParticipantsService(pg),req={user:{sub:owner,role:'PARTICIPANT'}} as AuthenticatedRequest;
   const previousBirth=(await pg.participant.findUniqueOrThrow({where:{id:person},select:{birthDate:true}})).birthDate;
   await pg.participant.update({where:{id:person},data:{birthDate:new Date('1991-04-15T00:00:00Z')}});
   try{
    const prior=await service.getPublicationConsent(req);
    expect(prior.publicProfileEnabled).toBe(true);
    const closed=await service.updatePublicationConsent(req,{choices:{...prior.choices,identity:false},identityVisibility:false,restrictions:'',expectedVersion:prior.currentVersion,
     expectedPublicProfileEnabled:prior.publicProfileEnabled,expectedRecordedAt:prior.recordedAt?.toISOString()??null});
    expect(closed.publicProfileEnabled).toBe(false);await visible(false);
    expect((await mine()).ownerPublicProfile).toBe(false);
    await actor('get',ownerPhoto).expect(200);
    const reopened=await service.updatePublicationConsent(req,{choices:{...closed.choices,identity:true},identityVisibility:true,restrictions:'',expectedVersion:closed.currentVersion,
     expectedPublicProfileEnabled:closed.publicProfileEnabled,expectedRecordedAt:closed.recordedAt.toISOString()});
    expect(reopened.publicProfileEnabled).toBe(true);await visible(true);
   }finally{await pg.participant.update({where:{id:person},data:{birthDate:previousBirth,...publicFixtureConsent()}});}
   for(const change of [{isPublic:false},{publicationConsent:{identity:false}},{publicationConsentVersion:'publication-v1@legal-document-photoProfileConsent-previous'}]){
    await pg.participant.update({where:{id:person},data:change});await visible(false);
    const closed=await mine();expect(closed.profile.works[0].title).toBe(rawWork.title);expect(closed.archivedWorks).toEqual(original.archivedWorks);
    await actor('get',ownerPhoto).expect(200);await actor('get','/site-settings',admin).expect(200);
    await actor('patch',portPath+'/'+studioId).send({scope:'profile',revision:closed.revision,services:['DSP'],description:'closed'}).expect(403);
    await actor('patch',portPath+'/'+studioId+'/works/'+randomUUID()+'/document').send({mode:'create',revision:closed.revision,title:'Новая работа',url:'https://example.test/closed',blocks:[{kind:'paragraph',text:'Текст'}]}).expect(403);
    await pg.participant.update({where:{id:person},data:publicFixtureConsent()});await visible(true);
   }
   await pg.user.update({where:{id:owner},data:{participantId:null}});await visible(false);await actor('get',ownerPhoto).expect(200);
   await pg.user.update({where:{id:owner},data:{participantId:person}});await visible(true);
   const submit={name:'Закрытый заявитель тест',city:'Москва',services:['DSP'],contactUrl:'https://example.test/pending',acknowledged:true};
   await actor('post',base+'/me',other).send(submit).expect(403);
   const otherPerson=await openFixtureProfile(pg,other),pending=(await actor('post',base+'/me',other).send(submit).expect(201)).body;
   await pg.participant.update({where:{id:otherPerson},data:{isPublic:false}});
   await actor('post',base+'/me',other).send({...submit,name:'Вторая заявка закрытого владельца'}).expect(403);
   expect(await pg.studioApplication.count({where:{userId:other,name:'Вторая заявка закрытого владельца'}})).toBe(0);
   expect((await pg.participant.findUniqueOrThrow({where:{id:otherPerson}})).isPublic).toBe(false);
   await actor('patch',base+'/admin/'+pending.id,admin).send({action:'ACCEPT',reason:'Проверка закрытого владельца'}).expect(403);
   expect((await pg.studioApplication.findUniqueOrThrow({where:{id:pending.id}})).state).toBe('PENDING');
   await pg.studioApplication.delete({where:{id:pending.id}});await pg.user.update({where:{id:other},data:{participantId:null}});
  }finally{
   await pg.studioApplication.update({where:{id:appId},data:{profile:archiveProfile}});await pg.user.update({where:{id:owner},data:{participantId:person,isActive:true}});await pg.participant.update({where:{id:person},data:publicFixtureConsent()});await pg.siteSettings.update({where:{id:'default'},data:{partners:settings.partners as any,legal:publicStudioFixtureLegal}});
  }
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
  await adminPatch({_partnersRevision:settings._partnersRevision,partners:[...settings.partners,official]}).expect(400);
  expect((await adminSettings())._partnersRevision).toBe(settings._partnersRevision);
  expect((await adminSettings()).partners).toEqual(settings.partners);
  // Preserve a historical partner-only studio logo, seeded solely into this
  // disposable PostgreSQL fixture. The CMS must no longer create it.
  const raw=await pg.siteSettings.findUniqueOrThrow({where:{id:'default'}});
  await pg.siteSettings.update({where:{id:'default'},data:{partners:[...(raw.partners as any[]),official]}});
  expect((await getPublic()).find((p:{id:string})=>p.id===official.id)).toMatchObject({studioPlacement:'PARTNERS'});
  const data={name:'Студия нового участника QA',city:'Тюмень',services:['Настройка DSP'],contactUrl:'https://example.test/contact',
   portfolioUrl:'https://example.test/qa-work',description:'Синтетическое описание',acknowledged:true};
  await http.post(base+'/me').send(data).expect(401);
  await openFixtureProfile(pg,other);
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
 it('owns and versions a dedicated logo without altering archived articles, discussions or work pictures',async()=>{
  process.env[flag]='true';
  // Keep the HTTP listener alive across the simultaneous multipart and CAS requests.
  await app.listen(0,'127.0.0.1');
  const http=request(app.getHttpServer()),base='/studio-applications',publicPath='/site-settings/public?view=site';
  const read=(who:string,path:string)=>http.get(path).set('Authorization',tokens[who]).expect(200);
  const own=async()=> (await read(owner,portPath)).body.items.find((r:{id:string})=>r.id===studioId);
  const pub=async()=> (await http.get(publicPath).expect(200)).body.settings.partners.find((r:{id:string})=>r.id===studioId);
  const revise=(body:unknown,actor=owner)=>http.patch(portPath+'/'+studioId+'/logo').set('Authorization',tokens[actor]).send(body);
  const upload=(actor:string,bytes:Buffer,studio=studioId)=>http.post(portPath+'/'+studio+'/logo').set('Authorization',tokens[actor]).attach('file',bytes,{filename:'fixture.png',contentType:'image/png'});
  const media=(id:string)=>base+'/public/'+studioId+'/photos/'+id,privateMedia=(id:string)=>portPath+'/'+studioId+'/photos/'+id;
  const adminSettings=async()=> (await read(admin,'/site-settings')).body.settings;
  const adminPatch=(fields:Record<string,unknown>)=>http.patch('/site-settings').set('Authorization',tokens[admin]).send(fields);
  const editCard=async(fn:(row:Record<string,unknown>)=>unknown,status=200)=>{const s=await adminSettings();return adminPatch({_partnersRevision:s._partnersRevision,partners:s.partners.map(
   (r:Record<string,unknown>)=>r.id===studioId?fn(r):r)}).expect(status);};
  const articleId=randomUUID(),workPath=portPath+'/'+studioId+'/works/'+articleId;
  const discussion='/studio-discussions/studios/'+studioId+'/works/'+articleId;
  const archive=(action:'withdraw'|'restore',revision:string)=>http.patch(workPath+'/visibility').set('Authorization',tokens[owner]).send({action,revision});
  const chosen=await own();
  expect(chosen).toMatchObject({canManageStudioLogo:true});
  await http.patch(workPath+'/document').set('Authorization',tokens[owner]).send({mode:'create',revision:chosen.revision,title:'Тестовая статья',
   url:'https://example.test/other-work',blocks:[{kind:'paragraph',text:'Завершили настройку системы.'}]}).expect(200);
  // A published studio or a logged-in account alone cannot write a comment.
  const otherLinked=await pg.user.findUniqueOrThrow({where:{id:other},select:{participantId:true}});if(otherLinked.participantId)await pg.participant.update({where:{id:otherLinked.participantId},data:{isPublic:false}});
  await http.post(discussion+'/comments').set('Authorization',tokens[other]).send({requestKey:randomUUID(),body:'Нет профиля'}).expect(403);
  await openFixtureProfile(pg,other);
  const comment=(await http.post(discussion+'/comments').set('Authorization',tokens[other]).send({body:'Хорошая настройка',requestKey:randomUUID()}).expect(201)).body;
  await http.put(discussion+'/reaction').set('Authorization',tokens[other]).expect(200);
  await archive('withdraw',(await own()).revision).expect(200);
  await http.get(discussion+'/discussion').expect(404);
  await editCard(row=>({...row,photoUrl:'/fixture-editorial-logo.png'}));
  const official={id:'independent-official-logo-fixture',name:studio.name,tier:'STUDIO',studioPlacement:'PARTNERS',isPublished:true,isActive:true,photoUrl:'/fixture-official-image.png'};
  const s=await adminSettings();await adminPatch({_partnersRevision:s._partnersRevision,partners:[...s.partners,official]}).expect(400);
  expect((await adminSettings())._partnersRevision).toBe(s._partnersRevision);
  expect((await adminSettings()).partners).toEqual(s.partners);
  // A separate logo already stored before the admission rule remains
  // independent of owner-managed studio logo uploads and visibility.
  const raw=await pg.siteSettings.findUniqueOrThrow({where:{id:'default'}});
  await pg.siteSettings.update({where:{id:'default'},data:{partners:[...(raw.partners as any[]),official]}});
  const partner=async()=> (await http.get(publicPath).expect(200)).body.settings.partners.find((r:{id:string})=>r.id===official.id);
  const originalPartner=await partner();expect(originalPartner).toMatchObject(official);
  const before=await own(),privateBefore=(await pg.studioApplication.findUniqueOrThrow({where:{id:appId}})).profile as Record<string,unknown>;
  expect(before.photoUrl).toBe('/fixture-editorial-logo.png');
  await http.post(portPath+'/'+studioId+'/logo').set('Authorization',tokens[owner]).expect(400);
  await http.post(portPath+'/'+studioId+'/logo').attach('file',logoFixture,{filename:'fixture.png',contentType:'image/png'}).expect(401);
  await upload(admin,logoFixture).expect(404);await upload(other,logoFixture).expect(404);await upload(owner,Buffer.from('invalid image')).expect(400);
  expect(logoObjects.size).toBe(0);
  const first=(await upload(owner,logoFixture).expect(201)).body.id;
  const second=(await upload(owner,logoReplacement).expect(201)).body.id;
  const allOther=(await read(other,portPath)).body.items;
  // Get a different applicant's real logo registry, not merely an unknown UUID.
  let otherId=allOther[0]?.id;
  if(!otherId){
   const applied=(await http.post(base+'/me').set('Authorization',tokens[other]).send({name:'Другая студия',city:'Москва',services:['DSP'],
    contactUrl:'https://example.test/studio-two',acknowledged:true}).expect(201)).body;
   otherId=(await http.patch(base+'/admin/'+applied.id).set('Authorization',tokens[admin]).send({action:'ACCEPT',reason:'Тест'}).expect(200)).body.partnerId;
  }
  const foreign=(await upload(other,logoFixture,otherId).expect(201)).body.id;
  await http.get(media(first)).expect(404);
  await read(owner,privateMedia(first));await http.get(privateMedia(first)).set('Authorization',tokens[other]).expect(404);
  expect((await own()).revision).toBe(before.revision);
  await revise({revision:before.revision,logoPhotoId:pic}).expect(400);
  await revise({revision:before.revision,logoPhotoId:foreign}).expect(400);
  await revise({revision:before.revision,logoPhotoId:'https://example.test/logo.png'}).expect(400);
  await revise({revision:before.revision}).expect(400);
  await revise({revision:before.revision,logoPhotoId:first},other).expect(404);
  await revise({revision:before.revision,logoPhotoId:first},admin).expect(404);
  await http.patch(portPath+'/'+studioId+'/logo').send({revision:before.revision,logoPhotoId:first}).expect(401);
  await revise({revision:'0'.repeat(64),logoPhotoId:first}).expect(409);
  const select=async(logoPhotoId:string|null,revision?:string)=> (await revise({revision:revision??(await own()).revision,logoPhotoId}).expect(200).expect('Cache-Control','private, no-store')).body;
  await http.patch(portPath+'/'+studioId+'/works/'+randomUUID()+'/document').set('Authorization',tokens[owner]).send({mode:'create',revision:before.revision,
   title:'Работа с отдельным фото',blocks:[{kind:'image',assetId:first,alt:'Логотип вместо фото',caption:'',cover:true}]}).expect(400);
  const once=await select(first,before.revision),empty=await select(null,once.revision);
  expect(empty.profile).toEqual(before.profile);
  expect(empty.revision).not.toBe(before.revision);
  await revise({revision:before.revision,logoPhotoId:first}).expect(409);
  const saved=await select(first,empty.revision);
  expect(saved).toMatchObject({profile:{...before.profile,logoPhotoId:first},photoUrl:before.photoUrl});
  expect(saved.revision).not.toBe(before.revision);
  expect(await pub()).toMatchObject({studioProfile:{logoPhotoId:first},photoUrl:before.photoUrl});
  expect(await pub()).not.toHaveProperty('logoRevision');
  expect((await read(owner,base+'/me')).text).not.toContain('studioLogoUploads');
  const bytes=(await http.get(media(first)).expect(200).expect('Content-Type','image/png').expect('Cache-Control','no-store').expect('X-Content-Type-Options','nosniff')).body;
  expect(bytes.equals(logoFixture)).toBe(true);
  await http.get(photoPath).expect(200);
  await editCard(row=>({...row,studioProfile:{...(row.studioProfile as object),logoPhotoId:foreign}}),409);
  await editCard(row=>{const {logoPhotoId:_,...profile}=row.studioProfile as Record<string,unknown>;return {...row,studioProfile:profile,description:'Описание редакции'};});
  expect((await own()).profile.logoPhotoId).toBe(first);
  const latest=await own();
  const concurrent=await Promise.all([revise({revision:latest.revision,logoPhotoId:second}),revise({revision:latest.revision,logoPhotoId:null})]);
  expect(concurrent.map(r=>r.status).sort()).toEqual([200,409]);
  if((await own()).profile.logoPhotoId!==second)await select(second);
  await http.get(media(first)).expect(404);await http.get(media(second)).expect(200);
  const hidden=await http.patch(target).set('Authorization',tokens[owner]).send({revision:(await own()).revision,hidden:true}).expect(200);
  expect(await pub()).toBeUndefined();expect(await partner()).toEqual(originalPartner);await http.get(media(second)).expect(404);await read(owner,privateMedia(second));
  await http.patch(target).set('Authorization',tokens[owner]).send({revision:hidden.body.revision,hidden:false}).expect(200);
  await adminPatch({featureControls:{usdPro:false}}).expect(200);
  await http.get(media(second)).expect(404);await read(owner,privateMedia(second));expect(await pub()).toBeUndefined();expect(await partner()).toEqual(originalPartner);
  await select(first);await select(null);
  await revise({revision:before.revision,logoPhotoId:first}).expect(409);
  await adminPatch({featureControls:{usdPro:true}}).expect(200);
  const cleared=await own();
  expect(cleared.profile).not.toHaveProperty('logoPhotoId');expect(await pub()).toMatchObject({photoUrl:before.photoUrl});
  await http.get(media(first)).expect(404);await http.get(media(second)).expect(404);await read(owner,privateMedia(first));
  const privateAfter=(await pg.studioApplication.findUniqueOrThrow({where:{id:appId}})).profile;
  expect(privateAfter).toEqual({...privateBefore,studioLogoUploads:[{id:first,contentType:'image/png'},{id:second,contentType:'image/png'}]});
  expect(cleared.profile.works).toEqual(before.profile.works);
  expect(await partner()).toEqual(originalPartner);
  expect(cleared.archivedWorks).toEqual(before.archivedWorks);
  await archive('restore',cleared.revision).expect(200);
  const thread=(await http.get(discussion+'/discussion').expect(200)).body;
  expect(thread).toMatchObject({items:[{id:comment.id,body:'Хорошая настройка'}],likes:1});
  await http.get(photoPath).expect(200);
 },40000);

});
