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

const suite = process.env.USD_JOURNAL_RICH_TEST === '1' ? describe : describe.skip;
suite('garage rich editor API on disposable PostgreSQL 18', () => {
  const owner = 'journal-fixture-owner';
  const outsider = 'journal-fixture-outsider';
  const admin = 'journal-fixture-admin';
  const carId = 'journal-fixture-car';
  const terms = 'legal-document-photoProfileConsent-journal-fixture';
  const consent = { identity: true, car: true, carPhoto: true };
  const tokens: Record<string, string> = {};
  const auth = (actor: string) => `Bearer ${tokens[actor]}`;
  let app: INestApplication;
  let db: PrismaService;

  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL ?? '');
    if (!['postgres:', 'postgresql:'].includes(url.protocol) || !['127.0.0.1', 'localhost'].includes(url.hostname) ||
        url.pathname !== '/usd_journal_rich_test' || url.search || url.hash) {
      throw new Error('Disposable loopback usd_journal_rich_test database required');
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
    const jwt = new JwtService({ secret: 'journal-fixture-local-signing-key-not-for-production' });
    const reflector = module.get(Reflector);
    app.useGlobalGuards(new JwtAuthGuard(jwt, reflector, db), new RolesGuard(reflector, db));
    await app.init();
    const settings = { navigation: { featureControls: { communityFollows: true, garageArticleEditorV2: true } }, legal: {
      legalApproved: true, legalVersion: '1', documents: { photoProfileConsent: { targetId: terms, url: '/test/consent' } },
    } };
    await db.siteSettings.update({ where: { id: 'default' }, data: settings });
    for (const actor of [owner, outsider, admin]) {
      const participantId = actor === admin ? null : `${actor}-participant`;
      if (participantId) await db.participant.create({ data: {
        id: participantId, firstName: 'Synthetic', lastName: actor, publicationConsent: consent,
        publicationConsentAt: new Date(), publicationConsentVersion: `publication-v1@${terms}`,
      } });
      await db.user.create({ data: { id: actor, email: `${actor}@example.invalid`, passwordHash: 'synthetic-only',
        emailVerifiedAt: new Date(), role: actor === admin ? 'ADMIN' : 'PARTICIPANT', participantId } });
      const familyId = `family-${actor}`;
      await db.refreshSession.create({ data: { familyId, userId: actor, tokenHash: `hash-${actor}`, expiresAt: new Date(Date.now() + 600000) } });
      tokens[actor] = jwt.sign({ sub: actor, fid: familyId }, { issuer: process.env.JWT_ISSUER ?? 'usd-2.0-api',
        audience: process.env.JWT_AUDIENCE ?? 'usd-2.0-client', expiresIn: '10m' });
    }
    await db.car.create({ data: { id: carId, participantId: `${owner}-participant`, brand: 'Synthetic', model: 'Garage', registrationNumber: 'test-1' } });
  }, 30000);

  afterAll(async () => { if (app) await app.close(); });

  it('keeps new prose private until publish, serializes writes, preserves old readers, and retains both versions after rollback', async () => {
    const http = request(app.getHttpServer());
    const car = `/garage-journal/cars/${carId}`;
    const entries = `${car}/entries`;
    const entry = (await http.post(entries).set('Authorization', auth(owner)).send({
      requestKey: randomUUID(), title: 'Первый заезд', body: 'Старая опубликованная статья',
    }).expect(201)).body;
    const article = `${entries}/${entry.id}`;
    const document = `${article}/document`;
    const publication = `${article}/publication`;
    const legacyDetail = `${car}/public/${entry.id}`;
    const richDetail = `${legacyDetail}?format=2`;
    const v1 = (await http.patch(article).set('Authorization', auth(owner)).send({ action: 'PUBLISH', version: entry.version }).expect(200)).body;
    const photoId = `garage-journal-${entry.id}-${randomUUID()}`;
    await db.garageJournalPhotoUpload.create({ data: { userId: owner, entryId: entry.id, targetId: photoId,
      objectKey: 'synthetic/garage/photo.jpg', contentType: 'image/jpeg', tokenHash: randomUUID(),
      expiresAt: new Date(Date.now() + 600000), completedAt: new Date() } });
    const blocks = [
      { kind: 'heading', text: 'Новый усилитель', level: 2 },
      { kind: 'paragraph', text: 'Первый замер.', runs: [{ text: 'Первый', bold: true }, { text: ' замер.' }] },
      { kind: 'list', items: ['Проверка', 'Настройка'], ordered: true },
      { kind: 'image', assetId: photoId, alt: 'Усилитель установлен под полкой', caption: 'Монтаж' },
    ];
    const draft = { format: 2, legacyVersion: v1.version, draftRevision: 0, title: 'Черновик усилителя', blocks };
    await http.get(document).expect(401);
    await http.get(document).set('Authorization', auth(outsider)).expect(404);
    await http.put(document).set('Authorization', auth(outsider)).send(draft).expect(404);
    await http.put(document).set('Authorization', auth(owner)).send({ ...draft, unknownField: 1 }).expect(400);
    const saves = await Promise.all([0, 1].map(() => http.put(document).set('Authorization', auth(owner)).send(draft)));
    expect(saves.map(result => result.status).sort()).toEqual([200, 409]);
    const saved = saves.find(result => result.status === 200)!.body;
    expect(saved).toMatchObject({ format: 2, draftRevision: 1, legacyVersion: v1.version });
    expect((await http.get(document).set('Authorization', auth(owner)).expect(200)).body.document.blocks).toEqual(blocks);
    expect((await http.get(richDetail).expect(200)).body.items[0].title).toBe('Первый заезд');
    await http.patch(article).set('Authorization', auth(owner)).send({ action: 'EDIT', version: v1.version,
      title: 'Не перезаписывать черновик', body: 'Старый клиент' }).expect(409);

    const publish = { format: 2, legacyVersion: v1.version, draftRevision: saved.draftRevision, requestKey: randomUUID() };
    await db.participant.update({ where: { id: `${owner}-participant` }, data: { publicationConsent: { ...consent, carPhoto: false } } });
    await http.put(publication).set('Authorization', auth(owner)).send(publish).expect(400);
    expect((await http.get(richDetail).expect(200)).body.items[0].title).toBe('Первый заезд');
    await db.participant.update({ where: { id: `${owner}-participant` }, data: { publicationConsent: consent } });
    await http.put(publication).set('Authorization', auth(outsider)).send(publish).expect(404);
    const published = (await http.put(publication).set('Authorization', auth(owner)).send(publish).expect(200)).body;
    expect((await http.put(publication).set('Authorization', auth(owner)).send(publish).expect(200)).body).toEqual(published);
    expect(await db.auditLog.count({ where: { entityId: entry.id, action: 'GARAGE_JOURNAL_PUBLISH' } })).toBe(2); // v1 and v2 once each
    const enriched = (await http.get(richDetail).expect(200)).body.items[0];
    expect(enriched).toMatchObject({ title: draft.title, articleFormat: 2, blocks, publishedAt: v1.publishedAt });
    const flat = (await http.get(legacyDetail).expect(200)).body.items[0];
    expect(flat.articleFormat).toBeUndefined();
    expect(flat.blocks[1]).toEqual({ kind: 'paragraph', text: 'Первый замер.' });
    expect(flat.blocks.at(-1)).toMatchObject({ kind: 'image', assetId: photoId });

    await db.participant.update({ where: { id: `${owner}-participant` }, data: { publicationConsent: { ...consent, carPhoto: false } } });
    expect((await http.get(richDetail).expect(200)).body.items[0].blocks.some((block: { kind: string }) => block.kind === 'image')).toBe(false);
    await db.participant.update({ where: { id: `${owner}-participant` }, data: { publicationConsent: consent } });
    await http.put(document).set('Authorization', auth(owner)).send({ ...draft, title: 'Второй приватный черновик',
      draftRevision: published.draftRevision, legacyVersion: published.legacyVersion }).expect(200);
    // Equivalent to a rolled-back v1 writer: touch only the old table and its legacy version.
    await db.garageJournalEntry.update({ where: { id: entry.id }, data: { title: 'Правка старого API', body: 'Правка по откату',
      blocks: [{ kind: 'paragraph', text: 'Правка по откату' }], version: { increment: 1 } } });
    const recovered = (await http.get(document).set('Authorization', auth(owner)).expect(200)).body;
    expect(recovered).toMatchObject({ conflict: true, title: 'Второй приватный черновик', current: { title: 'Правка старого API' } });
    const fallback = (await http.get(richDetail).expect(200)).body.items[0];
    expect(fallback.title).toBe('Правка старого API');
    expect(fallback.articleFormat).toBeUndefined();
    await http.put(document).set('Authorization', auth(owner)).send({ ...draft, legacyVersion: recovered.legacyVersion,
      draftRevision: recovered.draftRevision }).expect(409);
    await http.put(publication).set('Authorization', auth(owner)).send(publish).expect(409);
    expect((await db.garageJournalRichDocument.findUniqueOrThrow({ where: { entryId: entry.id } })).published).toEqual({ format: 2, blocks });
    await db.participant.update({ where: { id: `${owner}-participant` }, data: { publicationConsent: { ...consent, car: false } } });
    await http.get(richDetail).expect(404);
  }, 30000);
});
