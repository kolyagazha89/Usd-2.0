import { ValidationPipe, type INestApplication } from '@nestjs/common';
import express from 'express';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { JwtAuthGuard } from '../src/auth/jwt-auth.guard';
import { RolesGuard } from '../src/auth/roles.guard';
import { ExternalAchievementsModule } from '../src/external-achievements/external-achievements.module';
import type { Prisma } from '../src/generated/prisma/client';
import { MediaModule } from '../src/media/media.module';
import { MediaService } from '../src/media/media.service';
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
  let media: MediaService;
  let originalLegal: Prisma.JsonValue;
  let prepared = false;
  const auth = (actor: string) => 'Bearer ' + tokens[actor];

  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL ?? '');
    if (!['postgres:', 'postgresql:'].includes(url.protocol) || !['127.0.0.1', 'localhost'].includes(url.hostname) ||
        !/^\/usd_(?:sport_test|identity_auth_ci)$/.test(url.pathname) || url.search || url.hash) {
      throw new Error('Disposable loopback sports fixture database required');
    }
    const module = await Test.createTestingModule({imports: [PrismaModule, ExternalAchievementsModule, MediaModule]}).compile();
    app = module.createNestApplication();
    db = module.get(PrismaService);
    media = module.get(MediaService);
    app.use(express.raw({type:['application/pdf','image/png'],limit:'10mb'}));
    app.useGlobalPipes(new ValidationPipe({whitelist:true}));
    await db.$connect();
    const [row] = await db.$queryRaw<Array<{version: string}>>`SELECT current_setting('server_version_num') AS version`;
    if (Number(row.version) < 180000 || Number(row.version) >= 190000) throw new Error('PostgreSQL 18 required');
    if (await db.externalAchievement.count() || await db.externalAchievementProofUpload.count() || await db.user.count() || await db.participant.count()) {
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
      await db.externalAchievementProofUpload.updateMany({where: {userId: {in: members}}, data: {expiresAt: new Date(0)}});
      await db.user.deleteMany({where: {id: {in: members}}});
      if (process.env.USD_SPORT_PROOF_TEST === '1') {
        await media.cleanupExpiredProofs();
        expect(await db.externalAchievementProofUpload.count()).toBe(0);
      }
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
    const visibility = own + '/' + created.id + '/visibility';
    const approved = (await http.get(own).set('Authorization', auth(author)).expect(200)).body.data[0];
    await http.patch(visibility).set('Authorization', auth(outsider)).send({revision: approved.revision, publish:false}).expect(404);
    const hidden = (await http.patch(visibility).set('Authorization', auth(author))
      .send({revision: approved.revision, publish:false}).expect(200)).body;
    expect(hidden.status).toBe('APPROVED');
    expect((await http.get(publicPath).expect(200)).body.data).toEqual([]);
    const reshown = (await http.patch(visibility).set('Authorization', auth(author)).send({revision:hidden.revision,publish:true}).expect(200)).body;
    const revoked = (await http.patch(reviewPath).set('Authorization', auth(admin))
      .send({revision:reshown.revision,decision:'REVOKED',reason:'The organiser corrected the result'}).expect(200)).body;
    expect(revoked.status).toBe('REVOKED');
    expect((await http.get(publicPath).expect(200)).body.data).toEqual([]);
    const queueRows=(await http.get(queue+'?status=REVOKED&q=championship').set('Authorization',auth(admin)).expect(200)).body.data;
    expect(queueRows[0]).toMatchObject({id:created.id,reviewedBy:{id:admin},submittedAt:expect.any(String),reviewedAt:expect.any(String)});
    await http.get(queue+'/'+created.id+'/history').set('Authorization',auth(outsider)).expect(403);
    const history=(await http.get(queue+'/'+created.id+'/history').set('Authorization',auth(admin)).expect(200)).body.data;
    expect(history[0]).toMatchObject({metadata:{status:'REVOKED',reason:'The organiser corrected the result'},user:{id:admin}});
    const reopened=(await http.patch(reviewPath).set('Authorization',auth(admin))
      .send({revision:revoked.revision,decision:'PENDING',reason:'New official protocol'}).expect(200)).body;
    expect(reopened.status).toBe('PENDING');
    expect((await http.get(own).set('Authorization',auth(author)).expect(200)).body.data[0].rejectionReason).toBe('New official protocol');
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
  it('distinguishes confirmed different events from concurrent and ambiguous duplicates', async () => {
    const http = request(app.getHttpServer());
    const own = '/external-achievements/me';
    const queue = '/admin/external-achievements';
    const sample = {...input, event:'Чемпионат Парк', direction:'S.P.L.'};
    const submissions = await Promise.all([
      http.post(own).set('Authorization',auth(outsider)).send(sample),
      http.post(own).set('Authorization',auth(outsider)).send({...sample,event:'  Чемп. ПАРК  ',direction:'spl'}),
    ]);
    expect(submissions.map(row=>row.status).sort((a,b)=>a-b)).toEqual([201,409]);

    const otherDate={...sample,eventDate:'2020-06-22'};
    expect((await http.post(own).set('Authorization',auth(outsider)).send(otherDate).expect(409)).body.code).toBe('ACHIEVEMENT_SIMILAR');
    await http.post(own).set('Authorization',auth(outsider)).send({...sample,eventDate:'',confirmSeparateEvent:true}).expect(400);
    const distinct=(await http.post(own).set('Authorization',auth(outsider)).send({...otherDate,confirmSeparateEvent:true}).expect(201)).body;
    expect(distinct.duplicateWarning).toBe(true);
    const review=queue+'/'+distinct.id+'/review';
    const approve={revision:distinct.revision, decision:'APPROVED'};
    await http.patch(review).set('Authorization',auth(admin)).send(approve).expect(409);
    await http.patch(review).set('Authorization',auth(admin)).send({...approve,confirmSeparateEvent:true}).expect(200);
  });

  const proofTest = process.env.USD_SPORT_PROOF_TEST === '1' ? it : it.skip;
  proofTest('validates and stores private PDF evidence on isolated RustFS', async () => {
    const endpoint=new URL(process.env.S3_ENDPOINT ?? '');
    if (endpoint.hostname !== '127.0.0.1' || process.env.S3_BUCKET !== 'usd-sport-proof-test') throw new Error('Disposable RustFS required');
    const http=request(app.getHttpServer());
    const own='/external-achievements/me';
    const prepare=async ()=>(await http.post('/media/prepare').set('Authorization',auth(author))
      .send({targetType:'EXTERNAL_ACHIEVEMENT_PROOF',targetId:'me',contentType:'application/pdf'}).expect(201)).body;
    const upload=async(bytes:Buffer, status:number)=>{
      const prepared=await prepare();
      expect(prepared.objectUrl).toBeUndefined();
      expect(prepared.uploadToken).toMatch(/^proof-[a-f0-9]{58}$/);
      return http.put('/media/upload').set('Authorization',auth(author)).set('X-Upload-Token',prepared.uploadToken)
        .set('Content-Type','application/pdf').send(bytes).expect(status);
    };
    await upload(Buffer.from('<html>invalid</html>'),400);
    const bytes=Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\nxref\n0 2\n0000000000 65535 f\n0000000009 00000 n\ntrailer\n<< /Size 2 /Root 1 0 R >>\nstartxref\n43\n%%EOF\n');
    const uploaded=(await upload(bytes,200)).body;
    expect(uploaded.photoUrl).toBeUndefined();
    // Rollback API reads every completed MediaUpload with the old enum.
    // Private proofs must never occupy the legacy media table.
    expect(await db.mediaUpload.findUnique({where:{id:uploaded.proofUploadId}})).toBeNull();
    expect(await db.externalAchievementProofUpload.findUnique({where:{id:uploaded.proofUploadId}})).toMatchObject({
      userId:author, contentType:'application/pdf', completedAt:expect.any(Date),
    });
    await http.post(own).set('Authorization',auth(outsider))
      .send({...input,event:'Unauthorized upload reference',evidenceUrl:'',proofUploadId:uploaded.proofUploadId}).expect(404);
    const award=(await http.post(own).set('Authorization',auth(author))
      .send({...input,event:'PDF evidence',evidenceUrl:'',proofUploadId:uploaded.proofUploadId}).expect(201)).body;
    const preview='/media/private-file/EXTERNAL_ACHIEVEMENT_PROOF/'+award.id;
    await http.get(preview).expect(401);
    await http.get(preview).set('Authorization',auth(outsider)).expect(404);
    await http.get(preview).set('Authorization',auth(author)).expect('Content-Type','application/pdf')
      .expect('Content-Disposition',/attachment/).expect('Cache-Control','private, no-store').expect(200);
    await http.get(preview).set('Authorization',auth(admin)).expect(200);
    const library=(await http.get('/media/library').set('Authorization',auth(admin)).expect(200)).body;
    expect(library.items.some((item:{id:string})=>item.id===uploaded.proofUploadId)).toBe(false);
    await http.get('/media/public-file/EXTERNAL_ACHIEVEMENT_PROOF/'+award.id).expect(403);
    await http.get('/media/view/EXTERNAL_ACHIEVEMENT_PROOF/'+award.id).set('Authorization',auth(admin)).expect(403);
    await http.patch(own+'/'+award.id).set('Authorization',auth(author))
      .send({...input,event:'PDF evidence',proofUploadId:null,revision:award.revision}).expect(200);
    await http.get(preview).set('Authorization',auth(author)).expect(404);
    await media.cleanupExpiredProofs();
    expect(await db.externalAchievementProofUpload.findUnique({where:{id:uploaded.proofUploadId}})).toBeNull();
  });

});
