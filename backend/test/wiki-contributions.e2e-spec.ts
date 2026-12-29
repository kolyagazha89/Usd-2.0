import {ValidationPipe,type INestApplication} from '@nestjs/common';
import {Reflector} from '@nestjs/core';
import {JwtService} from '@nestjs/jwt';
import {Test} from '@nestjs/testing';
import request from 'supertest';
import {randomUUID} from 'node:crypto';
import {JwtAuthGuard} from '../src/auth/jwt-auth.guard';
import {RolesGuard} from '../src/auth/roles.guard';
import {PrismaModule} from '../src/prisma/prisma.module';
import {PrismaService} from '../src/prisma/prisma.service';
import {MediaService} from '../src/media/media.service';
import {WikiContributionController} from '../src/wiki-contributions/wiki-contributions.controller';
import {WikiContributionService} from '../src/wiki-contributions/wiki-contributions.service';
import {SiteSettingsController} from '../src/site-settings/site-settings.controller';
import {SiteSettingsService} from '../src/site-settings/site-settings.service';

const suite=process.env.USD_WIKI_CONTRIBUTIONS_TEST==='1'?describe:describe.skip;
suite('Wiki contribution moderation with PostgreSQL 18',()=>{
 let pg:PrismaService,app:INestApplication,service:WikiContributionService;
 let beforeRead:(()=>Promise<void>)|undefined;
 const actor='wiki-author',other='wiki-other',admin='wiki-admin',closed='wiki-closed';
 const authorId='wiki-participant',closedId='wiki-closed-participant';
 const legal={legalApproved:true,legalVersion:'1',documents:{photoProfileConsent:{targetId:'legal-document-photoProfileConsent-wiki-fixture',url:'https://example.test/consent'}}};
 const consent={isPublic:true,publicationConsent:{identity:true},publicationConsentAt:new Date(),publicationConsentVersion:'publication-v1@legal-document-photoProfileConsent-wiki-fixture'};
 const legacy=[{id:'legacy',title:'Прежняя статья Wiki',body:'Наследие',wiki:{author:'Редакция',topic:'BASICS',reviewedOn:'2026-01-01',sources:[{label:'Источник',href:'https://example.test/legacy'}]},isPublished:true,publishedAt:'2026-01-01'}];
 const tokens:Record<string,string>={},objects=new Map<string,Buffer>();
 const bytes=Buffer.from('synthetic image only');
 const draft=(title:string,asset?:string,sources=true)=>({title,excerpt:'Проверяемая инструкция',topic:'INSTALLATION',blocks:[{kind:'paragraph',text:'Ёмкость системы',runs:[{text:'Ёмкость',bold:true},{text:' системы'}]},...(asset?[{kind:'image',assetId:asset,alt:'Схема установки',caption:'Фото'}]:[])],sources:sources?[{label:'Руководство',href:'https://example.test/source'}]:[]});
 beforeAll(async()=>{
  const url=new URL(process.env.DATABASE_URL??'');
  if(!['127.0.0.1','localhost'].includes(url.hostname)||url.pathname!=='/usd_wiki_contributions_test'||url.search||url.hash)throw Error('Empty loopback Wiki test required');
  const compiled=await Test.createTestingModule({imports:[PrismaModule],controllers:[WikiContributionController,SiteSettingsController],providers:[WikiContributionService,SiteSettingsService,
   {provide:MediaService,useValue:{writeStudioPhoto:async(key:string,data:Buffer)=>{objects.set(key,data)},readStudioPhoto:async(key:string)=>{if(beforeRead)await beforeRead();return objects.get(key)}}}]}).compile();
  pg=compiled.get(PrismaService);service=compiled.get(WikiContributionService);await pg.$connect();
  const [v]=await pg.$queryRaw<{number:string}[]>`SELECT current_setting('server_version_num') AS number`;
  if(!v.number.startsWith('18')||await pg.user.count()||await pg.wikiContribution.count())throw Error('Empty PostgreSQL18 required');
  app=compiled.createNestApplication();
  const jwt=new JwtService({secret:'disposable-wiki-contributions-fixture'}),reflector=compiled.get(Reflector);
  app.useGlobalGuards(new JwtAuthGuard(jwt,reflector,pg),new RolesGuard(reflector,pg));
  app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));
  await app.init();
  await pg.participant.createMany({data:[{id:authorId,firstName:'Иван',lastName:'Тест',...consent},{id:closedId,firstName:'Закрытый',lastName:'Профиль',...consent,isPublic:false}]});
  for(const id of [actor,other,admin,closed]){
   await pg.user.create({data:{id,email:id+'@example.invalid',role:id===admin?'ADMIN':'PARTICIPANT',passwordHash:'fixture',emailVerifiedAt:new Date(),participantId:id===actor?authorId:id===closed?closedId:null}});
   const fid='family-'+id;
   await pg.refreshSession.create({data:{familyId:fid,userId:id,expiresAt:new Date(Date.now()+900000),tokenHash:'fixture-'+id}});
   tokens[id]='Bearer '+jwt.sign({sub:id,fid},{issuer:process.env.JWT_ISSUER??'usd-2.0-api',audience:process.env.JWT_AUDIENCE??'usd-2.0-client',expiresIn:'15m'});
  }
  await pg.siteSettings.upsert({where:{id:'default'},update:{navigation:{featureControls:{wiki:true}},legal,news:legacy},create:{id:'default',branding:{},homepage:{},stream:{},liveResults:{},navigation:{featureControls:{wiki:true}},contacts:{},social:{},seo:{},legal,footer:{},registration:{},partners:[],news:legacy}});
 },40000);
 afterAll(async()=>{if(app)await app.close();else if(pg)await pg.$disconnect()});

 it('scopes CMS news and revisions to permanent ADMIN authority, preserving hidden rows across delegated replacement',async()=>{
  const http=request(app.getHttpServer()),auth=(r:request.Test,id:string)=>r.set('Authorization',tokens[id]);
  const view=(id:string)=>auth(http.get('/site-settings'),id);
  const patch=(id:string,body:any)=>auth(http.patch('/site-settings'),id).send(body);
  const viewUpdate=await pg.role.create({data:{key:'fixture-news-editor',name:'Fixture news editor',permissions:{siteSettings:['view','update']}}});
  const wildcard=await pg.role.create({data:{key:'fixture-news-wildcard',name:'Fixture wildcard',permissions:{siteSettings:['*']}}});
  const ordinary={id:'ordinary-news',title:'Обычная новость',body:'Текст',isPublished:false,wiki:null};
  const privateWiki={id:'private-wiki',title:'PRIVATE DRAFT',body:'Скрытый текст',isPublished:false,wiki:{author:'Секрет'},photoUrl:'/media/public-file/SITE_ASSET/news-private-wiki'};
  const malformedWiki={id:'malformed-wiki',title:'PRIVATE LEGACY',body:'Скрытый текст',isPublished:false,wiki:false};
  const legacyAlias={id:'legacy-alias',title:'PRIVATE ALIAS',body:'Скрытый текст',isPublished:false,type:'WIKI'};
  const hidden=[...legacy,privateWiki,malformedWiki,legacyAlias];
  const baseline=[legacy[0],ordinary,privateWiki,malformedWiki,legacyAlias];
  await pg.siteSettings.update({where:{id:'default'},data:{news:baseline}});
  await pg.user.update({where:{id:other},data:{customRoleId:viewUpdate.id}});
  await pg.user.update({where:{id:closed},data:{customRoleId:wildcard.id}});
  try{
   const adminBefore=(await view(admin).expect(200).expect('Cache-Control','private, no-store')).body.settings;
   expect(adminBefore.news).toEqual(baseline);
   const scopedResponse=await view(other).expect(200),scoped=scopedResponse.body.settings;
   expect(scoped.news).toEqual([ordinary]);expect(scopedResponse.headers['cache-control']).toBe('private, no-store');expect(scoped._newsRevision).not.toBe(adminBefore._newsRevision);
   expect((await view(closed).expect(200)).body.settings.news).toEqual([ordinary]);
   await view(actor).expect(403);
   await pg.role.update({where:{id:viewUpdate.id},data:{permissions:{siteSettings:['view']}}});
   expect((await view(other).expect(200)).body.settings.news).toEqual([ordinary]);
   await patch(other,{news:[],_newsRevision:scoped._newsRevision}).expect(403);
   await pg.role.update({where:{id:viewUpdate.id},data:{permissions:{siteSettings:['update']}}});
   await view(other).expect(403);
   await patch(other,{news:[{...ordinary,id:'private-wiki'}],_newsRevision:scoped._newsRevision}).expect(403);
   await pg.role.update({where:{id:viewUpdate.id},data:{permissions:{siteSettings:['view','update']}}});
   for(const id of [other,closed]){
    for(const attack of [
     {...ordinary,id:'private-wiki',title:'Подмена'},
     {...ordinary,id:'PRIVATE-WIKI',wiki:null},
     {...ordinary,id:'new-wiki',wiki:{author:'Fake'}},
     {...ordinary,id:'new-false',wiki:false},
     {...ordinary,id:'alias',type:'WiKi'},
     {...ordinary,id:'cover-alias',photoUrl:'https://example.test/media/public-file/SITE_ASSET/news-private-wiki'},
    ])await patch(id,{news:[ordinary,attack],_newsRevision:scoped._newsRevision,_newsWriterVersion:2}).expect(403);
    await patch(id,{featureControls:{wiki:false}}).expect(403);
   }
   expect((await view(admin).expect(200)).body.settings.news).toEqual(baseline);
   // A concurrent ADMIN-only draft change does not cause a stale ordinary
   // writer to delete it, and does not expose a digest of hidden content.
   const changedPrivate={...privateWiki,title:'PRIVATE CHANGED'};
   const adminRows=adminBefore.news.map((row:any)=>row.id===privateWiki.id?{...row,title:changedPrivate.title}:row);
   await patch(admin,{news:adminRows,_newsRevision:adminBefore._newsRevision,_newsWriterVersion:2}).expect(200);
   expect((await view(other).expect(200)).body.settings._newsRevision).toBe(scoped._newsRevision);
   const newOrdinary={id:'ordinary-new',title:'Новая новость',body:'Текст',isPublished:false,wiki:null};
   const saved=(await patch(other,{news:[{...ordinary,title:'Обновление'},newOrdinary],_newsRevision:scoped._newsRevision,_newsWriterVersion:2,
    featureControls:{wiki:true,sportShowcase:false}}).expect(200).expect('Cache-Control','private, no-store')).body.settings;
   expect(saved.news).toEqual([{...ordinary,title:'Обновление'},newOrdinary]);
   expect(saved.featureControls.wiki).toBe(true);
   expect(saved.featureControls.sportShowcase).toBe(false);
   const all=(await view(admin).expect(200)).body.settings.news;
   expect(all).toEqual([legacy[0],{...ordinary,title:'Обновление'},changedPrivate,malformedWiki,legacyAlias,newOrdinary]);
   await patch(closed,{news:[],_newsRevision:scoped._newsRevision,_newsWriterVersion:2}).expect(409);
   const removed=(await patch(closed,{news:[],_newsRevision:saved._newsRevision,_newsWriterVersion:2}).expect(200)).body.settings;
   expect(removed.news).toEqual([]);
   expect((await view(admin).expect(200)).body.settings.news).toEqual([legacy[0],changedPrivate,malformedWiki,legacyAlias]);
  }finally{
   await pg.siteSettings.update({where:{id:'default'},data:{news:legacy,navigation:{featureControls:{wiki:true}}}});
   await pg.user.updateMany({where:{id:{in:[other,closed]}},data:{customRoleId:null}});
  }
 },30000);

 it('moderates real author, private assets and concurrent revision without touching published or legacy data',async()=>{
  const http=request(app.getHttpServer()),auth=(r:request.Test,id=actor)=>r.set('Authorization',tokens[id]);
  const requestKey=randomUUID(),create=(key=requestKey,id=actor)=>auth(http.post('/wiki/me'),id).send({requestKey:key});
  await http.post('/wiki/me').send({requestKey}).expect(401);
  await create(randomUUID(),closed).expect(403);await create(randomUUID(),other).expect(403);await create(randomUUID(),admin).expect(403);
  const created=(await create().expect(201)).body,id=created.id;
  expect((await create().expect(201)).body.id).toBe(id);
  expect(await pg.wikiContribution.count()).toBe(1);
  const path='/wiki/me/'+id,pub='/wiki/public/'+id,review='/wiki/admin/'+id;
  await auth(http.get(path),other).expect(404);
  await http.get(pub).expect(404);
  const save=(revision:number,value:unknown)=>auth(http.patch(path)).send({revision,draft:value});
  const submit=(revision:number)=>auth(http.post(path+'/submit')).send({revision});
  const decide=(revision:number,action:string,extra={})=>auth(http.patch(review),admin).send({revision,action,...extra});
  await save(1,{...draft('Черновик'),author:'Fake'}).expect(400);
  const uploaded=(await auth(http.post(path+'/photos')).attach('file',bytes,{filename:'fixture.png',contentType:'image/png'}).expect(201)).body.id;
  const privateUpload=(await auth(http.post(path+'/photos')).attach('file',Buffer.from('private unreferenced synthetic photo'),{filename:'private.png',contentType:'image/png'}).expect(201)).body.id;
  await auth(http.get(path+'/photos/'+privateUpload)).expect(200).expect('Cache-Control','private, no-store');
  await auth(http.get(path+'/photos/'+privateUpload),other).expect(404);
  await auth(http.get(path+'/photos/'+uploaded)).expect(200).expect('Cache-Control','private, no-store');
  await auth(http.get(path+'/photos/'+uploaded),other).expect(404);
  await auth(http.get(review+'/photos/'+uploaded),admin).expect(404);
  await http.get(pub+'/photos/'+uploaded).expect(404);
  await save(1,draft('Подмена',randomUUID())).expect(400);
  const citationDraft={...draft('Аудиосистема',uploaded,false),sources:[{label:'Руководство',href:''},{label:'',href:'https://example.test/source'}]};
  await save(1,{...citationDraft,sources:[{label:'',href:'http://example.test/source'}]}).expect(400);
  const incomplete=(await save(1,citationDraft).expect(200)).body;
  expect(incomplete.draft.sources).toEqual(citationDraft.sources);
  expect((await auth(http.get(path)).expect(200)).body.draft.sources).toEqual(citationDraft.sources);
  await submit(incomplete.revision).expect(400);
  const saved=(await save(incomplete.revision,draft('Аудиосистема',uploaded)).expect(200)).body;
  await save(incomplete.revision,draft('Устаревший текст')).expect(409);
  const submitted=(await submit(saved.revision).expect(201)).body;
  await submit(saved.revision).expect(409);
  const noticeKey=`wiki-review:${id}:${submitted.revision}`;
  expect(await pg.adminNotification.findUnique({where:{eventKey:noticeKey}})).toMatchObject({kind:'WIKI_REVIEW',sourceId:id,path:'/admin/wiki?tab=moderation',completedAt:null});
  await save(submitted.revision,draft('Подмена проверки')).expect(409);
  await auth(http.get('/wiki/admin'),other).expect(403);
  const queue=(await auth(http.get('/wiki/admin'),admin).expect(200)).body;
  expect(queue.items).toHaveLength(1);expect(queue.items[0].author).toEqual({name:'Тест Иван',participantId:authorId});
  await auth(http.get(review+'/photos/'+uploaded),admin).expect(200);
  // An uploaded file absent from the immutable submitted document is author-only,
  // even when an admin knows its ID and is reviewing this same article.
  await auth(http.get(review+'/photos/'+privateUpload),admin).expect(404);
  await http.get(pub+'/photos/'+privateUpload).expect(404);
  await auth(http.get(path+'/photos/'+privateUpload)).expect(200).expect('Cache-Control','private, no-store');
  await decide(submitted.revision,'ACCEPT').expect(400);
  await decide(submitted.revision,'RETURN').expect(400);
  // A slow storage fetch authorized for a particular review must not survive
  // the editor returning that revision to the author.
  let reviewReadStart!:()=>void,reviewReadRelease!:()=>void;
  const reviewStarted=new Promise<void>(r=>reviewReadStart=r),reviewReleased=new Promise<void>(r=>reviewReadRelease=r);
  beforeRead=async()=>{reviewReadStart();await reviewReleased};
  const slowReviewPhoto=auth(http.get(review+'/photos/'+uploaded),admin).then(result=>result);
  await reviewStarted;
  const returned=await (async()=>{try{return (await decide(submitted.revision,'RETURN',{reason:'Проверьте источник'}).expect(200)).body;}finally{reviewReadRelease();beforeRead=undefined;}})();
  expect((await slowReviewPhoto).status).toBe(404);
  await auth(http.get(review+'/photos/'+uploaded),admin).expect(404);
  await auth(http.get(path+'/photos/'+uploaded)).expect(200).expect('Cache-Control','private, no-store');
  expect(returned.decisionReason).toBe('Проверьте источник');
  expect((await pg.adminNotification.findUniqueOrThrow({where:{eventKey:noticeKey}})).completedAt).toBeInstanceOf(Date);
  const revised=(await save(returned.revision,draft('Аудиосистема',uploaded)).expect(200)).body;
  const submittedAgain=(await submit(revised.revision).expect(201)).body;
  const concurrent=await Promise.all([decide(submittedAgain.revision,'ACCEPT',{sourcesChecked:true}),decide(submittedAgain.revision,'ACCEPT',{sourcesChecked:true})]);
  expect(concurrent.map(r=>r.status).sort()).toEqual([200,409]);
  const approved=concurrent.find(r=>r.status===200)!.body;
  const published=(await http.get(pub).expect(200).expect('Cache-Control','no-store')).body;
  expect(published).toMatchObject({title:'Аудиосистема',authorParticipantId:authorId,wiki:{author:'Тест Иван',sources:[{href:'https://example.test/source'}]},blocks:[{kind:'paragraph',runs:[{text:'Ёмкость',bold:true},{text:' системы'}]},{assetId:uploaded}]});
  expect(published).not.toHaveProperty('draft');expect(published).not.toHaveProperty('authorUserId');
  await http.get(pub+'/photos/'+uploaded).expect(200).expect('Cache-Control','no-store');
  await auth(http.get(review+'/published'),other).expect(403);
  await auth(http.get(review+'/published/photos/'+uploaded),other).expect(403);
  const approvedReview=(await auth(http.get(review+'/published'),admin).expect(200).expect('Cache-Control','private, no-store')).body;
  expect(approvedReview).toMatchObject({id,revision:approved.revision,publishedRevision:approved.revision,draft:{title:'Аудиосистема'}});
  await auth(http.get(review+'/published/photos/'+uploaded),admin).expect(200);
  await auth(http.get(review+'/published/photos/'+privateUpload),admin).expect(404);
  // Object storage can be slow. A closure after initial authorization must
  // not leak the image when the public response is finally sent.
  let startRead!:()=>void,releaseRead!:()=>void;
  const started=new Promise<void>(r=>startRead=r),released=new Promise<void>(r=>releaseRead=r);
  beforeRead=async()=>{startRead();await released};
  const slowPhoto=http.get(pub+'/photos/'+uploaded).then(result=>result);
  await started;
  await pg.participant.update({where:{id:authorId},data:{isPublic:false}});
  releaseRead();expect((await slowPhoto).status).toBe(404);beforeRead=undefined;
  await pg.participant.update({where:{id:authorId},data:{isPublic:true}});

  const search=(q:string)=>http.get('/wiki/public').query({q}).expect(200);
  expect((await search('емкость')).body.items.map(x=>x.id)).toEqual([id]);
  expect((await search('ТЕСТ ИВАН')).body.items.map(x=>x.id)).toEqual([id]);
  await pg.participant.update({where:{id:authorId},data:{firstName:'\u00a0\u2003'}});
  await http.get(pub).expect(404);await http.get(pub+'/photos/'+uploaded).expect(404);
  expect((await search('емкость')).body).toMatchObject({items:[],hasMore:false});
  expect(await pg.wikiContribution.count({where:{id}})).toBe(1);
  await pg.participant.update({where:{id:authorId},data:{firstName:'Иван',publicationRestrictions:'\u00a0\u2003'}});
  expect((await search('емкость')).body.items.map(x=>x.id)).toEqual([id]);
  await http.get(pub).expect(200);
  await pg.participant.update({where:{id:authorId},data:{publicationRestrictions:null}});
  const temporaryEdit=(await save(approved.revision,draft('Отмена рабочей редакции',privateUpload)).expect(200)).body;
  const immutable=(await pg.wikiContribution.findUniqueOrThrow({where:{id}}));
  expect((await auth(http.get(review+'/published'),admin).expect(200)).body.draft).toEqual(approvedReview.draft);
  await auth(http.get(review+'/published/photos/'+privateUpload),admin).expect(404);
  await auth(http.post(path+'/revert'),other).send({revision:temporaryEdit.revision}).expect(404);
  await auth(http.post(path+'/revert')).send({revision:approved.revision}).expect(409);
  const reverted=(await auth(http.post(path+'/revert')).send({revision:temporaryEdit.revision}).expect(201)).body;
  expect(reverted).toMatchObject({state:'PUBLISHED',draft:approvedReview.draft,revision:temporaryEdit.revision+1});
  const afterRevert=await pg.wikiContribution.findUniqueOrThrow({where:{id}});
  for(const field of ['published','publishedRevision','publishedAt','publishedReviewedAt','publishedSearchKey','withdrawn'] as const)expect(afterRevert[field]).toEqual(immutable[field]);
  expect((await http.get(pub).expect(200)).body).toEqual(published);
  const edit=(await save(reverted.revision,draft('Новая редакция')).expect(200)).body;
  expect((await http.get(pub).expect(200)).body).toEqual(published);
  expect((await search('Новая редакция')).body.items).toEqual([]);
  const second=(await submit(edit.revision).expect(201)).body;
  await auth(http.post(path+'/revert')).send({revision:second.revision}).expect(409);
  const rejected=(await decide(second.revision,'REJECT',{reason:'Проверьте новую редакцию'}).expect(200)).body;
  expect(rejected).toMatchObject({state:'REJECTED',decisionReason:'Проверьте новую редакцию'});
  expect((await http.get(pub).expect(200)).body).toEqual(published);
  const repaired=(await save(rejected.revision,draft('Новая редакция')).expect(200)).body;
  const resubmitted=(await submit(repaired.revision).expect(201)).body;
  const secondApproved=(await decide(resubmitted.revision,'ACCEPT',{sourcesChecked:true}).expect(200)).body;
  const newest=(await http.get(pub).expect(200)).body;
  expect(newest.title).toBe('Новая редакция');expect(newest.publishedAt).toBe(published.publishedAt);
  await http.get(pub+'/photos/'+uploaded).expect(404);
  const adminPublished=(await auth(http.get('/wiki/admin/published'),admin).expect(200)).body.items;
  expect(adminPublished[0]).toMatchObject({id,revision:secondApproved.revision,title:'Новая редакция'});
  await auth(http.post(review+'/withdraw'),admin).send({revision:approved.revision,reason:'Снять'}).expect(409);
  const withdrawn=(await auth(http.post(review+'/withdraw'),admin).send({revision:secondApproved.revision,reason:'Нужна повторная проверка'}).expect(201)).body;
  expect(withdrawn).toMatchObject({withdrawn:true,hasPublished:false,state:'RETURNED'});
  expect((await pg.wikiContribution.findUniqueOrThrow({where:{id}})).published).toMatchObject({title:'Новая редакция'});
  await http.get(pub).expect(404);expect((await search('')).body.items).toEqual([]);
  const restoredDraft=(await save(withdrawn.revision,draft('Новая редакция')).expect(200)).body;
  const restoredSubmission=(await submit(restoredDraft.revision).expect(201)).body;
  await decide(restoredSubmission.revision,'ACCEPT',{sourcesChecked:true}).expect(200);
  await http.get(pub).expect(200);
  const unused=(await create(randomUUID()).expect(201)).body;
  await auth(http.post('/wiki/me/'+unused.id+'/discard'),other).send({revision:unused.revision}).expect(404);
  await auth(http.post('/wiki/me/'+unused.id+'/discard')).send({revision:unused.revision}).expect(201);
  expect((await pg.wikiContribution.findUniqueOrThrow({where:{id:unused.id}})).state).toBe('DISCARDED');
  expect((await auth(http.get('/wiki/me')).expect(200)).body.items.some(x=>x.id===unused.id)).toBe(false);
  const first=(await create(randomUUID()).expect(201)).body,secondDraft=(await create(randomUUID()).expect(201)).body;
  // 119 ledger records before two independent article uploads; shared author
  // lock must prevent both transactions from exceeding the daily budget.
  const existingUploads=await pg.wikiContributionPhoto.count({where:{contribution:{authorUserId:actor}}});
  expect(existingUploads).toBe(2);
  await pg.wikiContributionPhoto.createMany({data:Array.from({length:119-existingUploads},(_,i)=>({id:randomUUID(),contributionId:i%2?first.id:secondDraft.id,contentType:'image/png'}))});
  const limited=await Promise.all([first,secondDraft].map(x=>auth(http.post('/wiki/me/'+x.id+'/photos')).attach('file',bytes,{filename:'fixture.png',contentType:'image/png'})));
  expect(limited.map(r=>r.status).sort()).toEqual([201,429]);
  await http.get('/wiki/public?q=one&q=two').expect(400);
  const thread=randomUUID(),promotion={authorUserId:actor,authorParticipantId:authorId,sourceThreadId:thread,reviewerUserId:admin,
   draft:{title:'Материал из обсуждения',excerpt:'',topic:'MEASUREMENTS',blocks:[{kind:'paragraph',text:'Ответ автора'}],sources:[{label:'Тема форума',href:'https://usd-russia.ru/news?feed=wiki&view=forum&thread='+thread}]}};
  const promoted=await pg.$transaction(tx=>service.createDraftForAuthor(tx,promotion));
  expect(await pg.$transaction(tx=>service.createDraftForAuthor(tx,promotion))).toEqual(promoted);
  expect((await pg.wikiContribution.findUniqueOrThrow({where:{id:promoted.id}})).state).toBe('DRAFT');
  await http.get('/wiki/public/'+promoted.id).expect(404);
  await expect(pg.$transaction(tx=>service.createDraftForAuthor(tx,{...promotion,sourceThreadId:randomUUID(),reviewerUserId:other}))).rejects.toThrow();
  await auth(http.post('/wiki/me/'+promoted.id+'/discard')).send({revision:promoted.revision}).expect(201);
  await expect(pg.$transaction(tx=>service.createDraftForAuthor(tx,promotion))).rejects.toThrow(/архивировал черновик/);
  expect(await pg.wikiContribution.count({where:{sourceThreadId:thread}})).toBe(1);

  await pg.participant.update({where:{id:authorId},data:{isPublic:false}});
  await http.get(pub).expect(404);expect((await search('')).body.items).toEqual([]);
  expect((await auth(http.get(path)).expect(200)).body.canWrite).toBe(false);
  expect((await auth(http.get(review+'/published'),admin).expect(200)).body.draft.title).toBe('Новая редакция');
  await auth(http.get(path+'/photos/'+privateUpload)).expect(200).expect('Cache-Control','private, no-store');
  await http.get(pub+'/photos/'+privateUpload).expect(404);
  await pg.participant.update({where:{id:authorId},data:{isPublic:true}});
  await pg.siteSettings.update({where:{id:'default'},data:{navigation:{featureControls:{wiki:false}}}});
  await http.get(pub).expect(404);expect((await search('')).body.enabled).toBe(false);
  expect((await auth(http.get(path)).expect(200)).body.draft.title).toBe('Новая редакция');
  expect((await auth(http.get(review+'/published'),admin).expect(200)).body.draft.title).toBe('Новая редакция');
  expect(await pg.adminNotification.count({where:{kind:'WIKI_REVIEW',sourceId:id,completedAt:null}})).toBe(0);
  await auth(http.get(path+'/photos/'+privateUpload)).expect(200).expect('Cache-Control','private, no-store');
  await auth(http.get(review+'/photos/'+privateUpload),admin).expect(404);
  await create(randomUUID()).expect(403);
  expect((await pg.siteSettings.findUniqueOrThrow({where:{id:'default'}})).news).toEqual(legacy);
  expect(await pg.auditLog.count({where:{entity:'WikiContribution',entityId:id,action:'WIKI_ACCEPT'}})).toBe(3);
  await pg.siteSettings.update({where:{id:'default'},data:{navigation:{featureControls:{wiki:true}}}});
  await http.get(pub).expect(200);
  // FK deletion is additive and fail-closed; private content is not attributed to an unrelated user.
  await pg.user.update({where:{id:actor},data:{participantId:null}});
  await http.get(pub).expect(404);
 });
});
