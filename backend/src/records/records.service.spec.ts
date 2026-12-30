import { jest } from '@jest/globals';
import { RecordsService } from './records.service';

describe('RecordsService', () => {
  const prisma: any = {
    record: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
    },
    class: {
      findUnique: jest.fn(),
    },
    siteSettings: { findUnique: jest.fn().mockResolvedValue({ catalogs: {} }) },
    $transaction: jest.fn(),
  };

  const service = new RecordsService(prisma);

  beforeEach(() => {
    jest.clearAllMocks();
  });

  function setupRecalc(results: any[], existingRecord: any = null, currentRecords: any[] = existingRecord?[existingRecord]:[]) {
    const tx: any = {
      $executeRaw:jest.fn().mockResolvedValue(0),
      class: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'class-1',
          name: 'Limited 2.0',
          unit: 'DB',
        }),
      },
      result: {
        findMany: jest.fn().mockResolvedValue(
          [...results].sort((a, b) =>
            Number(b.value) - Number(a.value) ||
            a.registration.stage.date.getTime() - b.registration.stage.date.getTime() ||
            a.createdAt.getTime() - b.createdAt.getTime() ||
            a.id.localeCompare(b.id),
          ),
        ),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
        update: jest.fn().mockResolvedValue({}),
      },
      registration: {
        findUnique: jest.fn(),
      },
      record: {
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
        findMany:jest.fn().mockResolvedValue(currentRecords),
        findUnique:jest.fn().mockImplementation(async ({where}:any)=>
          [existingRecord,...currentRecords].filter(Boolean).find(row=>row.resultId===where.resultId||row.id===where.id)??null),
        update: jest.fn().mockResolvedValue({
          id: 'record-1',
          resultId: 'result-1',
          isCurrent: true,
        }),
        create: jest.fn().mockResolvedValue({
          id: 'record-1',
          resultId: 'result-1',
          isCurrent: true,
        }),
      },
      disqualification: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
    };

    prisma.$transaction.mockImplementation(async (callback: any) =>
      callback(tx),
    );

    return tx;
  }

  const result = (id: string, value: number, createdAt: string, extra: any = {}) => ({
    id,
    registrationId:`reg-${id}`, registrationClassId:`rc-${id}`,
    isHistorical:extra.isHistorical??false, verificationStatus:extra.verificationStatus??'NOT_REQUIRED',
    value,
    unit: 'DB',
    createdAt: new Date(createdAt),
    notes: null,
    registrationClass: {
      id: `rc-${id}`, registrationId:`reg-${id}`,numberId:`number-${id}`,
      number:{id:`number-${id}`,registrationId:`reg-${id}`,stageId:`stage-${id}`},
      classId: 'class-1',
      class: {
        id: 'class-1',
        name: 'Limited 2.0',
        unit: 'DB',
        direction: { name: 'SPL' },
      },
    },
    registration: {
      id: `reg-${id}`,
      participantId: `participant-${id}`,
      stageId: `stage-${id}`,
      source: extra.source ?? 'PRE_REGISTRATION',
      status: extra.status ?? 'ACTIVE',
      carId: `car-${id}`,
      participant: {},
      car: {},
      stage: {
        id:`stage-${id}`,season:{id:extra.seasonId??'season-1',seriesCode:extra.seriesCode??null},
        seasonId: extra.seasonId ?? 'season-1',
        date: new Date(createdAt),
      },
    },
  });

  const record=(id:string,row:any,seriesCode:string|null=null,manual=false)=>({
    id,resultId:row.id,classId:row.registrationClass.classId,seriesCode,
    seasonId:row.registration.stage.seasonId,stageId:row.registration.stageId,
    stage:{id:row.registration.stageId,seasonId:row.registration.stage.seasonId},
    result:row,value:row.value,isCurrent:true,isManualOverride:manual,
  });
  it('keeps the higher result as the current all-time class record', async () => {
    const tx = setupRecalc([
      result('1', 150, '2026-01-01T10:00:00.000Z'),
      result('2', 155, '2026-02-01T10:00:00.000Z'),
    ]);

    const records = await service.recalculateCurrentRecord('RU','class-1');

    expect(records).toHaveLength(1);
    expect(tx.result.update).toHaveBeenCalledWith({
      where: { id: '2' },
      data: { isBest: true },
    });
    expect(tx.record.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          resultId: '2',
          value: 155,
          isCurrent: true,
        }),
      }),
    );
  });

  it('keeps the earlier result when values are equal', async () => {
    const tx = setupRecalc([
      result('later', 155, '2026-02-01T10:00:00.000Z'),
      result('earlier', 155, '2026-01-01T10:00:00.000Z'),
    ]);

    await service.recalculateCurrentRecord('RU','class-1');

    expect(tx.result.update).toHaveBeenCalledWith({
      where: { id: 'earlier' },
      data: { isBest: true },
    });
  });

  it('preserves an old record when a new record takes over', async () => {
    const old=result('old',155,'2026-02-01T10:00:00.000Z');
    const tx=setupRecalc([result('new',160,'2026-03-01T10:00:00.000Z'),old],record('old-record',old));

    await service.recalculateCurrentRecord('RU','class-1');

    expect(tx.record.updateMany).toHaveBeenCalledWith({
      where: { id:{in:['old-record']}, isCurrent: true },
      data: { isCurrent: false,isManualOverride:false },
    });
    expect(tx.record.create).toHaveBeenCalled();
    expect(tx.record.create.mock.calls[0][0].data.resultId).toBe('new');
  });

  it('excludes an actively disqualified result and recalculates the next record', async () => {
    const tx = setupRecalc([
      result('bad', 170, '2026-04-01T10:00:00.000Z', { seasonId: 'season-1' }),
      result('good', 160, '2026-03-01T10:00:00.000Z', { seasonId: 'season-1' }),
    ]);
    tx.disqualification.findFirst
      .mockResolvedValueOnce({ id: 'dq-1' })
      .mockResolvedValueOnce(null);

    await service.recalculateCurrentRecord('RU','class-1');

    expect(tx.result.update).toHaveBeenCalledWith({
      where: { id: 'good' },
      data: { isBest: true },
    });
  });

  it('includes imported historical results in the all-time record', async () => {
    const tx = setupRecalc([
      result('imported', 180, '2020-01-01T10:00:00.000Z', { source: 'IMPORT' }),
      result('normal', 170, '2026-01-01T10:00:00.000Z'),
    ]);

    await service.recalculateCurrentRecord('RU','class-1');

    expect(tx.result.update).toHaveBeenCalledWith({
      where: { id: 'imported' },
      data: { isBest: true },
    });
  });

  it('does not create records for BassRace classes', async () => {
    const bass=result('bassrace',159.9,'2026-05-01T10:00:00.000Z');
    const tx=setupRecalc([bass],record('bass-record',bass));
    tx.class.findUnique.mockResolvedValue({
      id: 'class-1',
      name: '159.9',
      unit: 'DB',
      direction: { name: 'BassRace' },
    });

    const records = await service.recalculateCurrentRecord('RU','class-1');

    expect(records).toEqual([]);
    expect(tx.record.updateMany).toHaveBeenCalledWith({
      where: { id:{in:['bass-record']}, isCurrent: true },
      data: { isCurrent: false,isManualOverride:false },
    });
    expect(tx.result.updateMany).toHaveBeenCalledWith({
      where: {
        id:{in:['bassrace']},
        isBest: true,
      },
      data: { isBest: false },
    });
    expect(tx.result.findMany).toHaveBeenCalled();
    expect(tx.record.create).not.toHaveBeenCalled();
  });

  it('does not reassign an official record to a historical Bass Race class listed under SPL',async()=>{
    const row=result('candidate',149.9,'2026-05-01T10:00:00.000Z');
    row.registrationClass.class.name='Bass Race 149.9';
    const target=record('record',row);
    const inner:any={
      $executeRaw:jest.fn().mockResolvedValue(0),
      record:{findUnique:jest.fn().mockResolvedValue(target),update:jest.fn(),create:jest.fn()},
      result:{findUnique:jest.fn().mockResolvedValue(row)},
    };
    const db:any={record:{findUnique:jest.fn().mockResolvedValue(target)},$transaction:jest.fn(async(fn:any)=>fn(inner))};
    await expect(new RecordsService(db).updateManualRecord('record',row.id,null,{user:{role:'ADMIN'}} as never)).rejects.toMatchObject({status:409});
    expect(inner.record.update).not.toHaveBeenCalled();expect(inner.record.create).not.toHaveBeenCalled();
  });

  it('isolates same-class RU record and best flags from foreign and unproven rows',async()=>{
    const ru=result('ru',150,'2026-01-01T10:00:00Z');
    const old=result('old',145,'2026-02-01T10:00:00Z');
    const rejected=result('pending',250,'2026-03-01T10:00:00Z',{isHistorical:true,verificationStatus:'PENDING'});
    const kz=result('kz',300,'2026-04-01T10:00:00Z',{seriesCode:'KZ'});
    const international=result('int',350,'2026-05-01T10:00:00Z',{seriesCode:'INT'});
    const detached={id:'detached',classId:'class-1',seriesCode:null,resultId:null,result:null,stageId:null,seasonId:null,isCurrent:true};
    const mismatch=record('mismatch',rejected,'KZ');
    const tx=setupRecalc([ru,old,rejected,kz,international],record('old-record',old),[
      record('old-record',old),record('kz-record',kz,'KZ'),record('int-record',international,'INT'),detached,mismatch,
    ]);
    await service.recalculateCurrentRecord('RU','class-1');
    expect(tx.$executeRaw.mock.invocationCallOrder[0]).toBeLessThan(tx.result.findMany.mock.invocationCallOrder[0]);
    expect(tx.record.updateMany).toHaveBeenCalledWith({where:{id:{in:['old-record']},isCurrent:true},data:{isCurrent:false,isManualOverride:false}});
    expect(tx.result.updateMany).toHaveBeenCalledWith({where:{id:{in:['pending','ru','old']},isBest:true},data:{isBest:false}});
    expect(tx.record.create).toHaveBeenCalledWith(expect.objectContaining({data:expect.objectContaining({seriesCode:'RU',resultId:'ru'})}));
    expect(tx.result.update).toHaveBeenCalledWith({where:{id:'ru'},data:{isBest:true}});
  });
  it('demotes proven detached RU current rows and clears stale manual overrides when automatically reusing history',async()=>{
    const ru=result('ru',150,'2026-01-01T10:00:00Z');
    const historical={...record('historical',ru,null,true),isCurrent:false};
    const detached={id:'detached-ru',classId:'class-1',seriesCode:'RU',resultId:null,result:null,stageId:null,seasonId:null,isCurrent:true,isManualOverride:true};
    const tx=setupRecalc([ru],historical,[detached]);
    await service.recalculateCurrentRecord('RU','class-1');
    expect(tx.record.updateMany).toHaveBeenCalledWith({where:{id:{in:['detached-ru']},isCurrent:true},data:{isCurrent:false,isManualOverride:false}});
    expect(tx.record.update).toHaveBeenCalledWith(expect.objectContaining({where:{id:'historical'},data:expect.objectContaining({isManualOverride:false,isCurrent:true,seriesCode:'RU'})}));
  });
  it('refuses to steal an inconsistent existing source record before clearing any flags',async()=>{
    const ru=result('ru',150,'2026-01-01T10:00:00Z');
    const tx=setupRecalc([ru],record('wrong-series',ru,'KZ'));
    await expect(service.recalculateCurrentRecord('RU','class-1')).rejects.toMatchObject({status:409});
    expect(tx.record.updateMany).not.toHaveBeenCalled();expect(tx.result.updateMany).not.toHaveBeenCalled();
  });
  it('detaches only a proven same-series source record and persists its provenance',async()=>{
    const ru=result('ru',150,'2026-01-01T10:00:00Z');
    const tx=setupRecalc([ru],record('ru-record',ru));
    await service.detachRecordForResult(tx,'RU','class-1','ru');
    expect(tx.record.update).toHaveBeenCalledWith({where:{id:'ru-record'},data:{seriesCode:'RU',resultId:null,isCurrent:false,isManualOverride:false}});
    const conflicting=setupRecalc([ru],record('wrong-series',ru,'INT'));
    await expect(service.detachRecordForResult(conflicting,'RU','class-1','ru')).rejects.toMatchObject({status:409});
    expect(conflicting.record.update).not.toHaveBeenCalled();
  });

  it('rejects undefined or unsupported write scope before any pair query',async()=>{
    const tx=setupRecalc([]);
    for(const scope of [undefined,'KZ','INT']){
      await expect(service.recalculateCurrentRecordForClass(tx,scope,'class-1')).rejects.toMatchObject({status:409});
    }
    expect(tx.$executeRaw).not.toHaveBeenCalled();expect(tx.result.findMany).not.toHaveBeenCalled();
  });

  it('allows record recalculation for Storm Wall classes', async () => {
    const tx = setupRecalc([result('storm', 18.4, '2026-05-01T10:00:00.000Z')]);
    tx.class.findUnique.mockResolvedValue({
      id: 'class-1', code: 'STORM_WALL', name: 'Storm Wall', unit: 'MPS',
      direction: { name: 'Storm Wall' },
    });
    await service.recalculateCurrentRecord('RU','class-1');
    expect(tx.result.findMany).toHaveBeenCalled();
    expect(tx.record.create).toHaveBeenCalled();
  });

  it('respects per-class public record visibility and always hides BassRace', async () => {
    prisma.siteSettings.findUnique.mockResolvedValue({ catalogs: { recordVisibility: { hidden: false, enabled: true, bass: true } } });
    const records = [
      { class: { id: 'hidden', name: 'Limited 2.0', direction: { name: 'SPL' } } },
      { class: { id: 'enabled', name: '1x2', direction: { name: 'SPL' } } },
      { class: { id: 'bass', name: '159.9', direction: { name: 'BassRace' } } },
      { class: { id: 'storm', name: 'Storm Wall', direction: { name: 'Storm Wall' } } },
    ];
    await expect((service as any).filterPublicRecordVisibility(records)).resolves.toEqual([records[1], records[3]]);
  });

  it('limits public current records to published or completed, non-deleted stages', async () => {
    prisma.record.findMany.mockResolvedValue([]);

    await service.findCurrent();

    expect(prisma.record.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        isCurrent: true,
        result: expect.objectContaining({
          registration: expect.objectContaining({
            stage: { season:{OR:[{seriesCode:'RU'},{seriesCode:null}]}, isDeleted: false, status: { in: ['PUBLISHED', 'COMPLETED'] }, resultsPublishedAt: { not: null } },
          }),
        }),
      }),
    }));
  });

  it('does not expose car registration number in public records', () => {
    const includeText = JSON.stringify(service['publicInclude']);
    expect(includeText).not.toContain('registrationNumber');
  });

  it('hides an inactive car in official records without removing the record value', async () => {
    prisma.siteSettings.findUnique.mockResolvedValue({ catalogs: {} });
    prisma.record.findMany.mockResolvedValue([{
      id:'record',value:155,seriesCode:null,resultId:'result',classId:'spl',seasonId:'season',stageId:'stage',
      stage:{id:'stage',seasonId:'season'},class:{id:'spl',name:'SPL'},
      result:{id:'result',registrationId:'reg',registrationClassId:'rc',registrationClass:{id:'rc',classId:'spl',registrationId:'reg',number:{id:'number',registrationId:'reg',stageId:'stage'}},
        registration:{id:'reg',stage:{id:'stage',seasonId:'season',season:{id:'season',seriesCode:null}},
          car:{brand:'Secret',model:'Retired',photoUrl:'/secret',isPublic:true,isActive:false}}}
    }]);
    const rows = await service.findCurrent();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ value: 155, result: { registration: { car: { brand: 'Автомобиль скрыт', model: '', photoUrl: null } } } });
    expect(prisma.record.findMany.mock.calls[0][0].include.result.include.registration.select.car.select.isActive).toBe(true);
  });
});
