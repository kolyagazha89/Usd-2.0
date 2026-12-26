import { jest } from '@jest/globals';

import { ResultsService } from './results.service';

describe('ResultsService', () => {
  const prisma: any = {
    $transaction: jest.fn(),
    result: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
    },
    stage: {
      findUnique: jest.fn(),
    },
  };

  const processing: any = {
    enqueue: jest.fn(),
    processPair: jest.fn(),
  };

  let service: ResultsService;

  const judgeRequest: any = {
    user: {
      sub: 'judge-1',
      role: 'PARTICIPANT',
      customRoleId: 'judge-role',
    },
    ip: '127.0.0.1',
  };

  const adminRequest: any = {
    user: {
      sub: 'admin-1',
      role: 'ADMIN',
    },
    ip: '127.0.0.1',
  };

  beforeEach(() => {
    jest.clearAllMocks();
    processing.processPair.mockResolvedValue({postProcessingPending:false,postProcessingWarnings:[]});
    processing.enqueue.mockResolvedValue(undefined);
    service = new ResultsService(prisma, processing);
  });

  it('includes imported historical results on published public stages before record verification', async () => {
    prisma.stage.findUnique.mockResolvedValue({
      id: 'stage-1',
      status: 'PUBLISHED',
      isDeleted: false,
      resultsPublishedAt: new Date('2026-01-01T00:00:00Z'),
    });
    prisma.result.findMany.mockResolvedValue([]);

    await service.findByStage('stage-1');

    expect(prisma.result.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        registration: {
          stageId: 'stage-1',
          stage: { isDeleted: false, status: { in: ['PUBLISHED', 'COMPLETED'] }, resultsPublishedAt: { not: null } },
        },
      },
      include: expect.any(Object),
    }));
  });

  it('does not expose stage results before explicit publication', async () => {
    prisma.stage.findUnique.mockResolvedValue({ id: 'stage-1', status: 'PUBLISHED', isDeleted: false, resultsPublishedAt: null });
    await expect(service.findByStage('stage-1')).rejects.toThrow('Результаты этого этапа пока не опубликованы');
    expect(prisma.result.findMany).not.toHaveBeenCalled();
  });

  it('publishes name in official result while hiding private profile and vehicle fields', async () => {
    prisma.stage.findUnique.mockResolvedValue({
      id: 'stage-1',
      status: 'PUBLISHED',
      isDeleted: false,
      resultsPublishedAt: new Date('2026-01-01T00:00:00Z'),
    });
    prisma.result.findMany.mockResolvedValue([
      {
        id: 'result-private-1',
        registration: {
          id: 'registration-1',
          participant: {
            id: 'participant-1',
            lastName: 'Private',
            firstName: 'Person',
            middleName: 'Secret',
            team: 'Private Team',
            city: 'Private City',
            photoUrl: 'https://example.invalid/person.jpg',
            isPublic: false,
          },
          car: {
            id: 'car-1',
            brand: 'Private Brand',
            model: 'Private Model',
            color: 'red',
            photoUrl: 'https://example.invalid/car.jpg',
            isPublic: false,
          },
        },
      },
    ]);

    const results = await service.findByStage('stage-1');

    expect(results[0].registration?.participant).toMatchObject({
      lastName: 'Private',
      firstName: 'Person',
      middleName: 'Secret',
      team: null,
      city: null,
      photoUrl: null,
      isPublic: false,
    });
    expect(results[0].registration?.car).toMatchObject({
      brand: 'Автомобиль скрыт',
      model: '',
      color: null,
      photoUrl: null,
      isPublic: false,
    });
  });

  it('keeps scores and places but hides inactive car details from public results', async () => {
    prisma.stage.findUnique.mockResolvedValue({ id: 'stage', status: 'PUBLISHED', isDeleted: false, resultsPublishedAt: new Date() });
    prisma.result.findMany.mockResolvedValue([{ id: 'result', value: 150, place: 1, registration: { id: 'entry', car: { id: 'car', brand: 'Secret', model: 'Retired', photoUrl: '/secret', isPublic: true, isActive: false } } }]);
    const rows = await service.findByStage('stage');
    expect(rows[0]).toMatchObject({ value: 150, place: 1, registration: { car: { brand: 'Автомобиль скрыт', model: '', photoUrl: null } } });
    const query = prisma.result.findMany.mock.calls[0][0];
    expect(query.include.registration.select.car.select.isActive).toBe(true);
  });

  it('rejects result creation from a participant at the service boundary', async () => {
    const participantRequest = {
      user: { sub: 'participant-user', role: 'PARTICIPANT' },
      ip: '127.0.0.1',
    } as any;

    await expect(
      service.create(
        {
          registrationId: 'registration-1',
          registrationClassId: 'registration-class-1',
          value: 150,
          confirmed: true,
        },
        participantRequest,
      ),
    ).rejects.toThrow('Недостаточно прав для внесения результата');

    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects result correction for a judge at the service boundary', async () => {
    await expect(
      service.update('result-1', { value: 151 }, judgeRequest),
    ).rejects.toThrow('Изменение и удаление результатов доступно только ADMIN');

    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  function setupCreateTx(overrides: any = {}) {
    const tx: any = {
      $executeRaw: jest.fn(),
      registration: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'registration-1',
          participantId: 'participant-1',
          stageId: 'stage-1',
          status: 'ACTIVE',
          inspection: {
            status: 'PASSED',
          },
          stage: {
            id: 'stage-1',
            seasonId: 'season-1',
            status: 'PUBLISHED',
            isDeleted: false,
          },
        }),
        findUniqueOrThrow: jest.fn().mockResolvedValue({
          stageId: 'stage-1',
        }),
      },
      stage: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'stage-1',
          seasonId: 'season-1',
        }),
      },
      disqualification: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      registrationClass: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'registration-class-1',
          registrationId: 'registration-1',
          classId: 'class-1',
          class: {
            id: 'class-1',
            name: 'Limited 2.0',
            code: 'L20',
            unit: 'DB',
            isActive: true,
            direction: {
              id: 'direction-1',
              name: 'SPL',
            },
          },
        }),
      },
      stageClass: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'stage-class-1',
          isActive: true,
        }),
      },
      result: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({
          id: 'result-1',
          value: 150.123,
          unit: 'DB',
          place: null,
          notes: null,
          registration: {
            id: 'registration-1',
          },
        }),
        findUnique: jest.fn(),
      },
      auditLog: {
        create: jest.fn().mockResolvedValue({ id: 'audit-1' }),
      },
      ...overrides,
    };

    prisma.$transaction.mockImplementation(async (callback: any) =>
      callback(tx),
    );

    return tx;
  }

  it('allows judging with a pending on-site draft at a venue with no connection', async () => {
    const tx = setupCreateTx();
    tx.registration.findUnique.mockResolvedValue({
      id: 'registration-1', participantId: 'participant-1', stageId: 'stage-1',
      status: 'ACTIVE', source: 'ON_SITE',
      configurationSnapshot: { configurationPending: true },
      inspection: { status: 'PASSED' },
      stage: { id: 'stage-1', seasonId: 'season-1', status: 'PUBLISHED', isDeleted: false },
    });
    prisma.result.findUnique.mockResolvedValue({ id: 'result-1' });
    await service.create({
      registrationId: 'registration-1', registrationClassId: 'registration-class-1',
      value: 150.8, confirmed: true,
    }, judgeRequest);
    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
    expect(processing.enqueue).toHaveBeenCalledWith(tx,{stageId:'stage-1',classId:'class-1'});
    expect(tx.result.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ registrationId: 'registration-1', value: 150.8 }),
    }));
  });

  it('does not save a result when its durable recalculation obligation cannot be written',async()=>{
    const tx=setupCreateTx();
    processing.enqueue.mockRejectedValueOnce(new Error('obligation write failed'));
    await expect(service.create({
      registrationId:'registration-1',registrationClassId:'registration-class-1',value:150.123,confirmed:true,
    },judgeRequest)).rejects.toThrow('obligation write failed');
    expect(tx.result.create).not.toHaveBeenCalled();
    expect(tx.auditLog.create).not.toHaveBeenCalled();
    expect(processing.processPair).not.toHaveBeenCalled();
  });

  it('returns a committed measurement receipt instead of an ambiguous save failure when derived processing is pending',async()=>{
    const tx=setupCreateTx();
    const order:string[]=[];
    prisma.$transaction.mockImplementation(async(callback:any)=>{
      const result=await callback(tx);
      order.push('commit');
      return result;
    });
    processing.enqueue.mockImplementationOnce(async()=>{order.push('enqueue');});
    tx.result.create.mockImplementationOnce(async()=>{order.push('result');return {id:'result-1',value:150.123};});
    processing.processPair.mockImplementationOnce(async()=>{
      order.push('process');
      return {postProcessingPending:true,postProcessingWarnings:['Пересчёт мест ожидает повторной обработки.']};
    });
    prisma.result.findUnique.mockResolvedValueOnce({id:'result-1',value:150.123});
    const receipt=await service.create({
      registrationId:'registration-1',registrationClassId:'registration-class-1',value:150.123,confirmed:true,
    },judgeRequest);
    expect(order).toEqual(['enqueue','result','commit','process']);
    expect(receipt).toMatchObject({id:'result-1',value:150.123,postProcessingPending:true,postProcessingWarnings:['Пересчёт мест ожидает повторной обработки.']});
  });

  it('returns the original committed receipt and explicit warning when confirmation readback fails',async()=>{
    const tx=setupCreateTx();
    prisma.result.findUnique.mockRejectedValueOnce(new Error('readback unavailable'));
    const receipt=await service.create({
      registrationId:'registration-1',registrationClassId:'registration-class-1',value:150.123,confirmed:true,
    },judgeRequest);
    expect(tx.result.create).toHaveBeenCalledTimes(1);
    expect(receipt).toMatchObject({id:'result-1',value:150.123,postProcessingPending:true,postProcessingWarnings:[expect.stringContaining('Повторно вводить результат не нужно')]});
  });

  it('rejects a result when inspection is FAILED', async () => {
    setupCreateTx({
      registration: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'registration-1',
          participantId: 'participant-1',
          stageId: 'stage-1',
          status: 'ACTIVE',
          inspection: {
            status: 'FAILED',
          },
          stage: {
            id: 'stage-1',
            seasonId: 'season-1',
            status: 'PUBLISHED',
            isDeleted: false,
          },
        }),
      },
    });

    await expect(
      service.create(
        {
          registrationId: 'registration-1',
          registrationClassId: 'registration-class-1',
          value: 150,
          confirmed: true,
        },
        judgeRequest,
      ),
    ).rejects.toThrow(
      'Участник не допущен после инспекции: результат недоступен',
    );
  });

  it('rejects a result when the shared participant-stage inspection is FAILED even if a legacy registration inspection passed', async () => {
    setupCreateTx({
      registration: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'registration-1',
          participantId: 'participant-1',
          stageId: 'stage-1',
          status: 'ACTIVE',
          inspection: { status: 'PASSED' },
          stageInspection: { status: 'FAILED' },
          stage: { id: 'stage-1', seasonId: 'season-1', status: 'PUBLISHED', isDeleted: false },
        }),
      },
    });
    await expect(service.create({
      registrationId: 'registration-1',
      registrationClassId: 'registration-class-1',
      value: 150,
      confirmed: true,
    }, judgeRequest)).rejects.toThrow('Участник не допущен после инспекции: результат недоступен');
  });

  it('direct result creation respects a recorded failed BassRace class inspection', async () => {
    const tx=setupCreateTx();
    const bass={id:'registration-class-1',registrationId:'registration-1',classId:'bass',
      class:{id:'bass',name:'BassRace 129.9',unit:'DB',isActive:true,direction:{name:'BassRace'}},inspection:{status:'FAILED'}};
    tx.registrationClass.findUnique.mockResolvedValue(bass);
    await expect(service.create({registrationId:'registration-1',registrationClassId:'registration-class-1',value:129,confirmed:true},judgeRequest))
      .rejects.toThrow('Инспекция класса BassRace не пройдена');
    expect(tx.registrationClass.findUnique).toHaveBeenCalledWith(expect.objectContaining({include:expect.objectContaining({inspection:{select:{status:true}}})}));
    expect(tx.result.create).not.toHaveBeenCalled();
    expect(tx.auditLog.create).not.toHaveBeenCalled();
    // Existing imported or general-only inspections remain admissible.
    for (const inspection of [null,{status:'PASSED'}]) {
      tx.registrationClass.findUnique.mockResolvedValue({...bass,inspection});
      prisma.result.findUnique.mockResolvedValue({id:'result-1'});
      await expect(service.create({registrationId:'registration-1',registrationClassId:'registration-class-1',value:129,confirmed:true},judgeRequest)).resolves.toBeDefined();
    }
  });

  it('allows exactly one result for a registration class', async () => {
    const tx = setupCreateTx({
      result: {
        findFirst: jest.fn().mockResolvedValue({ id: 'existing-result' }),
        create: jest.fn(),
      },
    });

    await expect(
      service.create(
        {
          registrationId: 'registration-1',
          registrationClassId: 'registration-class-1',
          value: 150,
          confirmed: true,
        },
        judgeRequest,
      ),
    ).rejects.toThrow('Для этого класса результат уже внесён');

    expect(tx.result.create).not.toHaveBeenCalled();
  });

  it('takes measurement unit from the class instead of trusting the client', async () => {
    const tx = setupCreateTx();

    prisma.result.findUnique.mockResolvedValue({
      id: 'result-1',
    });

    await service.create(
      {
        registrationId: 'registration-1',
        registrationClassId: 'registration-class-1',
        value: 150.123,
          confirmed: true,
      },
      judgeRequest,
    );

    expect(tx.result.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          unit: 'DB',
          createdByUserId: 'judge-1',
        }),
      }),
    );
  });

  it('writes an audit entry when a judge creates a result', async () => {
    const tx = setupCreateTx();
    prisma.result.findUnique.mockResolvedValue({ id: 'result-1' });

    await service.create(
      {
        registrationId: 'registration-1',
        registrationClassId: 'registration-class-1',
        value: 150,
          confirmed: true,
      },
      judgeRequest,
    );

    expect(tx.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'RESULT_CREATED',
          entity: 'Result',
          entityId: 'result-1',
          userId: 'judge-1',
        }),
      }),
    );
  });

  it('updates only through the admin path and records before/after audit data', async () => {
    const tx: any = {
      result: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'result-1',
          value: { toString: () => '150.000' },
          unit: 'DB',
          place: 2,
          notes: 'old',
          registrationId: 'registration-1',
          registration: {
            status: 'ACTIVE',
            participantId: 'participant-1',
            stageId: 'stage-1',
            inspection: { status: 'PASSED' },
            stage: {
              isDeleted: false,
              status: 'PUBLISHED',
              seasonId: 'season-1',
            },
          },
          registrationClassId: 'registration-class-1',
          registrationClass: {
            classId: 'class-1',
            class: { name: 'Limited 2.0' },
          },
        }),
        update: jest.fn().mockResolvedValue({
          id: 'result-1',
          value: { toString: () => '151.000' },
          unit: 'DB',
          place: 1,
          notes: 'corrected',
        }),
      },
      stage: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'stage-1',
          seasonId: 'season-1',
        }),
      },
      disqualification: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      auditLog: {
        create: jest.fn().mockResolvedValue({}),
      },
    };

    prisma.$transaction.mockImplementation(async (callback: any) =>
      callback(tx),
    );

    prisma.result.findUnique.mockResolvedValue({
      id: 'result-1',
    });

    await service.update(
      'result-1',
      {
        value: 151,
        place: 1,
        notes: 'corrected',
      },
      adminRequest,
    );

    expect(tx.result.update).toHaveBeenCalled();
    expect(tx.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'RESULT_CORRECTED',
          userId: 'admin-1',
        }),
      }),
    );
  });
  function setupCorrectTx(stageInspection: any, inspection: any) {
    const tx: any = {
      result: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'r-1', value: {toString:()=> '151.25'}, unit:'DB',place:1,notes:null,
          registration:{
            status:'ACTIVE',participantId:'p-1',stageId:'stage-1',inspection,stageInspection,
            stage:{id:'stage-1',status:'COMPLETED',isDeleted:false,seasonId:'season-1'},
          },
          registrationClass:{classId:'class-1',class:{id:'class-1',name:'Limited 2.0'}},
        }),
        update: jest.fn().mockResolvedValue({
          id:'r-1',value:{toString:()=> '152.5'},unit:'DB',place:1,notes:'Correction',
        }),
      },
      stage:{findUnique:jest.fn().mockResolvedValue({id:'stage-1',seasonId:'season-1'})},
      disqualification:{findMany:jest.fn().mockResolvedValue([])},
      auditLog:{create:jest.fn().mockResolvedValue({id:'audit-1'})},
    };
    prisma.$transaction.mockImplementation(async (fn:any)=>fn(tx));
    prisma.result.findUnique.mockResolvedValue({id:'r-1'});
    return tx;
  }

  it('allows an ADMIN correction on a registration with only the shared PASSED inspection', async () => {
    const tx=setupCorrectTx({status:'PASSED'},null);
    await expect(service.update('r-1',{value:152.5,notes:'Correction'},adminRequest)).resolves.toBeDefined();
    expect(tx.result.findUnique).toHaveBeenCalledWith(expect.objectContaining({
      include:expect.objectContaining({registration:expect.objectContaining({
        include:expect.objectContaining({stageInspection:true,inspection:true}),
      })}),
    }));
    expect(tx.result.update).toHaveBeenCalledTimes(1);
    expect(tx.auditLog.create).toHaveBeenCalledTimes(1);
  });

  it('blocks correction when shared inspection FAILED, even if old vehicle inspection passed', async () => {
    const tx=setupCorrectTx({status:'FAILED'}, {status:'PASSED'});
    await expect(service.update('r-1',{value:152.5},adminRequest)).rejects.toThrow(
      'Нельзя изменить результат участника, не допущенного к соревнованиям',
    );
    expect(tx.result.update).not.toHaveBeenCalled();
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });

  it('cannot correct a result for a failed BassRace-specific inspection', async () => {
    const tx=setupCorrectTx({status:'PASSED'},null);
    const existing=await tx.result.findUnique();
    tx.result.findUnique.mockResolvedValue({...existing,registrationClass:{classId:'bass',class:{name:'129.9',direction:{name:'BassRace'}},inspection:{status:'FAILED'}}});
    await expect(service.update('r-1',{value:129.8},adminRequest)).rejects.toThrow('Инспекция класса BassRace не пройдена');
    expect(tx.result.update).not.toHaveBeenCalled();
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });

  it('requires any passed inspection before correction, matching result creation', async () => {
    const tx=setupCorrectTx(null,null);
    await expect(service.update('r-1',{value:152.5},adminRequest)).rejects.toThrow(
      'Нельзя изменить результат без пройденной инспекции',
    );
    expect(tx.result.update).not.toHaveBeenCalled();
  });

});
