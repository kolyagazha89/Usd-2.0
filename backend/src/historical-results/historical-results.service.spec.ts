import {russianResultWhere} from '../common/sporting-scope';
import { jest } from '@jest/globals';

import { HistoricalResultsService } from './historical-results.service';

describe('HistoricalResultsService', () => {
  const prisma: any = { $transaction: jest.fn(), result: { findMany: jest.fn(), findFirst: jest.fn(), findUnique: jest.fn(), findUniqueOrThrow: jest.fn() } };
  const records: any = {
    createFromResultIfEligible: jest.fn(),
    syncAfterResultUpdate: jest.fn(),
    lockRecordPair:jest.fn().mockResolvedValue(undefined),
  };
  const ranking: any = { recalculateByStageClass: jest.fn() };

  const admin1: any = { user: { sub: 'admin-1', role: 'ADMIN' }, ip: '127.0.0.1' };
  const admin2: any = { user: { sub: 'admin-2', role: 'ADMIN' }, ip: '127.0.0.2' };
  const judge: any = { user: { sub: 'judge-1', role: 'JUDGE' }, ip: '127.0.0.3' };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('loads only a bounded projection and counts pending rows across the selected season',async()=>{
    prisma.result.findMany.mockResolvedValue([{id:'r1'}]);prisma.result.count=jest.fn().mockResolvedValueOnce(151).mockResolvedValueOnce(101);
    prisma.season={findMany:jest.fn().mockResolvedValue([{year:2026},{year:2025}])};
    const response=await new HistoricalResultsService(prisma,records,ranking).findAllAdmin({season:'2025',page:'2',limit:'50',status:'PENDING'});
    expect(response).toEqual({items:[{id:'r1'}],total:151,pending:101,seasons:['2026','2025'],page:2,limit:50});
    const query=prisma.result.findMany.mock.calls[0][0];expect(query.take).toBe(50);expect(query.skip).toBe(50);
    expect(query.where).toEqual({AND:[russianResultWhere()],isHistorical:true,verificationStatus:'PENDING',registration:{stage:{season:{year:2025}}}});
    expect(query.include).toBeUndefined();expect(query.select.registration.select.configurationSnapshot).toBeUndefined();expect(query.select.registration.select.stage.select.rulesSnapshot).toBeUndefined();
    expect(query.select.registration.select.participant.select.phone).toBeUndefined();
  });
  it.each([{limit:'101'},{limit:'0'},{page:'-1'},{page:'no'},{season:'bad'},{status:'BAD'}])('rejects invalid list scope before querying: %j',async query=>{
    await expect(new HistoricalResultsService(prisma,records,ranking).findAllAdmin(query)).rejects.toThrow();expect(prisma.result.findMany).not.toHaveBeenCalled();
  });
  it('verifies a bounded chunk and returns the number left for the next request',async()=>{
    prisma.result.findMany.mockResolvedValue([{id:'r1',createdByUserId:'admin-1',registration:{stageId:'s1'},registrationClass:{classId:'c1'}}]);
    prisma.result.count=jest.fn().mockResolvedValue(77);
    const tx:any={result:{updateMany:jest.fn().mockResolvedValue({count:1})},auditLog:{createMany:jest.fn().mockResolvedValue({count:1})}};
    prisma.$transaction.mockImplementation(async(fn:any)=>fn(tx));records.recalculateCurrentRecord=jest.fn().mockResolvedValue([]);ranking.recalculateByStageClass.mockResolvedValue([]);
    const result=await new HistoricalResultsService(prisma,records,ranking).verifyAll(admin1,'2025');
    expect(result.processed).toBe(1);expect(result.remaining).toBe(77);expect(prisma.result.findMany).toHaveBeenCalledWith(expect.objectContaining({take:100}));
    expect(prisma.result.count).toHaveBeenCalledWith({where:{AND:[russianResultWhere()],isHistorical:true,verificationStatus:'PENDING',registration:{stage:{season:{year:2025}}}}});
  });
  it('scopes bulk verification to the selected season', async () => {
    prisma.result.findMany.mockResolvedValue([]);
    await new HistoricalResultsService(prisma, records, ranking).verifyAll(admin1, '2025');
    expect(prisma.result.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: {AND:[russianResultWhere()],isHistorical:true, verificationStatus:'PENDING', registration:{stage:{season:{year:2025}}}},
    }));
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
  it('rejects malformed season instead of verifying all seasons', async () => {
    await expect(new HistoricalResultsService(prisma, records, ranking).verifyAll(admin1, 'oops')).rejects.toThrow('Укажите год');
    expect(prisma.result.findMany).not.toHaveBeenCalled();
  });
  it('allows creation only for ADMIN', async () => {
    const service = new HistoricalResultsService(prisma, records, ranking);

    await expect(service.create({
      stageId: 'stage-1',
      participantId: 'participant-1',
      participantNumber: 10,
      classId: 'class-1',
      value: 150,
    } as any, judge)).rejects.toThrow('Исторические результаты может вносить только администратор');

    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it.each([true,false])('historical result on fee-backed stage requires exact existing class/number (%s)',async exact=>{
    const tx:any={
      $executeRaw:jest.fn(),$queryRaw:jest.fn(async()=>[{id:'registration-class'}]),
      stage:{findUnique:jest.fn(async()=>({id:'stage',status:'COMPLETED',date:new Date('2026-01-01'),isDeleted:false}))},
      participant:{findUnique:jest.fn(async()=>({id:'p'}))},
      class:{findUnique:jest.fn(async()=>({id:'class',name:'SPL',unit:'DB',isActive:true}))},
      stageClass:{findUnique:jest.fn(async()=>({id:'sc',isActive:true}))},
      entryFeeParticipationCycle:{findFirst:jest.fn(async()=>({id:'existing-cycle'}))},
      car:{findUnique:jest.fn(async()=>({id:'car',participantId:'p'})),create:jest.fn()},
      registration:{findUnique:jest.fn(async()=>({id:'r',participantId:'p',participantNumber:10,status:'ACTIVE'})),create:jest.fn()},
      registrationNumber:{findUnique:jest.fn(async()=>({id:'number',registrationId:'r'})),create:jest.fn()},
      registrationClass:{findUnique:jest.fn(async()=>exact?{id:'registration-class',numberId:'number'}:null),upsert:jest.fn()},
      result:{findUnique:jest.fn(async()=>null),create:jest.fn(async()=>({id:'result'}))},
      auditLog:{create:jest.fn()},
    };
    prisma.$transaction.mockImplementation(async(fn:any)=>fn(tx));
    const service=new HistoricalResultsService(prisma,records,ranking);
    const attempt=service.create({stageId:'stage',participantId:'p',carId:'car',participantNumber:10,classId:'class',value:150} as any,admin1);
    if(exact)await expect(attempt).resolves.toEqual({id:'result'});
    else await expect(attempt).rejects.toMatchObject({response:{code:'FEE_STAGE_MUTATION_PROTECTED'}});
    expect(tx.registration.create).not.toHaveBeenCalled();expect(tx.registrationNumber.create).not.toHaveBeenCalled();expect(tx.registrationClass.upsert).not.toHaveBeenCalled();
    expect(tx.result.create).toHaveBeenCalledTimes(exact?1:0);
  });
  it('allows the same ADMIN to verify a pending historical result', async () => {
    const verified = {
      id: 'result-1',
      isHistorical: true,
      verificationStatus: 'VERIFIED',
      createdByUserId: 'admin-1',
      registration: { stageId: 'stage-2019' },
      registrationClass: { classId: 'class-1' },
    };
    const tx: any = {
      result: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'result-1',
          isHistorical: true,
          verificationStatus: 'PENDING',
          createdByUserId: 'admin-1',
          registrationClass:{classId:'class-1'},
        }),
        update: jest.fn().mockResolvedValue(verified),
      },
      auditLog: { create: jest.fn().mockResolvedValue({}) },
    };
    prisma.$transaction.mockImplementation(async (callback: any) => callback(tx));
    prisma.result.findFirst.mockResolvedValue(verified);
    const service = new HistoricalResultsService(prisma, records, ranking);

    await service.verify('result-1', admin1);

    expect(tx.result.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'result-1',AND:[russianResultWhere()] },
      data: expect.objectContaining({
        verificationStatus: 'VERIFIED',
        verifiedByUserId: 'admin-1',
      }),
    }));
    expect(records.createFromResultIfEligible).toHaveBeenCalledWith('result-1');
    expect(ranking.recalculateByStageClass).toHaveBeenCalledWith('stage-2019', 'class-1');
  });

  it('verifies a historical result and immediately recalculates records and ranking', async () => {
    const verified = {
      id: 'result-1',
      isHistorical: true,
      verificationStatus: 'VERIFIED',
      createdByUserId: 'admin-1',
      registration: { stageId: 'stage-2019' },
      registrationClass: { classId: 'class-1' },
    };
    const tx: any = {
      result: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'result-1',
          isHistorical: true,
          verificationStatus: 'PENDING',
          createdByUserId: 'admin-1',
          registrationClass:{classId:'class-1'},
        }),
        update: jest.fn().mockResolvedValue(verified),
      },
      auditLog: { create: jest.fn().mockResolvedValue({}) },
    };
    prisma.$transaction.mockImplementation(async (callback: any) => callback(tx));
    prisma.result.findFirst.mockResolvedValue(verified);
    const service = new HistoricalResultsService(prisma, records, ranking);

    await service.verify('result-1', admin2);

    expect(tx.result.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'result-1',AND:[russianResultWhere()] },
      data: expect.objectContaining({
        verificationStatus: 'VERIFIED',
        verifiedByUserId: 'admin-2',
      }),
    }));
    expect(tx.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: 'HISTORICAL_RESULT_VERIFIED' }),
    }));
    expect(records.createFromResultIfEligible).toHaveBeenCalledWith('result-1');
    expect(ranking.recalculateByStageClass).toHaveBeenCalledWith('stage-2019', 'class-1');
  });

  it('does not allow editing a pending historical result', async () => {
    const tx: any = {
      result: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'result-1',
          isHistorical: true,
          verificationStatus: 'PENDING',
          value: 150,
          registration: { stage: { id: 'stage-1' } },
        }),
      },
    };
    prisma.$transaction.mockImplementation(async (callback: any) => callback(tx));
    const service = new HistoricalResultsService(prisma, records, ranking);

    await expect(service.update('result-1', { value: 151 }, admin2)).rejects.toThrow(
      'Редактировать можно только подтверждённый исторический результат',
    );
  });

  it('puts a corrected verified historical result back into pending and recalculates immediately', async () => {
    const tx: any = {
      result: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'result-1',
          isHistorical: true,
          verificationStatus: 'VERIFIED',
          registrationClass:{classId:'class-1'},
          value: { toString: () => '150.000' },
          place: 1,
          notes: 'old',
          registration: { stage: { stageId: 'stage-2019' } },
        }),
        update: jest.fn().mockResolvedValue({
          id: 'result-1',
          value: { toString: () => '152.300' },
          place: 1,
          notes: 'corrected',
        }),
      },
      auditLog: { create: jest.fn().mockResolvedValue({}) },
    };
    prisma.$transaction.mockImplementation(async (callback: any) => callback(tx));
    prisma.result.findUniqueOrThrow = jest.fn().mockResolvedValue({
      registration: { stageId: 'stage-2019' },
      registrationClass: { classId: 'class-1' },
    });
    prisma.result.findFirst.mockResolvedValue({
      id: 'result-1',
      isHistorical: true,
      verificationStatus: 'PENDING',
    });
    const service = new HistoricalResultsService(prisma, records, ranking);

    await service.update('result-1', { value: 152.3, notes: 'corrected' }, admin2);

    expect(tx.result.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        value: 152.3,
        verificationStatus: 'PENDING',
        verifiedByUserId: null,
        verifiedAt: null,
      }),
    }));
    expect(records.syncAfterResultUpdate).toHaveBeenCalledWith('result-1');
    expect(ranking.recalculateByStageClass).toHaveBeenCalledWith('stage-2019', 'class-1');
  });
});
