import {jest} from '@jest/globals';
import {Test} from '@nestjs/testing';
import {ValidationPipe,type INestApplication} from '@nestjs/common';
import {Reflector} from '@nestjs/core';
import {RolesGuard} from '../auth/roles.guard';
import {PrismaService} from '../prisma/prisma.service';
import {catalogRevision} from './catalog-concurrency';
import request from 'supertest';
import {StudioApplicationsController} from './studio-applications.controller';
import {StudioApplicationsService} from './studio-applications.service';
import {StudioGalleryService} from './studio-gallery.service';

const ownerLegal={legalApproved:true,legalVersion:'fixture-v1',documents:{photoProfileConsent:{url:'https://example.test/consent',targetId:'legal-document-photoProfileConsent-fixture'}}};
const publicOwner={isActive:true,participant:{id:'fixture-participant',firstName:'Иван',lastName:'Тестов',middleName:null,photoUrl:null,mergeAsSource:null,isPublic:true,publicationConsent:{identity:true},publicationConsentAt:new Date('2025-01-01'),publicationConsentVersion:'publication-vfixture-v1@legal-document-photoProfileConsent-fixture',publicationRestrictions:null}};
const ownerLock=async(strings:TemplateStringsArray)=>/FROM "User"|FROM "Participant"/.test(strings.join(''))?[{id:'fixture-owner'}]:[];


test('multipart accepts one file and photo proxy sends no-store binary',async()=>{
 const id='studio-a0000000-0000-0000-0000-000000000001',photoId='b0000000-0000-0000-0000-000000000002';
 const bytes=Buffer.from('fixture picture');
 const upload=jest.fn<any>().mockResolvedValue({id:photoId});
 const gallery={upload,publicPhoto:jest.fn<any>().mockResolvedValue({body:bytes,contentType:'image/png'})};
 const module=await Test.createTestingModule({controllers:[StudioApplicationsController],providers:[
  {provide:StudioApplicationsService,useValue:{}},{provide:StudioGalleryService,useValue:gallery},
 ]}).compile();
 const app:INestApplication=module.createNestApplication();
 app.use((req:any,_res:any,next:any)=>{req.user={sub:'fixture-owner'};next();});
 await app.init();
 try{
  await request(app.getHttpServer()).post('/studio-applications/me/cabinet/'+id+'/photos')
   .attach('file',bytes,{filename:'photo.png',contentType:'image/png'}).expect(201,{id:photoId});
  expect(upload).toHaveBeenCalledWith('fixture-owner',id,expect.objectContaining({buffer:bytes,mimetype:'image/png'}));
  await request(app.getHttpServer()).get('/studio-applications/public/'+id+'/photos/'+photoId)
   .expect(200).expect('Cache-Control','no-store').expect('X-Content-Type-Options','nosniff').expect('Content-Type','image/png');
 }finally{await app.close();}
});


