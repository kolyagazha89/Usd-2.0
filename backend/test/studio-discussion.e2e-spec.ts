import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { JwtAuthGuard } from '../src/auth/jwt-auth.guard';
import { RolesGuard } from '../src/auth/roles.guard';
import { StudioDiscussionController } from '../src/site-settings/studio-discussion.controller';
import { StudioDiscussionService } from '../src/site-settings/studio-discussion.service';
import { PrismaModule } from '../src/prisma/prisma.module';
import { PrismaService } from '../src/prisma/prisma.service';

const suite = process.env.USD_STUDIO_DISCUSSION_TEST === '1' ? describe : describe.skip;
suite('studio work discussion HTTP API on disposable PostgreSQL 18', () => {
  const owner = 'social-owner', reader = 'social-reader', reporter = 'social-reporter', admin = 'social-admin';
  const studioId='studio-620a890e-da82-4c28-a7a2-306a05bacfba', workId='02ac70f8-8846-4564-9ed0-9f737704d1a1', terms = 'legal-document-photoProfileConsent-social-fixture';
  const consent = { identity: true, car: true, carPhoto: true };
  const secondary={id:'02ac70f8-8846-4564-9ed0-9f737704d1a2',title:'Другой проект',url:'https://example.test/other'};
  const work={id:workId,title:'Настройка звука',url:'https://example.test/work'};
  const studio={id:studioId,name:'Тестовая мастерская',tier:'STUDIO',isActive:true,isPublished:true,
    studioProfile:{city:'Тюмень',services:['Настройка DSP'],verifiedOn:'2025-01-01',contactUrl:'https://example.test/contact',works:[work,secondary]}};
  const tokens: Record<string, string> = {};
  const auth = (actor: string) => `Bearer ${tokens[actor]}`;
  let app: INestApplication;
  let db: PrismaService;

  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL ?? '');
    if (!['postgres:', 'postgresql:'].includes(url.protocol) || !['127.0.0.1', 'localhost'].includes(url.hostname) ||
        url.pathname !== '/usd_studio_discussion_test' || url.search || url.hash) {
      throw new Error('Disposable loopback usd_studio_discussion_test database required');
    }
    const module = await Test.createTestingModule({ imports: [PrismaModule], controllers:[StudioDiscussionController], providers:[StudioDiscussionService] }).compile();
    db = module.get(PrismaService);
    app = module.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await db.$connect();
    const [row] = await db.$queryRaw<Array<{ version: string }>>`SELECT current_setting('server_version_num') AS version`;
    if (Number(row.version) < 180000 || Number(row.version) >= 190000) throw new Error('PostgreSQL 18 required');
    if (await db.user.count() || await db.participant.count() || await db.garageJournalEntry.count()) {
      throw new Error('Database must be an empty fixture');
    }
    const jwt = new JwtService({ secret: 'social-fixture-local-signing-key-not-for-production' });
    const reflector = module.get(Reflector);
    app.useGlobalGuards(new JwtAuthGuard(jwt, reflector, db), new RolesGuard(reflector, db));
    await app.init();
    await db.siteSettings.update({ where: { id: 'default' }, data: {
      navigation: { featureControls: { usdPro: true,communityFollows:false } },
      partners:[studio],
      legal: { legalApproved: true, legalVersion: '1', documents: { photoProfileConsent: { targetId: terms, url: '/test/consent' } } },
    } });
    // Exercise the real custom-role guard used for judges in production. A
    // competition permission must not be required for personal discussion.
    const judgeRole = await db.role.create({ data: {
      key: 'social-fixture-judge', name: 'Social fixture judge', permissions: { stages: ['view'] },
    } });
    for (const actor of [owner, reader, reporter, admin]) {
      const participantId = actor === admin ? null : `${actor}-participant`;
      if (participantId) await db.participant.create({ data: {
        id: participantId, firstName: actor === owner ? 'Автор' : 'Читатель', lastName: 'Тестовый',
        publicationConsent: consent, publicationConsentAt: new Date(), publicationConsentVersion: `publication-v1@${terms}`,
      } });
      await db.user.create({ data: { id: actor, email: `${actor}@example.invalid`, passwordHash: 'synthetic-only',
        emailVerifiedAt: new Date(), role: actor === admin ? 'ADMIN' : 'PARTICIPANT', participantId,
        customRoleId: actor === owner ? judgeRole.id : null } });
      const familyId = `family-${actor}`;
      await db.refreshSession.create({ data: { familyId, userId: actor, tokenHash: `hash-${actor}`, expiresAt: new Date(Date.now() + 600000) } });
      tokens[actor] = jwt.sign({ sub: actor, fid: familyId }, { issuer: process.env.JWT_ISSUER ?? 'usd-2.0-api',
        audience: process.env.JWT_AUDIENCE ?? 'usd-2.0-client', expiresIn: '10m' });
    }
    const studioOwner='social-studio-owner',studioPerson='social-studio-owner-participant';
    await db.participant.create({data:{id:studioPerson,firstName:'Студия',lastName:'Владелец',isPublic:true,publicationConsent:consent,publicationConsentAt:new Date(),publicationConsentVersion:`publication-v1@${terms}`}});
    await db.user.create({data:{id:studioOwner,email:studioOwner+'@example.invalid',passwordHash:'fixture-only',participantId:studioPerson,emailVerifiedAt:new Date()}});
    await db.studioApplication.create({data:{id:studioId.slice(7),userId:studioOwner,name:studio.name,nameKey:'discussion-canonical-fixture',profile:studio.studioProfile,state:'ACCEPTED',partnerId:studioId,resolvedAt:new Date()}});
  }, 30000);


  afterAll(async()=>{if(app)await app.close();});
  it('publishes a thread under one work, replays writes, respects parent and moderation visibility',async()=>{
   const h=request(app.getHttpServer()),base='/studio-discussions/studios/'+studioId+'/works/'+workId,
    comments=base+'/comments',queue='/studio-discussions/admin/reports';
   const send=(actor:string,body:string,replyToId?:string)=>h.post(comments).set('Authorization',auth(actor)).send({body,replyToId,requestKey:randomUUID()});
   expect((await h.get(base+'/discussion').expect(200)).body).toMatchObject({likes:0,items:[]});
   await h.post(comments).send({body:'Тест',requestKey:randomUUID()}).expect(401);
   const rootInput={requestKey:randomUUID(),body:'Как закрепили усилитель?'};
   const post=(actor:string,input:object)=>h.post(comments).set('Authorization',auth(actor)).send(input);
   const root=(await post(owner,rootInput).expect(201)).body;
   expect(Object.keys(root).sort()).toEqual(['id','version']);
   expect((await h.get(base+'/discussion/me').set('Authorization',auth(owner)).expect(200)).body.canComment).toBe(true);
   expect((await h.get(base+'/discussion/me').set('Authorization',auth(admin)).expect(200)).body.canComment).toBe(false);
   for(const change of [{isPublic:false},{publicationConsent:{...consent,identity:false}},{publicationRestrictions:'На проверке'},
     {publicationConsentAt:null},{publicationConsentVersion:'publication-v1@legal-document-photoProfileConsent-old'}]){
    await db.participant.update({where:{id:reader+'-participant'},data:change});
    expect((await h.get(base+'/discussion/me').set('Authorization',auth(reader)).expect(200)).body.canComment).toBe(false);
    for(const target of [undefined,root.id])await send(reader,'Запрещено',target).expect(403);
    await h.put(base+'/reaction').set('Authorization',auth(reader)).expect(403);
    await h.put(comments+'/'+root.id+'/reaction').set('Authorization',auth(reader)).expect(403);
    await db.participant.update({where:{id:reader+'-participant'},data:{isPublic:true,publicationConsent:consent,
     publicationRestrictions:null,publicationConsentAt:new Date(),publicationConsentVersion:`publication-v1@${terms}`}});
   }
   await send(admin,'Нет профиля').expect(403);
   await h.put(base+'/reaction').set('Authorization',auth(admin)).expect(403);
   expect(await db.studioWorkComment.count()).toBe(1);

   const beforeReplay=await db.studioWorkComment.count();
   expect((await post(owner,{...rootInput,body:'  '+rootInput.body+'  '}).expect(201)).body).toEqual(root);
   await post(owner,{...rootInput,body:'Другое сообщение с тем же ключом'}).expect(409);
   expect(await db.studioWorkComment.count()).toBe(beforeReplay);
   const replyData={requestKey:randomUUID(),body:'Съёмный подиум под полом.',replyToId:root.id};
   const reply=(await h.post(comments).set('Authorization',auth(reader)).send(replyData).expect(201)).body;
   expect((await h.post(comments).set('Authorization',auth(reader)).send(replyData).expect(201)).body).toEqual(reply);
   await post(reader,{...replyData,body:'Другое содержимое ответа'}).expect(409);
   await post(reader,{requestKey:replyData.requestKey,body:replyData.body}).expect(409);
   await send(reporter,'Спасибо, такой монтаж искал.',reply.id).expect(201);
   const personal=(await h.get(base+'/discussion/me').set('Authorization',auth(owner)).expect(200)).body;
   expect(personal.items).toHaveLength(1);
   expect(JSON.stringify(personal)).not.toContain('requestIntent');
   expect(personal.items[0]).toMatchObject({id:root.id,replyCount:2,mine:true,version:1});
   const replies=comments+'/'+root.id+'/replies';
   expect((await h.get(replies).expect(200)).body.items.map((row:{body:string})=>row.body)).toEqual([replyData.body,'Спасибо, такой монтаж искал.']);
   await h.put(base+'/reaction').set('Authorization',auth(reader)).expect(200);
   await h.put(comments+'/'+root.id+'/reaction').set('Authorization',auth(reader)).expect(200);
   await db.participant.update({where:{id:reader+'-participant'},data:{isPublic:false}});
   const hidden=(await h.get(replies).expect(200)).body.items;
   expect(hidden).toMatchObject([{authorParticipantId:reporter+'-participant',body:'Спасибо, такой монтаж искал.'}]);
   expect(hidden[0].replyToAuthor).toBeUndefined();
   expect(JSON.stringify(hidden)).not.toContain(replyData.body);
   expect((await h.get(base+'/discussion').expect(200)).body).toMatchObject({likes:0,items:[{id:root.id,likes:0,replyCount:1}]});
   await h.put(comments+'/'+reply.id+'/reaction').set('Authorization',auth(owner)).expect(404);
   await send(reporter,'Нет публичного адресата',reply.id).expect(404);
   expect((await db.studioWorkComment.findUniqueOrThrow({where:{id:reply.id}})).body).toBe(replyData.body);
   await db.participant.update({where:{id:reader+'-participant'},data:{isPublic:true}});
   expect((await h.get(replies).expect(200)).body.items).toHaveLength(2);
   expect((await h.get(base+'/discussion').expect(200)).body.likes).toBe(1);
   await h.delete(base+'/reaction').set('Authorization',auth(reader)).expect(200);
   await h.delete(comments+'/'+root.id+'/reaction').set('Authorization',auth(reader)).expect(200);
   // A closed root author hides the complete branch, even public replies;
   // reopening restores the same IDs without touching the stored history.
   await db.participant.update({where:{id:owner+'-participant'},data:{isPublic:false}});
   expect((await h.get(base+'/discussion').expect(200)).body.items).toEqual([]);
   await h.get(replies).expect(404);
   await h.put(comments+'/'+reply.id+'/reaction').set('Authorization',auth(reporter)).expect(404);
   expect(await db.studioWorkComment.count()).toBe(3);
   await db.participant.update({where:{id:owner+'-participant'},data:{isPublic:true}});
   expect((await h.get(replies).expect(200)).body.items).toHaveLength(2);
   for(const vote of [base+'/reaction',comments+'/'+reply.id+'/reaction']){
    for(let i=0;i<2;i++) expect((await h.put(vote).set('Authorization',auth(owner)).expect(200)).body).toEqual({liked:true,likes:1});
    expect((await h.delete(vote).set('Authorization',auth(owner)).expect(200)).body).toEqual({liked:false,likes:0});
   }
   await h.patch(comments+'/'+root.id).set('Authorization',auth(owner)).send({action:'EDIT',version:1,body:'Какие крепления?'}).expect(200);
   await h.patch(comments+'/'+root.id).set('Authorization',auth(owner)).send({action:'EDIT',version:1,body:'Устаревшая правка'}).expect(409);
   expect((await post(owner,rootInput).expect(201)).body).toEqual({id:root.id,version:2});
   await post(owner,{...rootInput,body:'Какие крепления?'}).expect(409);
   expect((await db.studioWorkComment.findUniqueOrThrow({where:{id:root.id}})).body).toBe('Какие крепления?');
   for(let i=0;i<2;i++)await h.post(base+'/reports').set('Authorization',auth(reporter)).send({reason:'OTHER',commentId:root.id,note:'Проверка очереди'}).expect(201);
   const reports=(await h.get(queue).set('Authorization',auth(admin)).expect(200)).body.items;
   expect(reports).toHaveLength(1);
   const setStudio=async(partner:typeof studio & {hiddenByOwner?:boolean})=>{
    await db.siteSettings.update({where:{id:'default'},data:{partners:[partner]}});
   };
   await setStudio({...studio,hiddenByOwner:true});
   const beforeHidden=await db.studioWorkComment.count();
   await h.get(base+'/discussion').expect(404);
   await h.get(base+'/discussion/me').set('Authorization',auth(reader)).expect(404);
   await h.get(replies).expect(404);
   await send(reader,'У скрытой работы нет публичной ветки').expect(404);
   await h.put(base+'/reaction').set('Authorization',auth(reader)).expect(404);
   await h.post(base+'/reports').set('Authorization',auth(reporter)).send({reason:'OTHER',commentId:reply.id}).expect(404);
   expect(await db.studioWorkComment.count()).toBe(beforeHidden);
   expect((await h.get(queue).set('Authorization',auth(admin)).expect(200)).body.items[0]).toMatchObject({id:reports[0].id,work:null});
   const moved={...studio,studioProfile:{...studio.studioProfile,works:[secondary,{...work,legacyKey:'project-1'}]}};
   await setStudio(moved);
   const oldArticleUrl=base.replace(workId,'project-1');
   expect((await h.get(oldArticleUrl+'/discussion').expect(200)).body.items[0].id).toBe(root.id);
   await h.get(base+'/discussion').expect(404);
   await setStudio({...studio,studioProfile:{...studio.studioProfile,works:[secondary]}});
   await h.get(oldArticleUrl+'/discussion').expect(404);
   await send(reader,'Работа в архиве').expect(404);
   await setStudio(studio);
   expect((await h.get(base+'/discussion').expect(200)).body.items[0].id).toBe(root.id);
   await h.patch(queue+'/'+reports[0].id).set('Authorization',auth(admin)).send({action:'HIDE',note:'Тест скрытия'}).expect(200);
   expect((await h.get(base+'/discussion').expect(200)).body.items).toEqual([]);
   await h.get(replies).expect(404);
   expect(await db.auditLog.count({where:{entity:'StudioCommentReport'}})).toBe(1);
   // Removing the root author must not delete other members' replies or promote them to top-level.
   const beforeDelete=(await send(owner,'Ещё один вопрос участника').expect(201)).body;
   const orphanIntent={body:'Ответ другого участника',replyToId:beforeDelete.id,requestKey:randomUUID()};
   const independent=(await post(reader,orphanIntent).expect(201)).body;
   // Removing a nested target nulls its FK but leaves the surviving reply visible under a different author's live root.
   const live=(await send(reporter,'Отдельное обсуждение').expect(201)).body;
   const intermediate=(await send(owner,'Мой ответ',live.id).expect(201)).body;
   const nestedIntent={body:'Сохранённый вложенный ответ',replyToId:intermediate.id,requestKey:randomUUID()};
   const nested=(await post(reader,nestedIntent).expect(201)).body;
   await h.put(comments+'/'+independent.id+'/reaction').set('Authorization',auth(reporter)).expect(200);
   await h.post(base+'/reports').set('Authorization',auth(reporter)).send({reason:'OTHER',commentId:independent.id}).expect(201);
   await db.user.delete({where:{id:owner}});
   expect(await db.studioWorkComment.findUnique({where:{id:independent.id}})).toMatchObject({rootId:null,targetId:null,isReply:true,userId:reader});
   expect(await db.studioCommentReport.count({where:{commentId:independent.id}})).toBe(1);
   expect(await db.studioCommentReaction.count({where:{commentId:independent.id}})).toBe(1);
   expect((await h.get(base+'/discussion').expect(200)).body.items.map((row:{id:string})=>row.id)).toEqual([live.id]);
   await post(reader,orphanIntent).expect(404);
   expect((await post(reader,nestedIntent).expect(201)).body).toEqual(nested);
   expect(await db.studioWorkComment.findUnique({where:{id:nested.id}})).toMatchObject({rootId:live.id,targetId:null,isReply:true});
   await post(reader,{...nestedIntent,replyToId:live.id}).expect(409);
   await post(reader,{...nestedIntent,body:'Изменённый текст'}).expect(409);
   expect((await h.get(comments+'/'+live.id+'/replies').expect(200)).body.items.map((row:{id:string})=>row.id)).toEqual([nested.id]);
   await h.get(comments+'/'+beforeDelete.id+'/replies').expect(404);
   await h.put(comments+'/'+independent.id+'/reaction').set('Authorization',auth(reader)).expect(404);
   await db.siteSettings.update({where:{id:'default'},data:{navigation:{featureControls:{usdPro:false}}}});
   await h.get(base+'/discussion').expect(404);
   await h.put(base+'/reaction').set('Authorization',auth(reader)).expect(404);
   expect(await db.garageArticleComment.count()).toBe(0);
  });
});
