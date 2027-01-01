import { randomUUID } from 'node:crypto';
import { PrismaService } from '../src/prisma/prisma.service';
import { BassRaceTextImportService } from '../src/results/bassrace-text-import.service';
import type { AuthenticatedRequest } from '../src/auth/authenticated-request';

describe('BassRace final class exchange on PostgreSQL', () => {
  let db: PrismaService;
  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL ?? 'postgresql://invalid');
    if (!['localhost', '127.0.0.1', '::1', '[::1]'].includes(url.hostname) || process.env.NODE_ENV !== 'test') {
      throw new Error('Integration test requires an isolated local test database');
    }
    db = new PrismaService();
    await db.$connect();
  });
  afterAll(async () => { if (db) await db.$disconnect(); });

  it('exchanges the classes for two stickers atomically without deleting registration or inspection rows', async () => {
    const suffix = randomUUID();
    const fixture = await db.$transaction(async tx => {
      const season = await tx.season.create({ data: { year: 4182, name: 'BassRace exchange E2E' } });
      const stage = await tx.stage.create({ data: { seasonId: season.id, stageNumber: 1, name: 'BassRace exchange E2E', date: new Date('2026-12-01'), status: 'COMPLETED' } });
      const aliases=process.env.USD_BASSRACE_IMPORT_ALIAS_TEST==='1';
      const direction = await tx.direction.create({ data: { name: aliases?'Synthetic generic SPL':'BassRace' } });
      const low = await tx.class.create({ data: { directionId: direction.id, name: aliases?'129.9':'BassRace 129.9', code: (aliases?'E2E_BASS_RACE_LOW_':'E2E_LOW_') + suffix } });
      const high = await tx.class.create({ data: { directionId: direction.id, name: aliases?'Басс-рейс 139.9':'BassRace 139.9', code: 'E2E_HIGH_' + suffix } });
      await tx.stageClass.createMany({ data: [low, high].map(cls => ({ stageId: stage.id, classId: cls.id })) });
      const participant = await tx.participant.create({ data: { firstName: 'Test', lastName: 'Driver' } });
      const car = await tx.car.create({ data: { participantId: participant.id, brand: 'Test', model: 'Car', registrationNumber: 'E2E' } });
      const config = await tx.carConfiguration.create({ data: { carId: car.id, name: 'E2E' } });
      const version = await tx.carConfigurationVersion.create({ data: { configurationId: config.id, version: 1 } });
      const reg = await tx.registration.create({ data: { stageId: stage.id, participantId: participant.id, carId: car.id, participantNumber: 35, source: 'IMPORT', configurationVersionId: version.id, configurationSnapshot: {} } });
      const n35 = await tx.registrationNumber.create({ data: { stageId: stage.id, registrationId: reg.id, number: 35, isPrimary: true } });
      const n36 = await tx.registrationNumber.create({ data: { stageId: stage.id, registrationId: reg.id, number: 36 } });
      const lowEntry = await tx.registrationClass.create({ data: { registrationId: reg.id, classId: low.id, numberId: n35.id } });
      const highEntry = await tx.registrationClass.create({ data: { registrationId: reg.id, classId: high.id, numberId: n36.id } });
      await tx.inspection.create({ data: { registrationId: reg.id, status: 'PASSED' } });
      const lowInspection = await tx.registrationClassInspection.create({ data: { registrationClassId: lowEntry.id, status: 'PASSED', notes: 'low inspection' } });
      const highInspection = await tx.registrationClassInspection.create({ data: { registrationClassId: highEntry.id, status: 'PASSED', notes: 'high inspection' } });
      const admin = await tx.user.create({ data: { email: 'bassrace-e2e-' + suffix + '@example.invalid', role: 'ADMIN', passwordHash: 'not-used-by-test' } });
      return { season, stage, direction, low, high, participant, car, config, reg, n35, n36, lowEntry, highEntry, lowInspection, highInspection, admin };
    });
    try {
      const { stage, reg, low, high, lowEntry, highEntry, lowInspection, highInspection, n35, n36, admin } = fixture;
      const service = new BassRaceTextImportService(db);
      const request = { user: { role: 'ADMIN', sub: admin.id }, ip: '127.0.0.1' } as AuthenticatedRequest;
      const text = 'BassRace\n120.0 To 129.9\n7 129,66 036 Driver Test\n130.0 To 139.9\n8 130,83 035 Driver Test';
      const preview = await service.preview(stage.id, text);
      expect(preview).toMatchObject({ canCommit: true, classChangeCount: 2 });
      expect(await service.commit(stage.id, text, preview.previewHash, request)).toMatchObject({ importedCount: 2, classChangeCount: 2 });
      const actual = await db.registrationClass.findMany({ where: { registrationId: reg.id }, include: { inspection: true, number: true, results: true } });
      expect(actual).toHaveLength(2);
      expect(actual.find(cls => cls.id === lowEntry.id)).toMatchObject({ classId: low.id, numberId: n36.id, number: { number: 36 }, inspection: { id: lowInspection.id, status: 'PASSED', notes: 'low inspection' }, results: [{ place: 7 }] });
      expect(actual.find(cls => cls.id === highEntry.id)).toMatchObject({ classId: high.id, numberId: n35.id, number: { number: 35 }, inspection: { id: highInspection.id, status: 'PASSED', notes: 'high inspection' }, results: [{ place: 8 }] });
      expect(actual.map(cls => [cls.number.number, Number(cls.results[0].value)]).sort((a,b) => a[0]-b[0])).toEqual([[35, 130.83], [36, 129.66]]);
      expect(await db.registration.findUniqueOrThrow({ where: { id: reg.id } })).toMatchObject({ participantNumber: 35, participantId: reg.participantId });
      const repeated = await service.preview(stage.id, text);
      expect(repeated).toMatchObject({ canCommit: true, alreadyCount: 2, classChangeCount: 0 });
      await service.commit(stage.id, text, repeated.previewHash, request);
      expect(await db.result.count({ where: { registrationId: reg.id } })).toBe(2);
      expect(await db.auditLog.count({ where: { entityId: stage.id, action: 'BASSRACE_TEXT_RESULTS_IMPORTED' } })).toBe(1);
    } finally {
      await db.$transaction(async tx => {
        await tx.auditLog.deleteMany({ where: { entityId: fixture.stage.id, action: 'BASSRACE_TEXT_RESULTS_IMPORTED' } });
        await tx.registration.delete({ where: { id: fixture.reg.id } });
        await tx.stage.delete({ where: { id: fixture.stage.id } });
        await tx.class.deleteMany({ where: { id: { in: [fixture.low.id, fixture.high.id] } } });
        await tx.direction.delete({ where: { id: fixture.direction.id } });
        await tx.car.delete({ where: { id: fixture.car.id } });
        await tx.participant.delete({ where: { id: fixture.participant.id } });
        await tx.user.delete({ where: { id: fixture.admin.id } });
        await tx.season.delete({ where: { id: fixture.season.id } });
      });
    }
  }, 30000);
});