test('a custom staff owner can publish, archive and restore through the real studio routes, but another owner cannot',async()=>{
 const appId='a0000000-0000-0000-0000-000000000001',id='studio-'+appId;
 const workId='b0000000-0000-0000-0000-000000000002',owner='fixture-owner',other='fixture-other';
 const workPath='/studio-applications/me/cabinet/'+id+'/works/'+workId;
 const studio={id,name:'Студия стенда',description:'',tier:'STUDIO',isActive:true,isPublished:true,
  studioProfile:{city:'Тюмень',verifiedOn:'2026-01-01',contactUrl:'https://example.test/contact',services:['Настройка DSP'],works:[]}};
 let partners:unknown[]=[studio],profile:Record<string,unknown>={},catalogEnabled=true;
 const siteWrite=jest.fn(async({data}:{data:{partners:unknown[]}})=>({partners:partners=data.partners}));
 const archiveWrite=jest.fn(async({data}:{data:{profile:Record<string,unknown>}})=>({profile:profile=data.profile}));
 const applicationRead=jest.fn(async({where}:{where:{id:string;userId:string;state:string;partnerId:string}})=>
  where.id===appId&&where.userId===owner&&where.state==='ACCEPTED'&&where.partnerId===id?{profile}:null);
 const tx={
  studioRegistry:{findUnique:async()=>null},
  $queryRaw:ownerLock,
  user:{findUnique:async({where}:any)=>where.id===owner?publicOwner:null},
  studioApplication:{findFirst:applicationRead,update:archiveWrite},
  siteSettings:{findUnique:async()=>({partners,legal:ownerLegal,navigation:{featureControls:{usdPro:catalogEnabled}}}),update:siteWrite},
  $executeRaw:async()=>0,
 };
 const roleLookup=jest.fn(async()=>({permissions:{inspections:['view']}}));
 const prisma={role:{findUnique:roleLookup},$transaction:(run:(value:typeof tx)=>unknown)=>run(tx)};
 const module=await Test.createTestingModule({controllers:[StudioApplicationsController],providers:[
  StudioApplicationsService,{provide:PrismaService,useValue:prisma},{provide:StudioGalleryService,useValue:{}},
 ]}).compile();
 const app:INestApplication=module.createNestApplication();
 app.use((req:any,_res:any,next:any)=>{const sub=req.get('x-fixture-user');if(sub)req.user={sub,role:'PARTICIPANT',...(req.get('x-fixture-role')==='participant'?{}:{customRoleId:'fixture-judge-role'})};next();});
 app.useGlobalGuards(new RolesGuard(module.get(Reflector),module.get(PrismaService)));
 app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));
 await app.init();
 try{
  const http=request(app.getHttpServer());
  const article={mode:'create',revision:catalogRevision(studio),title:'Готовая работа',url:'https://example.test/work',
   blocks:[{kind:'paragraph',text:'Заменили фронт и настроили сцену.'}]};
  await http.patch(workPath+'/document').send(article).expect(403);
  await http.patch(workPath+'/document').set('x-fixture-user',other).send(article).expect(404);
  catalogEnabled=false;
  await http.patch(workPath+'/document').set('x-fixture-user',owner).send(article).expect(404);
  expect(siteWrite).not.toHaveBeenCalled();
  catalogEnabled=true;

  const published=await http.patch(workPath+'/document').set('x-fixture-user',owner).send(article).expect(200);
  expect(published.body.profile.works).toEqual([expect.objectContaining({id:workId,title:article.title,articleFormat:2})]);
  const withdraw={action:'withdraw',revision:published.body.revision};
  await http.patch(workPath+'/visibility').set('x-fixture-user',other).send(withdraw).expect(404);
  expect(archiveWrite).not.toHaveBeenCalled();

  const hidden=await http.patch(workPath+'/visibility').set('x-fixture-user',owner).send(withdraw).expect(200);
  // Only the protected owner projection signals a verified empty portfolio explicitly.
  expect(hidden.body.profile.works).toEqual([]);
  expect(partners).toEqual([expect.objectContaining({studioProfile:expect.objectContaining({works:[]})})]);
  expect(profile.studioWorkArchive).toEqual([expect.objectContaining({id:workId,title:article.title,articleFormat:2})]);
  const restored=await http.patch(workPath+'/visibility').set('x-fixture-user',owner)
   .send({action:'restore',revision:hidden.body.revision}).expect(200);
  expect(restored.body.profile.works[0].id).toBe(workId);
  expect(roleLookup).not.toHaveBeenCalled();
  await http.patch('/studio-applications/admin/'+appId).set('x-fixture-user',owner).send({action:'ACCEPT',reason:''}).expect(403);
  expect(roleLookup).toHaveBeenCalledTimes(1);
  // A built-in PARTICIPANT owner still uses the normal route, without a custom role lookup.
  const edited=await http.patch(workPath+'/document').set('x-fixture-user',owner).set('x-fixture-role','participant')
   .send({...article,mode:'edit',revision:restored.body.revision,title:'Уточнённая работа'}).expect(200);
  expect(edited.body.profile.works[0].title).toBe('Уточнённая работа');
  await http.post(workPath+'/document').set('x-fixture-user',owner).send(article).expect(404);
  await http.put(workPath+'/visibility').set('x-fixture-user',owner).send(withdraw).expect(404);
  expect(siteWrite).toHaveBeenCalledTimes(4);
  expect(archiveWrite).toHaveBeenCalledTimes(2);
 }finally{await app.close();}
});
