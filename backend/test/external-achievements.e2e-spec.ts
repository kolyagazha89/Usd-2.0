import type { INestApplication } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { JwtAuthGuard } from '../src/auth/jwt-auth.guard';
import { RolesGuard } from '../src/auth/roles.guard';
import { ExternalAchievementsModule } from '../src/external-achievements/external-achievements.module';
import type { Prisma } from '../src/generated/prisma/client';
import { PrismaModule } from '../src/prisma/prisma.module';
import { PrismaService } from '../src/prisma/prisma.service';

const suite = process.env.USD_SPORT_ACHIEVEMENTS_TEST === '1' ? describe : describe.skip;
suite('external achievement HTTP moderation on PostgreSQL 18', () => {
  const author = 'external-athlete';
  const outsider = 'external-outsider';
  const admin = 'external-admin';
  const members = [author, outsider, admin];
  const tokens: Record<string, string> = {};
  const input = {
    format: 'Synthetic format', event: 'Synthetic championship', year: 2020, eventDate: '2020-06-17',
    direction: 'SPL', className: 'Class A', place: 1, title: 'Winner', result: '155 дБ',
    evidenceUrl: 'https://example.invalid/synthetic-proof.pdf', publish: true,
  };
  const doc = 'legal-document-photoProfileConsent-external-fixture';
  const consent = {identity: true, results: true};
  let db: PrismaService;
  let app: INestApplication;
  let originalLegal: Prisma.JsonValue;
  let prepared = false;
  const auth = (actor: string) => 'Bearer ' + tokens[actor];

  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL ?? '');
    if (!['postgres:', 'postgresql:'].includes(url.protocol) || !['127.0.0.1', 'localhost'].includes(url.hostname) ||
        !/^\/usd_(?:sport_test|identity_auth_ci)$/.test(url.pathname) || url.search || url.hash) {
      throw new Error('Disposable loopback sports fixture database required');
    }
    const module = await Test.createTestingModule({imports: [PrismaModule, ExternalAchievementsModule]}).compile();
    app = module.createNestApplication();
    db = module.get(PrismaService);
    await db.$connect();
    const [row] = await db.$queryRaw<Array<{version: string}>>`SELECT current_setting('server_version_num') AS version`;
    if (Number(row.version) < 180000 || Number(row.version) >= 190000) throw new Error('PostgreSQL 18 required');
    if (await db.externalAchievement.count() || await db.user.count() || await db.participant.count()) {
      throw new Error('Nonempty sports fixture database');
    }
    originalLegal = (await db.siteSettings.findUniqueOrThrow({where: {id: 'default'}})).legal;
    prepared = true;
    const jwt = new JwtService({secret: 'synthetic-external-achievements-local-signing-key'});
    const reflector = module.get(Reflector);
    app.useGlobalGuards(new JwtAuthGuard(jwt, reflector, db), new RolesGuard(reflector, db));
    await app.init();

    await db.siteSettings.update({where: {id: 'default'}, data: {legal: {
      legalApproved: true, legalVersion: '1', documents: {photoProfileConsent: {targetId: doc, url: '/test/consent'}},
    }}});
    await db.role.create({data: {id: 'external-delegated', key: 'external-delegated', name: 'Synthetic delegate',
      permissions: {'external-achievements': ['update','view']}}});
    for (const id of members) {
      if (id !== admin) await db.participant.create({data: {id, firstName: 'Synthetic', lastName: id, isPublic: true,
        publicationConsent: consent, publicationConsentAt: new Date(), publicationConsentVersion: 'publication-v1@' + doc}});
      await db.user.create({data: {id, email: id + '@example.invalid', passwordHash: 'synthetic-only', emailVerifiedAt: new Date(),
        role: id === admin ? 'ADMIN' : 'PARTICIPANT', participantId: id !== admin ? id : null,
        customRoleId: id === outsider ? 'external-delegated' : null}});
      const familyId = 'family-' + id;
      await db.refreshSession.create({data: {familyId, userId: id, tokenHash: 'hash-' + id, expiresAt: new Date(Date.now() + 600000)}});
      tokens[id] = jwt.sign({sub: id, fid: familyId}, {issuer: process.env.JWT_ISSUER ?? 'usd-2.0-api',
        audience: process.env.JWT_AUDIENCE ?? 'usd-2.0-client', expiresIn: '10m'});
    }
  });

  afterAll(async () => {
    if (prepared) {
      await db.auditLog.deleteMany({where: {userId: {in: members}, entity: 'ExternalAchievement'}});
      await db.user.deleteMany({where: {id: {in: members}}});
      await db.role.deleteMany({where: {id: 'external-delegated'}});
      await db.participant.deleteMany({where: {id: {in: [author, outsider]}}});
      await db.siteSettings.update({where: {id: 'default'}, data: {legal: originalLegal as Prisma.InputJsonValue}});
    }
    if (app) await app.close();
  });

  it('keeps submissions private, checks ownership and moderation roles, and publishes only a consented approval', async () => {
    const http = request(app.getHttpServer());
    const own = '/external-achievements/me';
    const publicPath = '/external-achievements/athlete/' + author;
    const queue = '/admin/external-achievements';
    await http.post(own).send(input).expect(401);
    await http.post(own).set('Authorization', auth(author)).send({...input, evidenceUrl: 'javascript:example()'}).expect(400);
    const created = (await http.post(own).set('Authorization', auth(author)).send(input).expect(201)).body;
    await http.post(own).set('Authorization', auth(author)).send({...input, event: ' SYNTHETIC CHAMPIONSHIP '}).expect(409);
    expect((await http.get(own).set('Authorization', auth(outsider)).expect(200)).body.data).toEqual([]);
    await http.patch(own + '/' + created.id).set('Authorization', auth(outsider)).send({...input, revision: 1}).expect(404);
    await http.get(queue).set('Authorization', auth(outsider)).expect(403);
    const reviewPath = queue + '/' + created.id + '/review';
    const reject = {revision: created.revision, decision: 'REJECTED', reason: 'Provide the complete publication'};
    await http.patch(reviewPath).set('Authorization', auth(outsider)).send(reject).expect(403);
    await http.patch(reviewPath).set('Authorization', auth(admin)).send({...reject, reason: ' '}).expect(400);
    await http.patch(reviewPath).set('Authorization', auth(admin)).send(reject).expect(200);
    expect((await http.get(publicPath).expect(200)).body.data).toEqual([]);
    const owned = (await http.get(own).set('Authorization', auth(author)).expect(200)).body.data[0];
    expect(owned.rejectionReason).toBe(reject.reason);
    const resubmitted = (await http.patch(own + '/' + created.id).set('Authorization', auth(author))
      .send({...input, revision: owned.revision}).expect(200)).body;
    const review = {revision: resubmitted.revision, decision: 'APPROVED'};
    const reviews = await Promise.all([0,1].map(() => http.patch(reviewPath).set('Authorization', auth(admin)).send(review)));
    expect(reviews.map(result => result.status).sort((a, b) => a - b)).toEqual([200,409]);
    const publicRows = (await http.get(publicPath).expect('Cache-Control', 'no-store').expect(200)).body.data;
    expect(publicRows).toHaveLength(1);
    expect(Object.keys(publicRows[0]).sort()).toEqual(['className','direction','event','eventDate','format','id','place','result','title','year']);
    expect(await db.auditLog.count({where: {entity: 'ExternalAchievement', entityId: created.id}})).toBe(4);
    expect(await db.result.count()).toBe(0);
    expect(await db.record.count()).toBe(0);
    await db.participant.update({where: {id: author}, data: {publicationConsent: {identity: true, results: false}}});
    expect((await http.get(publicPath).expect(200)).body.data).toEqual([]);
    const previousLanMode = process.env.USD_VENUE_LAN_MODE;
    process.env.USD_VENUE_LAN_MODE = 'true';
    try {
      await http.get(queue).set('Authorization', auth(admin)).expect(403);
      await http.patch(reviewPath).set('Authorization', auth(admin)).send(review).expect(403);
    } finally {
      if (previousLanMode === undefined) delete process.env.USD_VENUE_LAN_MODE;
      else process.env.USD_VENUE_LAN_MODE = previousLanMode;
    }
  });
});
