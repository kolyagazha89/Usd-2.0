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
      // Independent national stage with a real sticker of the same printed
      // number. A single valid FK is insufficient to identify its owner.
      const foreignSeason = await tx.season.create({data:{year:4182,name:'BassRace foreign lineage test',seriesCode:'KZ'}});
      const foreignStage = await tx.stage.create({data:{seasonId:foreignSeason.id,stageNumber:1,name:'Foreign stage',date:new Date('2026-12-01'),status:'COMPLETED',hostCountryCode:'KZ'}});
      const foreignReg = await tx.registration.create({data:{stageId:foreignStage.id,participantId:participant.id,carId:car.id,participantNumber:35,source:'IMPORT',configurationVersionId:version.id,configurationSnapshot:{}}});
      const foreignNumber = await tx.registrationNumber.create({data:{stageId:foreignStage.id,registrationId:foreignReg.id,number:35,isPrimary:true}});
      return { season, stage, direction, low, high, participant, car, config, reg, n35, n36, lowEntry, highEntry, lowInspection, highInspection, admin, foreignSeason, foreignStage, foreignReg, foreignNumber };
    });
    try {
      const { stage, reg, low, high, lowEntry, highEntry, lowInspection, highInspection, n35, n36, admin } = fixture;
      const service = new BassRaceTextImportService(db);
      const request = { user: { role: 'ADMIN', sub: admin.id }, ip: '127.0.0.1' } as AuthenticatedRequest;
      const text = 'BassRace\n120.0 To 129.9\n7 129,66 036 Driver Test\n130.0 To 139.9\n8 130,83 035 Driver Test';
      const {foreignReg,foreignNumber}=fixture;
      const cleanPreview=await service.preview(stage.id,text);
      expect(cleanPreview.canCommit).toBe(true);
      // The schema historically permitted independently valid but split
      // number links. Refuse them instead of exchanging a foreign sticker.
      await db.registrationClass.update({where:{id:lowEntry.id},data:{numberId:foreignNumber.id}});
      const splitSticker=await service.preview(stage.id,text);
      expect(splitSticker.canCommit).toBe(false);
      expect(splitSticker.rows.every(row=>row.status==='BLOCKED')).toBe(true);
      await expect(service.commit(stage.id,text,cleanPreview.previewHash,request)).rejects.toMatchObject({status:409});
      await expect(service.commit(stage.id,text,splitSticker.previewHash,request)).rejects.toMatchObject({status:409});
      expect((await db.registrationClass.findUniqueOrThrow({where:{id:lowEntry.id}})).numberId).toBe(foreignNumber.id);
      expect(await db.result.count({where:{registrationClassId:{in:[lowEntry.id,highEntry.id]}}})).toBe(0);
      expect(await db.auditLog.count({where:{entityId:stage.id,action:'BASSRACE_TEXT_RESULTS_IMPORTED'}})).toBe(0);
      await db.registrationClass.update({where:{id:lowEntry.id},data:{numberId:n35.id}});
      // A foreign direct result tied to a Russian class must not be reported
      // as an already-imported exact result, even if its measurement matches.
      const sameText='BassRace\n120.0 To 129.9\n7 129,66 035 Driver Test\n130.0 To 139.9\n8 130,83 036 Driver Test';
      const foreignResult=await db.result.create({data:{registrationId:foreignReg.id,registrationClassId:lowEntry.id,value:129.66,place:7,unit:'DB',isHistorical:false}});
      const before=await db.result.findUniqueOrThrow({where:{id:foreignResult.id}});
      const splitResult=await service.preview(stage.id,sameText);
      expect(splitResult.canCommit).toBe(false);
      expect(splitResult.rows[0].status).toBe('BLOCKED');
      await expect(service.commit(stage.id,sameText,splitResult.previewHash,request)).rejects.toMatchObject({status:409});
      expect(await db.result.findUniqueOrThrow({where:{id:foreignResult.id}})).toEqual(before);
      expect(await db.result.count({where:{registrationId:reg.id}})).toBe(0);
      expect(await db.auditLog.count({where:{entityId:stage.id,action:'BASSRACE_TEXT_RESULTS_IMPORTED'}})).toBe(0);
      await db.result.delete({where:{id:foreignResult.id}});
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
        await tx.registration.delete({ where: { id: fixture.foreignReg.id } });
        await tx.stage.delete({ where: { id: fixture.foreignStage.id } });
        await tx.season.delete({ where: { id: fixture.foreignSeason.id } });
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
