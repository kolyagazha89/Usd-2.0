import {preparePopulatedStudioOwners,canonicalLegacyStudio,acceptedPublicFixtureCards,publicStudioFixtureLegal,openFixtureProfile,fixtureParticipantId} from './studio-public-owner-fixture';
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
import {StudioDiscussionController} from '../src/site-settings/studio-discussion.controller';
import {StudioDiscussionService} from '../src/site-settings/studio-discussion.service';
import {StudioCatalogController} from '../src/site-settings/studio-catalog.controller';
import {StudioCatalogService} from '../src/site-settings/studio-catalog.service';

const suite=process.env.USD_STUDIO_CATALOG_TEST==='1'?describe:describe.skip;
suite('paginated studio catalogue after incremental PostgreSQL 18 upgrade',()=>{
 const appId='a0000000-0000-4000-8000-000000000001',studioId='studio-'+appId;
 const work='e0000000-0000-4000-8000-000000000005',photo='b0000000-0000-4000-8000-000000000002',
  logo='d0000000-0000-4000-8000-000000000004',archive='c0000000-0000-4000-8000-000000000003';
 const owner='qa-studio-owner',other='qa-studio-other',admin='qa-studio-admin';
 const publicList='/studios/public',detail=publicList+'/'+studioId,publicWork=detail+'/works/project-1';
 const cabinet='/studio-applications/me/cabinet',photoPath='/studio-applications/public/'+studioId+'/photos/'+photo;
 const discussion='/studio-discussions/studios/'+studioId+'/works/project-1/discussion';
 const flag='USD_STUDIO_OWNER_VISIBILITY_ENABLED',prior=process.env[flag];
 let pg:PrismaService,app:INestApplication;
 const tokens:Record<string,string>={};
 beforeAll(async()=>{
  const url=new URL(process.env.DATABASE_URL??'');
  if(!['postgres:','postgresql:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)||
   url.pathname!=='/usd_studio_catalog_test'||url.search||url.hash)throw new Error('Disposable loopback studio catalogue fixture required');
  process.env[flag]='true';
  const module=await Test.createTestingModule({imports:[PrismaModule],controllers:[StudioCatalogController,StudioApplicationsController,SiteSettingsController,StudioDiscussionController],
   providers:[StudioCatalogService,StudioApplicationsService,SiteSettingsService,StudioGalleryService,StudioDiscussionService,
    {provide:MediaService,useValue:{readStudioPhoto:async()=>Buffer.from('synthetic-studio-photo')}}]}).compile();
  pg=module.get(PrismaService);app=module.createNestApplication();await pg.$connect();
  const [version]=await pg.$queryRaw<{number:string}[]>`SELECT current_setting('server_version_num') AS number`;
  if(Number(version.number)<180000||Number(version.number)>=190000||await pg.user.count()!==263||
   await pg.studioApplication.count()!==261||await pg.studioWorkComment.count()!==1)
   throw new Error('Run qa-studio-catalog-upgrade.mjs on an empty PG18 before this test');
  await preparePopulatedStudioOwners(pg);
  const jwt=new JwtService({secret:'disposable-studio-catalog-fixture'}),reflector=module.get(Reflector);
  app.useGlobalGuards(new JwtAuthGuard(jwt,reflector,pg),new RolesGuard(reflector,pg));
  app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));await app.init();
  for(const id of [owner,other,admin]){
   const fid='fixture-catalog-'+id;
   await pg.refreshSession.create({data:{familyId:fid,userId:id,expiresAt:new Date(Date.now()+900000),tokenHash:'fixture-'+id}});
   tokens[id]='Bearer '+jwt.sign({sub:id,fid},{issuer:process.env.JWT_ISSUER??'usd-2.0-api',audience:process.env.JWT_AUDIENCE??'usd-2.0-client',expiresIn:'15m'});
  }
 },40000);
 afterAll(async()=>{if(app)await app.close();if(prior===undefined)delete process.env[flag];else process.env[flag]=prior});
 it('reads >200 accepted studios with DB-side count, bounded pages and exact search, while refusing unpublished and ambiguous projections',async()=>{
  const http=request(app.getHttpServer());
  const first=(await http.get(publicList).expect(200).expect('Cache-Control','no-store')).body;
  expect(first).toMatchObject({protocol:1,enabled:true,page:0,pageSize:24,total:264,previousPage:null,nextPage:1,citiesTotal:3,nextCityPage:null});
  expect(first.cities).toEqual(expect.arrayContaining(['Тюмень','Екатеринбург','Москва']));
  expect(first.items).toHaveLength(24);expect(first.items.some((x:any)=>x.id===studioId)).toBe(false);
  let current=first;const ids:string[]=[];
  for(let page=0;page<=10;page++){
   if(page)current=(await http.get(publicList).query({page}).expect(200)).body;
   expect(current.total).toBe(264);expect(current.items.length).toBeLessThanOrEqual(24);
   ids.push(...current.items.map((row:any)=>row.id));
  }
  expect(ids).toHaveLength(264);expect(new Set(ids).size).toBe(264);expect(current.nextPage).toBeNull();
  expect(ids).toEqual(expect.arrayContaining([studioId,canonicalLegacyStudio.ipv6,canonicalLegacyStudio.both,canonicalLegacyStudio.long]));
  expect(ids).not.toContain('legacy-'+ 'x'.repeat(170));expect(ids).not.toContain('\u00a0');expect(ids).not.toContain('.');
  for(const manual of ['legacy-ipv6','manual-both','legacy-'+'x'.repeat(120)]){expect(ids).not.toContain(manual);expect((await http.get(publicList+'/'+manual).expect(200)).body.item).toBeNull()}
  const oldId=(await http.get(publicList+'/'+canonicalLegacyStudio.long).expect(200)).body.item;
  expect(oldId).toMatchObject({name:'Студия автозвука',isActive:true,isPublished:true});expect(oldId).not.toHaveProperty('description');
  await http.get(publicList+'/legacy-'+ 'x'.repeat(170)).expect(400);
  for(const id of ['official-studio','general-sponsor','draft-studio','invalid-studio','malformed-studio','ambiguous-studio','invalid-port','invalid-space','invalid-date',
   'studio-f0000000-0000-4000-8000-000000000006','studio-f0000000-0000-4000-8000-000000000007','studio-f0000000-0000-4000-8000-000000000008']){
   expect(ids).not.toContain(id);expect((await http.get(publicList+'/'+id).expect(200)).body.item).toBeNull();
  }
  const search=(await http.get(publicList).query({q:'  ЕлКА   '}).expect(200)).body;
  expect(search.total).toBe(2);expect(search.items.map((row:any)=>row.id)).toContain(studioId);
  const legacy=search.items.find((row:any)=>row.id===studioId);
  expect(legacy.studioProfile.works).toEqual([{id:'project-1',title:'Историческая работа',photos:[{id:photo,caption:'Фронт'}]}]);
  expect(legacy).toMatchObject({ownerVisibilityVersion:4,studioProfile:{logoPhotoId:logo}});
  expect(JSON.stringify(legacy)).not.toMatch(/rawUnknown|private-visibility-token|private-logo-token|Текст сохранён|articleBlocks/);
  const later=(await http.get(publicList).query({q:'Студия 001'}).expect(200)).body.items[0];
  expect(later.studioProfile.works).toEqual([{id:'project-2',title:'Второй проект с фото',photos:[{id:'b0000000-0000-4000-8000-000000000022',caption:'Фронт'}]}]);
  expect((await http.get(publicList+'/'+later.id+'/works/project-2').expect(200)).body.item.studioProfile.works[0]).toMatchObject({id:'project-2',title:'Второй проект с фото'});
  await http.get('/studio-applications/public/'+later.id+'/photos/b0000000-0000-4000-8000-000000000022').expect(200);
  const city=(await http.get(publicList).query({city:'ТЮМЕНЬ'}).expect(200)).body;
  expect(city.total).toBe(133);expect(city.items.every((item:any)=>item.studioProfile.city.toLocaleLowerCase('ru')==='тюмень')).toBe(true);
  const cityMatches=(await http.get(publicList+'/cities').query({q:'МОСК'}).expect(200)).body;
  expect(cityMatches).toMatchObject({total:1,items:['Москва'],nextPage:null});
  await http.get(publicList).query({page:-1}).expect(400);await http.get(publicList).query({page:'1.2'}).expect(400);
  await http.get(publicList).query({q:'a'.repeat(101)}).expect(400);
  expect((await http.get(publicList).query({page:1000}).expect(200)).body).toMatchObject({total:264,items:[],nextPage:null,previousPage:10});
  const duplicateCities=(await http.get(publicList+'/cities').expect(200)).body;
  expect(duplicateCities.total).toBe(3);expect(duplicateCities.items).not.toContain('Не показывать');
  // Duplicate checks include non-studio raw rows; gallery/discussion readers
  // still use the legacy first raw match. Remove just one GENERAL neighbour
  // in place, keeping the projected STUDIO row at its exact previous position.
  const mixed='studio-f0000000-0000-4000-8000-000000000008';
  const stored=(await pg.siteSettings.findUniqueOrThrow({where:{id:'default'}})).partners as any[];
  const before=await pg.studioCatalogEntry.findFirstOrThrow({where:{studioId:mixed}});expect(before.unambiguous).toBe(false);
  const isolated=stored.filter(row=>!(row.id===mixed&&row.tier==='GENERAL'));
  await pg.siteSettings.update({where:{id:'default'},data:{partners:isolated}});
  const after=await pg.studioCatalogEntry.findFirstOrThrow({where:{studioId:mixed}});
  expect(after.sourcePosition).toBe(before.sourcePosition);expect(after.payload).toEqual(before.payload);expect(after.unambiguous).toBe(true);
  expect((await http.get(publicList+'/'+mixed).expect(200)).body.item.id).toBe(mixed);
  expect((await http.get(publicList).expect(200)).body.total).toBe(265);
  await pg.siteSettings.update({where:{id:'default'},data:{partners:stored}});
  expect((await http.get(publicList+'/'+mixed).expect(200)).body.item).toBeNull();
  expect((await http.get(publicList).expect(200)).body.total).toBe(264);

 });
 it('preserves legacy work URLs, original photo and discussion topics, and the old reader while compact settings omit every studio work',async()=>{
  const http=request(app.getHttpServer());
  const old=(await http.get('/site-settings/public?view=site').expect(200)).body.settings;
  const prior=old.partners.find((row:any)=>row.id===studioId);
  const actual=(await http.get(detail).expect(200).expect('Cache-Control','no-store')).body.item;
  expect(actual).toEqual(prior);
  expect(actual.studioProfile.works[0]).toMatchObject({id:'project-1',title:'Историческая работа',photos:[{id:photo,caption:'Фронт'}]});
  expect(actual.photoUrl).toContain('api.usd-russia.ru/media/public-file/SITE_ASSET/qa-logo');
  const scoped=(await http.get(publicWork).expect(200)).body.item;
  expect(scoped.studioProfile.works).toHaveLength(1);expect(scoped.studioProfile.works[0]).toEqual(actual.studioProfile.works[0]);
  expect((await http.get(detail+'/works/nonexistent').expect(200)).body.item).toBeNull();
  for(const view of ['compact','compact-documents']){
   const compact=(await http.get('/site-settings/public?view='+view).expect(200)).body.settings;
   expect(compact.studioCatalog).toEqual({protocol:1});expect(compact.features.usdPro).toBe(true);
   expect(compact.partners.map((row:any)=>row.id)).toEqual(['general-sponsor','manual-both','official-studio']);
   expect(compact.partners[1]).toMatchObject({studioPlacement:'PARTNERS'});
   expect(compact.partners.every((row:any)=>!row.studioProfile)).toBe(true);
  }
  await http.get(photoPath).expect(200).expect('Cache-Control','no-store');
  await http.get('/studio-applications/public/'+studioId+'/photos/'+logo).expect(200);
  const state=(await http.get(discussion).expect(200)).body;
  expect(state).toMatchObject({likes:1,items:[{id:'old-comment',body:'Старый комментарий',likes:1}]});
  const commenter=await pg.user.findUniqueOrThrow({where:{id:other},select:{participantId:true}});
  expect(commenter.participantId).toBe('fixture-public-'+other);
  await pg.participant.update({where:{id:commenter.participantId!},data:{isPublic:false}});
  try{
   expect((await http.get(discussion).expect(200)).body).toMatchObject({likes:0,items:[]});
   expect(await pg.studioWorkComment.findUniqueOrThrow({where:{id:'old-comment'}})).toMatchObject({topic:studioId+':'+work,body:'Старый комментарий'});
   expect(await pg.studioWorkReaction.count({where:{topic:studioId+':'+work}})).toBe(1);
   expect(await pg.studioCommentReaction.count({where:{commentId:'old-comment'}})).toBe(1);
  }finally{await pg.participant.update({where:{id:commenter.participantId!},data:{isPublic:true}});}
  expect((await http.get(discussion).expect(200)).body).toEqual(state);
  const own=(await http.get(cabinet).set('Authorization',tokens[owner]).expect(200)).body.items[0];
  expect(own.profile.works[0].id).toBe(work);expect(own.archivedWorks).toEqual([{id:archive,title:'Архив не меняется'}]);
  expect((await http.get(cabinet).set('Authorization',tokens[other]).expect(200)).body.items).toEqual([]);
 });
 it('keeps new reader visibility in the same commit as actual owner mutation, old CMS edits and feature switch, retaining all history',async()=>{
  const http=request(app.getHttpServer());
  const own=async()=>(await http.get(cabinet).set('Authorization',tokens[owner]).expect(200)).body.items[0];
  const patch=(revision:string,hidden:boolean)=>http.patch(cabinet+'/'+studioId+'/visibility').set('Authorization',tokens[owner]).send({revision,hidden}).expect(200);
  const before=await own();await patch(before.revision,true);
  expect((await http.get(detail).expect(200)).body.item).toBeNull();
  expect((await http.get(publicWork).expect(200)).body.item).toBeNull();
  expect((await http.get(publicList).expect(200)).body.total).toBe(263);
  await http.get(photoPath).expect(404);await http.get(discussion).expect(404);
  const hidden=await own();expect(hidden.profile.works[0].id).toBe(work);expect(hidden.archivedWorks).toHaveLength(1);
  const restored=(await patch(hidden.revision,false)).body;
  expect((await http.get(detail).expect(200)).body.item.ownerVisibilityVersion).toBe(6);
  expect((await http.get(publicList).expect(200)).body.total).toBe(264);
  await http.get(photoPath).expect(200);expect((await http.get(discussion).expect(200)).body.likes).toBe(1);
  // Simulate older API code writing only the source column. The DB trigger
  // must update projection without the new service being involved at all.
  await pg.$executeRaw`UPDATE "SiteSettings" SET partners=jsonb_set(partners,'{1,isPublished}','false') WHERE id='default'`;
  expect((await http.get(detail).expect(200)).body.item).toBeNull();
  await http.get(photoPath).expect(404);await http.get(discussion).expect(404);
  await pg.$executeRaw`UPDATE "SiteSettings" SET partners=jsonb_set(partners,'{1,isPublished}','true') WHERE id='default'`;
  expect((await http.get(detail).expect(200)).body.item).not.toBeNull();
  const feature=(enabled:boolean)=>http.patch('/site-settings').set('Authorization',tokens[admin]).send({featureControls:{usdPro:enabled}}).expect(200);
  await feature(false);
  expect((await http.get(publicList).expect(200)).body).toMatchObject({enabled:false,total:0,items:[],cities:[]});
  expect((await http.get(detail).expect(200)).body).toMatchObject({enabled:false,item:null});
  await http.get(discussion).expect(404);await feature(true);
  expect((await http.get(publicList).expect(200)).body.total).toBe(264);
  expect((await own()).profile.works[0].id).toBe(work);
  expect(await pg.studioWorkReaction.count({where:{topic:studioId+':'+work}})).toBe(1);
  expect(await pg.studioWorkComment.findUniqueOrThrow({where:{id:'old-comment'}})).toMatchObject({topic:studioId+':'+work,body:'Старый комментарий'});
  const appProfile=(await pg.studioApplication.findUniqueOrThrow({where:{id:appId}})).profile;
  expect(appProfile).toMatchObject({studioWorkArchive:[{id:archive,title:'Архив не меняется'}],studioLogoUploads:[{id:logo,contentType:'image/png'}]});
  expect(restored.profile.works[0].photos[0].id).toBe(photo);
 });
 it('retains the existing enrollment guard until safe catalogue cutover; no new publication at scale from this foundation alone',async()=>{
  const http=request(app.getHttpServer());
  const submitted=(await http.post('/studio-applications/me').set('Authorization',tokens[other]).send({name:'Новая заявка',city:'Москва',services:['Установка'],contactUrl:'https://example.test/new',acknowledged:true}).expect(201)).body;
  expect(submitted.state).toBe('PENDING');
  await http.patch('/studio-applications/admin/'+submitted.id).set('Authorization',tokens[admin]).send({action:'ACCEPT',reason:'Контакт проверен'}).expect(409);
  expect((await pg.studioApplication.findUniqueOrThrow({where:{id:submitted.id}})).state).toBe('PENDING');
  expect((await http.get(publicList).expect(200)).body.total).toBe(264);
 });
});
