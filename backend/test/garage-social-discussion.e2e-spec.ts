import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { JwtAuthGuard } from '../src/auth/jwt-auth.guard';
import { RolesGuard } from '../src/auth/roles.guard';
import { GarageJournalModule } from '../src/garage-journal/garage-journal.module';
import { PrismaModule } from '../src/prisma/prisma.module';
import { PrismaService } from '../src/prisma/prisma.service';

const suite = process.env.USD_GARAGE_SOCIAL_TEST === '1' ? describe : describe.skip;
suite('garage social discussion HTTP API on disposable PostgreSQL 18', () => {
  const owner = 'social-owner', reader = 'social-reader', reporter = 'social-reporter', admin = 'social-admin';
  const carId = 'social-car', terms = 'legal-document-photoProfileConsent-social-fixture';
  const consent = { identity: true, car: true, carPhoto: true };
  const tokens: Record<string, string> = {};
  const auth = (actor: string) => `Bearer ${tokens[actor]}`;
  let app: INestApplication;
  let db: PrismaService;

  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL ?? '');
    if (!['postgres:', 'postgresql:'].includes(url.protocol) || !['127.0.0.1', 'localhost'].includes(url.hostname) ||
        url.pathname !== '/usd_garage_social_test' || url.search || url.hash) {
      throw new Error('Disposable loopback usd_garage_social_test database required');
    }
    const module = await Test.createTestingModule({ imports: [PrismaModule, GarageJournalModule] }).compile();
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
      navigation: { featureControls: { communityFollows: true } },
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
    await db.car.create({ data: { id: carId, participantId: `${owner}-participant`, brand: 'Synthetic', model: 'Garage', registrationNumber: 'test-1' } });
  }, 30000);

  afterAll(async () => { if (app) await app.close(); });

  it('keeps likes independent, threads replies chronologically and respects comment moderation and consent', async () => {
    const http = request(app.getHttpServer());
    const car = `/garage-journal/cars/${carId}`;
    const entry = (await http.post(car + '/entries').set('Authorization', auth(owner)).send({
      requestKey: randomUUID(), title: 'Постройка системы', body: 'История установки акустики.',
    }).expect(201)).body;
    await http.patch(`${car}/entries/${entry.id}`).set('Authorization', auth(owner)).send({ action: 'PUBLISH', version: entry.version }).expect(200);
    const story = `${car}/articles/${entry.id}`;
    const root = (await http.post(story + '/comments').set('Authorization', auth(owner))
      .send({ requestKey: randomUUID(), body: 'Усилитель установлен?' }).expect(201)).body;
    const replies = `${story}/comments/${root.id}/replies`;
    expect((await http.get(story+'/discussion/me').set('Authorization',auth(reader)).expect(200)).body.canComment).toBe(true);
    expect((await http.get(story+'/discussion/me').set('Authorization',auth(admin)).expect(200)).body.canComment).toBe(false);
    for(const change of [{isPublic:false},{publicationConsent:{...consent,identity:false}},{publicationRestrictions:'На проверке'},
      {publicationConsentAt:null},{publicationConsentVersion:'publication-v1@legal-document-photoProfileConsent-old'}]){
      await db.participant.update({where:{id:reader+'-participant'},data:change});
      expect((await http.get(story+'/discussion/me').set('Authorization',auth(reader)).expect(200)).body.canComment).toBe(false);
      for(const replyToId of [undefined,root.id])await http.post(story+'/comments').set('Authorization',auth(reader))
        .send({body:'Запрещено',replyToId,requestKey:randomUUID()}).expect(403);
      await http.put(story+'/reaction').set('Authorization',auth(reader)).expect(403);
      await http.put(story+'/comments/'+root.id+'/reaction').set('Authorization',auth(reader)).expect(403);
      await db.participant.update({where:{id:reader+'-participant'},data:{isPublic:true,publicationConsent:consent,
        publicationRestrictions:null,publicationConsentAt:new Date(),publicationConsentVersion:`publication-v1@${terms}`}});
    }
    await http.post(story+'/comments').set('Authorization',auth(admin)).send({body:'Нет профиля',requestKey:randomUUID()}).expect(403);
    await http.put(story+'/reaction').set('Authorization',auth(admin)).expect(403);
    expect(await db.garageArticleComment.count()).toBe(1);

    const input = { requestKey: randomUUID(), replyToId: root.id, body: 'Под полкой.' };
    const reply = (await http.post(story + '/comments').set('Authorization', auth(reader)).send(input).expect(201)).body;
    expect((await http.post(story + '/comments').set('Authorization', auth(reader)).send(input).expect(201)).body).toEqual(reply);
    const followup = (await http.post(story + '/comments').set('Authorization', auth(owner))
      .send({ requestKey: randomUUID(), replyToId: reply.id, body: 'Спасибо!' }).expect(201)).body;
    // A rolled-back discussion API reads this exact legacy predicate. No reply may leak into its flat list.
    const legacyVisibleComments = () => db.garageArticleComment.findMany({
      where: { entryId: entry.id, state: 'VISIBLE', user: { isActive: true } }, select: { id: true },
    });
    expect(await legacyVisibleComments()).toEqual([{ id: root.id }]);
    const articleLike = story + '/reaction', commentLike = `${story}/comments/${reply.id}/reaction`;
    await http.put(articleLike).set('Authorization', auth(reader)).expect(200);
    for (let i = 0; i < 2; i++) {
      expect((await http.put(commentLike).set('Authorization', auth(owner)).expect(200)).body).toEqual({ liked: true, likes: 1 });
    }
    const publicDiscussion = (await http.get(story + '/discussion').expect(200)).body;
    expect(publicDiscussion.likes).toBe(1);
    expect(publicDiscussion.items).toMatchObject([{ id: root.id, replyCount: 2, likes: 0 }]);
    expect(publicDiscussion.items[0].mine).toBeUndefined();
    expect(publicDiscussion.items[0].liked).toBeUndefined();
    const membership = (await http.get(replies + '/me').set('Authorization', auth(owner)).expect(200)).body;
    expect(membership.items).toMatchObject([
      { id: reply.id, likes: 1, liked: true, replyToAuthor: 'Автор' },
      { id: followup.id, mine: true, replyToAuthor: 'Читатель' },
    ]);
    const guest = (await http.get(replies).expect(200)).body;
    expect(guest.items[0].liked).toBeUndefined();
    expect(guest.items[0].userId).toBeUndefined();
    expect(guest.items[0].user).toBeUndefined();
    for (let i = 0; i < 2; i++) {
      expect((await http.delete(commentLike).set('Authorization', auth(owner)).expect(200)).body).toEqual({ liked: false, likes: 0 });
    }
    expect((await http.get(story + '/discussion').expect(200)).body.likes).toBe(1);
    // Both generations must remain on the same thread. Hide a reply without exposing it through the follow-up.
    const adminReports = '/garage-journal/admin/reports';
    await http.get(adminReports).set('Authorization', auth(owner)).expect(403);
    const resolveHide = async (commentId: string) => {
      const queue = (await http.get(adminReports).set('Authorization', auth(admin)).expect(200)).body.items;
      const report = queue.find((item: { commentId: string }) => item.commentId === commentId);
      await http.patch(`${adminReports}/${report.id}`).set('Authorization', auth(admin))
        .send({ action: 'HIDE', note: 'Проверка скрытия.' }).expect(200);
    };
    const hide = async (commentId: string) => {
      await http.post(story + '/reports').set('Authorization', auth(owner)).send({ reason: 'OTHER', commentId }).expect(201);
      await resolveHide(commentId);
    };
    // Hide a real authored reply instantly without deleting history or leaking
    // its body/name through a public child. Existing moderation survives.
    await http.post(story + '/reports').set('Authorization', auth(owner)).send({ reason: 'OTHER', commentId: reply.id }).expect(201);
    await db.participant.update({ where: { id: `${reader}-participant` }, data: { publicationConsent: { ...consent, identity: false } } });
    const hiddenReplies=(await http.get(replies).expect(200)).body.items;
    expect(hiddenReplies).toMatchObject([{id:followup.id,authorParticipantId:owner+'-participant'}]);
    expect(hiddenReplies[0].replyToAuthor).toBeUndefined();
    expect(JSON.stringify(hiddenReplies)).not.toContain(input.body);
    expect((await http.get(story+'/discussion').expect(200)).body).toMatchObject({likes:0,items:[{id:root.id,replyCount:1}]});
    await http.put(commentLike).set('Authorization',auth(owner)).expect(404);
    await http.post(story+'/comments').set('Authorization',auth(owner)).send({body:'Нет доступного адресата',replyToId:reply.id,requestKey:randomUUID()}).expect(404);
    expect((await db.garageArticleComment.findUniqueOrThrow({where:{id:reply.id}})).body).toBe(input.body);
    expect((await http.get(adminReports).set('Authorization',auth(admin)).expect(200)).body.items).toContainEqual(expect.objectContaining({commentId:reply.id,comment:expect.objectContaining({body:input.body})}));
    await db.participant.update({where:{id:reader+'-participant'},data:{publicationConsent:consent}});
    expect((await http.get(replies).expect(200)).body.items).toHaveLength(2);
    expect((await http.get(story+'/discussion').expect(200)).body.likes).toBe(1);
    await resolveHide(reply.id);
    const afterReplyHide = (await http.get(replies).expect(200)).body.items;
    expect(afterReplyHide).toMatchObject([{ id: followup.id, body: 'Спасибо!' }]);
    expect(afterReplyHide[0].replyToAuthor).toBeUndefined();
    // The fallback API must never see a report it cannot moderate. Keep the report
    // in the new queue and prove deleting the reporting account cannot undo moderation.
    await http.post(story + '/reports').set('Authorization', auth(reporter))
      .send({ reason: 'OTHER', commentId: followup.id }).expect(201);
    expect(await db.garageArticleReport.count({ where: { entryId: entry.id, commentId: followup.id } })).toBe(0);
    expect((await http.get(replies).expect(200)).body.items).toMatchObject([{ id: followup.id }]);
    await resolveHide(followup.id);
    expect((await http.get(replies).expect(200)).body.items).toEqual([]);
    await db.user.delete({ where: { id: reporter } });
    expect(await db.garageArticleComment.count({ where: { id: followup.id } })).toBe(1);
    expect((await http.get(replies).expect(200)).body.items).toEqual([]);
    expect((await http.get(story + '/discussion').expect(200)).body.items[0].replyCount).toBe(0);
    const privateRoot=(await http.post(story+'/comments').set('Authorization',auth(reader)).send({body:'Вторая ветка',requestKey:randomUUID()}).expect(201)).body;
    const publicChild=(await http.post(story+'/comments').set('Authorization',auth(owner)).send({body:'Ответ в ветке',replyToId:privateRoot.id,requestKey:randomUUID()}).expect(201)).body;
    await db.participant.update({where:{id:reader+'-participant'},data:{isPublic:false}});
    expect((await http.get(story+'/discussion').expect(200)).body.items.map((row:{id:string})=>row.id)).toEqual([root.id]);
    await http.get(story+'/comments/'+privateRoot.id+'/replies').expect(404);
    await http.put(story+'/comments/'+publicChild.id+'/reaction').set('Authorization',auth(owner)).expect(404);
    expect(await db.garageArticleComment.count({where:{id:{in:[privateRoot.id,publicChild.id]}}})).toBe(2);
    await db.participant.update({where:{id:reader+'-participant'},data:{isPublic:true}});
    expect((await http.get(story+'/comments/'+privateRoot.id+'/replies').expect(200)).body.items).toMatchObject([{id:publicChild.id}]);
    await db.participant.update({where:{id:reader+'-participant'},data:{publicationConsentVersion:'publication-v0@'+terms,publicationRestrictions:'\u00a0'}});
    expect((await http.get(story+'/discussion').expect(200)).body.items.map((row:{id:string})=>row.id)).toContain(privateRoot.id);
    await db.participant.update({where:{id:reader+'-participant'},data:{publicationConsentVersion:'publication-v0@forged@'+terms}});
    expect((await http.get(story+'/discussion').expect(200)).body.items.map((row:{id:string})=>row.id)).not.toContain(privateRoot.id);
    await db.participant.update({where:{id:reader+'-participant'},data:{publicationConsentVersion:'publication-v1@'+terms,publicationRestrictions:null}});
    await db.participant.update({where:{id:reader+'-participant'},data:{firstName:'\u00a0'}});
    expect((await http.get(story+'/discussion').expect(200)).body.items.map((row:{id:string})=>row.id)).not.toContain(privateRoot.id);
    expect((await http.get(story+'/discussion').expect(200)).body.likes).toBe(0);
    await http.get(story+'/comments/'+privateRoot.id+'/replies').expect(404);
    await http.put(story+'/comments/'+privateRoot.id+'/reaction').set('Authorization',auth(owner)).expect(404);
    await db.participant.update({where:{id:reader+'-participant'},data:{firstName:'Читатель'}});
    await hide(privateRoot.id);
    await hide(root.id);
    await http.get(replies).expect(404);
    expect((await http.get(story + '/discussion').expect(200)).body.items).toEqual([]);
    expect(await legacyVisibleComments()).toEqual([]);
  }, 30000);
});
