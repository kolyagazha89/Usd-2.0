import { jest } from '@jest/globals';
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import {quoteEntryFee} from '../registrations/entry-fee-quote';
import { InspectionsService } from './inspections.service';
import { PrismaService } from '../prisma/prisma.service';

describe('InspectionsService', () => {
  const actor = { userId: 'judge-1', role: 'PARTICIPANT' as const, customRoleId: 'judge-role', ipAddress: '127.0.0.1' };
  const stageScope = {season:{OR:[{seriesCode:'RU'},{seriesCode:null}]}};
  const regScope = {stage:stageScope};
  const clsScope = {registration:regScope,number:{stage:stageScope,registration:regScope}};
  const numberOwner={registrationId:'registration-1',stageId:'stage-1'};
  const registration = {
    id: 'registration-1',
    participantId: 'participant-1',
    stageId: 'stage-1',
    carId: 'car-1',
    status: 'ACTIVE',
    stage: { isDeleted: false, status: 'PUBLISHED' },
    inspection: null,
    stageInspection: null,
    results: [],
    classes: [],
  };
  const existing = {
    id: 'inspection-1',
    participantId: 'participant-1',
    stageId: 'stage-1',
    registrationId: 'registration-1',
    status: 'PASSED',
    notes: null,
    createdByUserId: 'judge-1',
    checkedByUserId: 'judge-1',
    registration: {
      id:registration.id,stageId:registration.stageId,participantId:registration.participantId,
      results: [],
      classes: [],
    },
  };
  let prisma: any;
  let service: InspectionsService;
  let tx: any;

  beforeEach(() => {
    tx = {
      $executeRaw: jest.fn(),
      $queryRaw: jest.fn(async (_sql:TemplateStringsArray,id:string)=>[{id}]),
      registrationNumber: {
        findFirst: jest.fn().mockResolvedValue({ number: 6 }),
        findMany: jest.fn().mockResolvedValue([]),
        create: jest.fn().mockResolvedValue({ id: 'number-new', number: 7, isPrimary: false }),
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      registration: { findUnique: jest.fn().mockResolvedValue(registration), findFirst: jest.fn().mockResolvedValue(null), findMany: jest.fn().mockResolvedValue([]), updateMany: jest.fn().mockResolvedValue({count:1}) },
      participantStageInspection: {
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockImplementation(async ({ data }) => ({ ...existing, ...data, id: 'inspection-new', registrations: [] })),
        update: jest.fn().mockImplementation(async ({ data }) => ({ ...existing, ...data, registrations: [] })),
        delete: jest.fn().mockResolvedValue(existing),
      },
      inspection: {
        create: jest.fn().mockImplementation(async ({ data }) => ({ ...existing, ...data, id: 'inspection-new' })),
        update: jest.fn().mockImplementation(async ({ data }) => ({ ...existing, ...data })),
        delete: jest.fn().mockResolvedValue(existing),
      },
      teamMembership: { findUnique: jest.fn().mockResolvedValue(null) },
      auditLog: { create: jest.fn().mockResolvedValue({ id: 'audit-1' }), findFirst: jest.fn().mockResolvedValue(null) },
    };
    prisma = {
      participantStageInspection: { findUnique: jest.fn().mockResolvedValue({ ...existing, registrations: [] }) },
      inspection: { findUnique: jest.fn().mockResolvedValue(existing) },
      $transaction: jest.fn().mockImplementation(async (callback) => callback(tx)),
    };
    tx.inspection.findUnique = prisma.inspection.findUnique;
    service = new InspectionsService(prisma as PrismaService);
  });

  it.each(['KZ','INT','unknown',null,['RU','RU']])('rejects explicit unsupported scope %j without reading or mutating',async(scope)=>{
    await expect(service.findOne('inspection-1',scope)).rejects.toBeDefined();
    await expect(service.create({registrationId:'registration-1',status:'PASSED'},actor,scope)).rejects.toBeDefined();
    expect(prisma.inspection.findUnique).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects a foreign stage before a scanner can look up the global identity',async()=>{
    prisma.stage={findUnique:jest.fn().mockResolvedValue(null)};
    prisma.participant={findUnique:jest.fn()};
    await expect(service.resolveUsdId('b'.repeat(48),'foreign')).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.stage.findUnique).toHaveBeenCalledWith({where:{id:'foreign',AND:[stageScope]},select:{id:true}});
    expect(prisma.participant.findUnique).not.toHaveBeenCalled();
  });

  it('does not disclose a cross-stage shared-inspection registration',async()=>{
    prisma.inspection.findUnique.mockResolvedValue(null);
    prisma.participantStageInspection.findUnique.mockResolvedValue({...existing,registrations:[
      {...registration,classes:[{id:'class-1',registrationId:'registration-1',numberId:'number-1',number:{id:'number-1',...numberOwner},results:[{id:'good-result',registrationId:'registration-1',registrationClassId:'class-1'},{id:'bad-result',registrationId:'foreign',registrationClassId:'class-1'}]}],numbers:[],results:[{id:'good-result',registrationId:'registration-1',registrationClassId:'class-1'},{id:'bad-result',registrationId:'foreign',registrationClassId:'class-1'}]},
      {...registration,id:'foreign',stageId:'other-stage',classes:[],numbers:[]},
    ]});
    const found:any=await service.findOne('inspection-1');
    expect(found.registrations.map((row:any)=>row.id)).toEqual(['registration-1']);
    expect(found.registrations[0].results).toEqual([{id:'good-result'}]);
    expect(found.registrations[0].classes[0].results).toEqual([{id:'good-result'}]);
    await expect(service.remove('inspection-1',actor)).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('does not return an old offline receipt after registration leaves the supported scope',async()=>{
    tx.registration.findUnique.mockResolvedValue(null);
    await expect(service.syncOfflineInspection({
      operationId:'11111111-1111-4111-8111-111111111111',stageId:'stage-1',
      registrationId:'registration-1', actorId:actor.userId,createdAt:new Date().toISOString(),status:'PASSED',
    },actor)).rejects.toBeInstanceOf(ConflictException);
    expect(tx.auditLog.findFirst).not.toHaveBeenCalled();
    expect(tx.inspection.create).not.toHaveBeenCalled();
  });

  it('requires authoritative local active-stage pointer before an inspection mutation',async()=>{
    const oldMode=process.env.USD_VENUE_LAN_MODE,oldStage=process.env.VENUE_STAGE_ID;
    process.env.USD_VENUE_LAN_MODE='true';process.env.VENUE_STAGE_ID='stage-1';
    tx.$queryRaw=jest.fn().mockResolvedValue([{stageId:'other'}]);
    try{
      await expect(service.create({registrationId:'registration-1',status:'PASSED'},actor)).rejects.toBeInstanceOf(NotFoundException);
      expect(tx.registration.findUnique).not.toHaveBeenCalled();
      expect(tx.inspection.create).not.toHaveBeenCalled();
    }finally{
      if(oldMode===undefined)delete process.env.USD_VENUE_LAN_MODE;else process.env.USD_VENUE_LAN_MODE=oldMode;
      if(oldStage===undefined)delete process.env.VENUE_STAGE_ID;else process.env.VENUE_STAGE_ID=oldStage;
    }
  });

  it('takes BassRace then stage then exact registration lock before fresh read and mutation',async()=>{
    await service.create({registrationId:registration.id,status:'FAILED',notes:'No'} ,actor);
    expect(tx.$executeRaw.mock.calls.filter((call:any[])=>call[1]!==undefined).slice(0,3).map((call:any[])=>call[1])).toEqual(['bassrace-import:stage-1','stage-1',registration.id]);
    expect(tx.$queryRaw.mock.calls[0][0].join('')).toContain('FOR UPDATE OF r');
    expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function),{isolationLevel:'ReadCommitted',timeout:5000,maxWait:3000});
    expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(tx.inspection.create.mock.invocationCallOrder[0]);
  });
  it('denies a result committed while the Serializable transaction waited; no write, no automatic retry',async()=>{
    const stale={...registration,results:[]};
    tx.registration.findUnique.mockResolvedValue(stale);
    const fresh={...tx,registration:{...tx.registration,findUnique:jest.fn().mockResolvedValue({...registration,results:[{id:'committed-result'}]})}};
    prisma.$transaction.mockImplementation(async (run:any,options:any)=>run(options.isolationLevel==='ReadCommitted'?fresh:tx));
    await expect(service.create({registrationId:registration.id,status:'FAILED',notes:'No'},actor)).rejects.toMatchObject({status:409,response:{code:'INSPECTION_STATE_CHANGED'}});
    expect(tx.inspection.create).not.toHaveBeenCalled();expect(tx.auditLog.create).not.toHaveBeenCalled();
  });
  it('locks shared membership in exact sorted order and denies an attached member not visible in the old snapshot',async()=>{
    prisma.inspection.findUnique.mockResolvedValue(null);
    const first={...existing,registrations:[{...registration,id:'z'},{...registration,id:'a'}]};
    prisma.participantStageInspection.findUnique.mockResolvedValue(first);
    tx.participantStageInspection.findUnique.mockResolvedValue(first);
    const fresh={...tx,participantStageInspection:{...tx.participantStageInspection,findUnique:jest.fn().mockResolvedValue({...first,registrations:[...first.registrations,{...registration,id:'newly-attached'}]})}};
    prisma.$transaction.mockImplementation(async (run:any,options:any)=>run(options.isolationLevel==='ReadCommitted'?fresh:tx));
    await expect(service.update('inspection-1',{status:'FAILED',notes:'No'},actor)).rejects.toMatchObject({status:409});
    expect(tx.$executeRaw.mock.calls.filter((call:any[])=>call[1]!==undefined).slice(0,4).map((call:any[])=>call[1])).toEqual(['bassrace-import:stage-1','stage-1','a','z']);
    expect(tx.participantStageInspection.update).not.toHaveBeenCalled();expect(tx.auditLog.create).not.toHaveBeenCalled();
  });
  it('maps exact lock timeout but not an ambiguous interactive-transaction error',async()=>{
    tx.$executeRaw.mockRejectedValueOnce({code:'P2010',meta:{code:'55P03'}});
    await expect(service.create({registrationId:registration.id,status:'FAILED',notes:'No'},actor)).rejects.toMatchObject({status:409,response:{retryable:true}});
    const unknown={code:'P2028'};tx.$executeRaw.mockRejectedValueOnce(unknown);
    await expect(service.create({registrationId:registration.id,status:'FAILED',notes:'No'},actor)).rejects.toBe(unknown);
    expect(tx.inspection.create).not.toHaveBeenCalled();
  });
  it('maps serialization conflict to a single explicit retryable 409 without silently retrying',async()=>{
    tx.$queryRaw.mockRejectedValueOnce({code:'P2010',meta:{code:'40001'}});
    await expect(service.create({registrationId:registration.id,status:'FAILED',notes:'No'},actor)).rejects.toMatchObject({status:409,response:{code:'INSPECTION_STATE_CHANGED'}});
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);expect(tx.inspection.create).not.toHaveBeenCalled();
  });
  it('requires a comment when a check fails', async () => {
    await expect(service.create(
      { registrationId: 'registration-1', status: 'FAILED' },
      actor,
    )).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('creates one inspection and audits its creation', async () => {
    const result = await service.create(
      { registrationId: 'registration-1', status: 'FAILED', notes: 'Не закреплён аккумулятор' },
      actor,
    );
    expect(result.status).toBe('FAILED');
    expect(tx.inspection.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        status: 'FAILED',
        createdByUserId: actor.userId,
        checkedByUserId: actor.userId,
      }),
    }));
    expect(tx.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: 'VEHICLE_INSPECTION_CREATED', entityId: 'inspection-new' }),
    }));
  });

  it('captures the approved team name and ID on the first passed inspection',async()=>{
    tx.teamMembership.findUnique.mockResolvedValue({
      status:'APPROVED', team:{id:'team-1',name:'Team First',isActive:true},
    });
    await service.create({registrationId:registration.id,status:'PASSED'},actor);
    expect(tx.teamMembership.findUnique).toHaveBeenCalledWith({
      where:{participantId:registration.participantId}, select:expect.any(Object),
    });
    expect(tx.registration.updateMany).toHaveBeenCalledWith({
      where:{id:registration.id,teamAffiliationCapturedAt:null,AND:[regScope]},
      data:expect.objectContaining({
        teamIdAtInspection:'team-1',teamNameAtInspection:'Team First',
        teamAffiliationCapturedAt:expect.any(Date),
      }),
    });
  });

  it('freezes absence of a team and does not rewrite it when the participant joins later',async()=>{
    await service.create({registrationId:registration.id,status:'PASSED'},actor);
    expect(tx.registration.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data:expect.objectContaining({teamIdAtInspection:null,teamNameAtInspection:null}),
    }));
    tx.registration.findUnique.mockImplementation(async ({select}:any)=>
      select?.teamAffiliationCapturedAt
        ? {teamAffiliationCapturedAt:new Date()} : registration);
    tx.teamMembership.findUnique.mockResolvedValue({
      status:'APPROVED',team:{id:'team-later',name:'Team Later',isActive:true},
    });
    await service.create({registrationId:registration.id,status:'PASSED'},actor);
    expect(tx.registration.updateMany).toHaveBeenCalledTimes(1);
    expect(tx.teamMembership.findUnique).toHaveBeenCalledTimes(1);
  });

  it('reuses the same team for two cars inspected at the same stage despite a later team switch',async()=>{
    tx.registration.findFirst.mockResolvedValue({
      teamIdAtInspection:'team-first',teamNameAtInspection:'Team First',
      teamAffiliationCapturedAt:new Date('2026-10-30T10:00:00Z'),
    });
    tx.teamMembership.findUnique.mockResolvedValue({
      status:'APPROVED',team:{id:'team-second',name:'Team Second',isActive:true},
    });
    await service.create({registrationId:registration.id,status:'PASSED'},actor);
    expect(tx.registration.findFirst).toHaveBeenCalledWith({
      where:{
        stageId:registration.stageId,participantId:registration.participantId,AND:[regScope],
        id:{not:registration.id},teamAffiliationCapturedAt:{not:null},
      },
      orderBy:[{teamAffiliationCapturedAt:'asc'},{id:'asc'}],
      select:expect.any(Object),
    });
    expect(tx.teamMembership.findUnique).not.toHaveBeenCalled();
    expect(tx.registration.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data:{
        teamIdAtInspection:'team-first',teamNameAtInspection:'Team First',
        teamAffiliationCapturedAt:new Date('2026-10-30T10:00:00Z'),
      },
    }));
  });

  it('never attributes a new team when an old published stage was temporarily unpublished',async()=>{
    tx.auditLog.findFirst.mockResolvedValue({id:'publication-audit'});
    await service.create({registrationId:registration.id,status:'PASSED'},actor);
    expect(tx.auditLog.findFirst).toHaveBeenCalledWith({
      where:{
        entity:'Stage',entityId:registration.stageId,
        action:'STAGE_RESULTS_PUBLISHED',
      },
      select:{id:true},
    });
    expect(tx.teamMembership.findUnique).not.toHaveBeenCalled();
    expect(tx.registration.updateMany).not.toHaveBeenCalled();
  });

  it('never fabricates team membership when official results are already published',async()=>{
    tx.registration.findUnique.mockResolvedValue({
      ...registration,
      stage:{...registration.stage,resultsPublishedAt:new Date()},
      teamAffiliationCapturedAt:null,
    });
    await service.create({registrationId:registration.id,status:'PASSED'},actor);
    expect(tx.teamMembership.findUnique).not.toHaveBeenCalled();
    expect(tx.registration.updateMany).not.toHaveBeenCalled();
  });

  it('does not attribute pending or archived team members to an event',async()=>{
    tx.teamMembership.findUnique.mockResolvedValue({
      status:'PENDING',team:{id:'team-pending',name:'Pending team',isActive:true},
    });
    await service.create({registrationId:registration.id,status:'PASSED'},actor);
    expect(tx.registration.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data:expect.objectContaining({teamIdAtInspection:null,teamNameAtInspection:null}),
    }));
  });

  it('does not attribute a team for FAILED or unchanged historical PASSED inspections',async()=>{
    await service.create({registrationId:registration.id,status:'FAILED',notes:'Не закреплён аккумулятор'},actor);
    await service.update('inspection-1',{status:'PASSED'},actor);
    expect(tx.teamMembership.findUnique).not.toHaveBeenCalled();
    expect(tx.registration.updateMany).not.toHaveBeenCalled();
  });

  it('captures team at the FIRST transition from FAILED to PASSED',async()=>{
    prisma.inspection.findUnique.mockResolvedValue({
      ...existing,status:'FAILED',
      registration:{...existing.registration,id:registration.id,stageId:registration.stageId,participantId:registration.participantId},
    });
    await service.update('inspection-1',{status:'PASSED'},actor);
    expect(tx.registration.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data:expect.objectContaining({teamAffiliationCapturedAt:expect.any(Date)}),
    }));
  });

  it('blocks a failed vehicle inspection when this registration or one of its classes already has a result', async () => {
    tx.registration.findUnique.mockResolvedValue({ ...registration, results: [{ id: 'result-1' }], classes: [] });
    await expect(service.create(
      { registrationId: 'registration-1', status: 'FAILED', notes: 'Проблема с электрикой' },
      actor,
    )).rejects.toBeInstanceOf(ConflictException);
    expect(tx.inspection.create).not.toHaveBeenCalled();
  });

  it('rejects a second inspection for the same registration', async () => {
    tx.registration.findUnique.mockResolvedValue({ ...registration, inspection: existing });
    await expect(service.create(
      { registrationId: 'registration-1', status: 'PASSED' },
      actor,
    )).rejects.toBeInstanceOf(ConflictException);
  });

  it('allows a judge to edit their own inspection and records before/after state', async () => {
    await service.update('inspection-1', { status: 'FAILED', notes: 'Проверить электропроводку' }, actor);
    expect(tx.inspection.update).toHaveBeenCalled();
    expect(tx.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        action: 'VEHICLE_INSPECTION_UPDATED',
        metadata: expect.objectContaining({
          before: expect.objectContaining({ status: 'PASSED' }),
          after: expect.objectContaining({ status: 'FAILED' }),
        }),
      }),
    }));
  });

  it('does not allow a judge to edit another judge’s inspection', async () => {
    prisma.inspection.findUnique.mockResolvedValue({ ...existing, createdByUserId: 'judge-2' });
    await expect(service.update('inspection-1', { status: 'PASSED' }, actor))
      .rejects.toBeInstanceOf(ForbiddenException);
  });

  it('allows an admin to edit another judge’s inspection', async () => {
    prisma.inspection.findUnique.mockResolvedValue({ ...existing, createdByUserId: 'judge-2' });
    await service.update('inspection-1', { status: 'PASSED' }, { ...actor, userId: 'admin-1', role: 'ADMIN' });
    expect(tx.inspection.update).toHaveBeenCalled();
  });

  it('performs deletion after the route permission guard authorizes it', async () => {
    await service.remove('inspection-1', actor);
    expect(tx.inspection.delete).toHaveBeenCalledWith({ where: { id: 'inspection-1',AND:[{registration:regScope}] } });
    expect(tx.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: 'VEHICLE_INSPECTION_DELETED' }),
    }));
  });

  it.each(['update', 'remove'] as const)('blocks vehicle inspection %s if a result was committed after the initial read', async (action) => {
    tx.inspection.findUnique = jest.fn().mockResolvedValue({
      ...existing, registration: { ...existing.registration, results: [{ id: 'new-result' }] },
    });
    const pending = action === 'update'
      ? service.update('inspection-1', { status: 'FAILED', notes: 'Проблема с электрикой' }, actor)
      : service.remove('inspection-1', actor);
    await expect(pending).rejects.toBeInstanceOf(ConflictException);
    expect(tx.inspection.update).not.toHaveBeenCalled();
    expect(tx.inspection.delete).not.toHaveBeenCalled();
  });

  it.each(['update', 'remove'] as const)('blocks legacy inspection %s if a result was committed after the initial read', async (action) => {
    prisma.inspection.findUnique.mockResolvedValue(null);
    tx.participantStageInspection.findUnique.mockResolvedValue({
      ...existing, registrations: [{ stageId:'stage-1',participantId:'participant-1',results: [{ id: 'new-result' }], classes: [] }],
    });
    const pending = action === 'update'
      ? service.update('inspection-1', { status: 'FAILED', notes: 'Проблема с электрикой' }, actor)
      : service.remove('inspection-1', actor);
    await expect(pending).rejects.toBeInstanceOf(ConflictException);
    expect(tx.participantStageInspection.update).not.toHaveBeenCalled();
    expect(tx.participantStageInspection.delete).not.toHaveBeenCalled();
  });

  it('returns not found for a missing inspection', async () => {
    prisma.inspection.findUnique.mockResolvedValue(null);
    prisma.participantStageInspection.findUnique.mockResolvedValue(null);
    await expect(service.update('missing', { status: 'PASSED' }, actor))
      .rejects.toBeInstanceOf(NotFoundException);
  });
  it('requires a comment for a failed BassRace class inspection', async () => {
    await expect(service.createClassInspection(
      { registrationClassId: 'registration-class-1', status: 'FAILED' },
      actor,
    )).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('creates and audits an independent inspection for a BassRace class and participant number', async () => {
    const registrationClass = {
      id: 'registration-class-1',
      inspection: null,
      class: { id: 'class-bass', name: '159.9', direction: { name: 'BassRace' } },
      results: [],
      registrationId: 'registration-1',numberId:'number-1',number:{id:'number-1',...numberOwner},
      registration: { id: 'registration-1', stageId: 'stage-1', status: 'ACTIVE', stage: { isDeleted: false, status: 'PUBLISHED' } },
    };
    const classInspection = { id: 'class-inspection-new', registrationClassId: 'registration-class-1', status: 'PASSED', notes: null, createdByUserId: actor.userId, checkedByUserId: actor.userId, registrationClass };
    tx.registrationClass = { findUnique: jest.fn().mockResolvedValue(registrationClass) };
    prisma.registrationClass = { findUnique: jest.fn().mockResolvedValue(registrationClass) };
    tx.registrationClassInspection = {
      create: jest.fn().mockImplementation(async ({ data }) => ({ ...classInspection, ...data })),
      update: jest.fn().mockImplementation(async ({ data }) => ({ ...classInspection, ...data })),
      delete: jest.fn().mockResolvedValue(classInspection),
    };
    prisma.registrationClassInspection = { findUnique: jest.fn().mockResolvedValue(classInspection) };

    const result = await service.createClassInspection(
      { registrationClassId: 'registration-class-1', status: 'PASSED' },
      actor,
    );
    expect(result.registrationClassId).toBe('registration-class-1');
    expect(tx.registrationClassInspection.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ registrationClassId: 'registration-class-1', status: 'PASSED', checkedByUserId: actor.userId }),
    }));
    expect(tx.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: 'BASSRACE_CLASS_INSPECTION_CREATED', entityId: 'class-inspection-new' }),
    }));
  });


  describe('BassRace class inspection and concurrent result commits', () => {
    const identity = { id:'registration-class-1', registrationId: 'registration-1', numberId:'number-1',number:{id:'number-1',...numberOwner},registration: { id:'registration-1',stageId: 'stage-1' } };
    const current = {
      id: 'class-inspection', registrationClassId: 'registration-class-1',
      status: 'PASSED', notes: null, createdByUserId: actor.userId, checkedByUserId: actor.userId,
      registrationClass: { ...identity, results: [{ id: 'committed-result' }] },
    };
    beforeEach(() => {
      prisma.registrationClassInspection = { findUnique: jest.fn().mockResolvedValue({
        ...current, registrationClass: { ...identity, results: [] },
      }) };
      tx.registrationClassInspection = {
        findUnique: jest.fn().mockResolvedValue(current),
        update: jest.fn().mockResolvedValue(current),
        delete: jest.fn().mockResolvedValue(current),
      };
      prisma.registrationClass = { findUnique: jest.fn().mockResolvedValue(identity) };
      tx.registrationClass = { findUnique: jest.fn().mockResolvedValue({
        ...identity, inspection: null, class: { name: '159.9', direction: { name: 'BassRace' } },
        registration: { ...identity.registration, id: 'registration-1', status: 'ACTIVE', stage: { isDeleted: false, status: 'PUBLISHED' } },
        results: [{ id: 'committed-result' }],
      }) };
    });

    it.each(['update', 'remove', 'create'])('rejects %s after the result was committed', async (action) => {
      const locks: string[] = [];
      tx.$executeRaw.mockImplementation(async (_sql: unknown, key: string) => { locks.push(key); });
      const admin = { ...actor, role: 'ADMIN' as const };
      const operation = action === 'update'
        ? service.updateClassInspection(current.id, { status: 'FAILED', notes: 'Ошибка' }, actor)
        : action === 'remove'
          ? service.removeClassInspection(current.id, admin)
          : service.createClassInspection({ registrationClassId: current.registrationClassId, status: 'FAILED', notes: 'Ошибка' }, actor);
      await expect(operation).rejects.toBeInstanceOf(ConflictException);
      expect(locks.filter(key=>key!==undefined).slice(0,3)).toEqual(['bassrace-import:stage-1','stage-1','registration-1']);
      expect(tx.registrationClassInspection.update).not.toHaveBeenCalled();
      expect(tx.registrationClassInspection.delete).not.toHaveBeenCalled();
      expect(tx.auditLog.create).not.toHaveBeenCalled();
    });

    it('rechecks editor ownership using the transactional inspection rather than preliminary read', async () => {
      tx.registrationClassInspection.findUnique.mockResolvedValue({
        ...current, createdByUserId: 'different-judge', checkedByUserId: 'different-judge',
        registrationClass: { ...identity, results: [] },
      });
      await expect(service.updateClassInspection(current.id, { status: 'PASSED' }, actor))
        .rejects.toBeInstanceOf(ForbiddenException);
      expect(tx.registrationClassInspection.update).not.toHaveBeenCalled();
    });
  });


  it('blocks class edits on a fee-backed registration before any class writes (readiness independent)',async()=>{
    tx.registration={findUnique:jest.fn().mockResolvedValue({...registration,status:'ACTIVE',stage:{isDeleted:false,status:'PUBLISHED'},entryFeeParticipationCycles:[{id:'fee-cycle'}]})};
    tx.registrationClass={create:jest.fn(),deleteMany:jest.fn()};
    await expect(service.updateRegistrationClasses('registration-1',['class-new'],actor)).rejects.toMatchObject({response:{code:'FEE_CLASS_EDIT_UNAVAILABLE'}});
    expect(tx.registrationClass.create).not.toHaveBeenCalled();expect(tx.registrationClass.deleteMany).not.toHaveBeenCalled();
  });

  it('re-reads after mutex wait and rejects a registration repriced while waiting',async()=>{
    const old=process.env.USD_ENTRY_FEES_ENABLED;
    process.env.USD_ENTRY_FEES_ENABLED='1';
    try{
      tx.registration.findUnique.mockResolvedValueOnce({...registration,entryFeeParticipationCycles:[]}).mockResolvedValueOnce({...registration,entryFeeParticipationCycles:[{id:'new-cycle'}]});
      tx.registrationClass={create:jest.fn(),deleteMany:jest.fn()};
      await expect(service.updateRegistrationClasses('registration-1',['class-new'],actor)).rejects.toMatchObject({response:{code:'FEE_CLASS_EDIT_UNAVAILABLE'}});
      expect(tx.$executeRaw).toHaveBeenCalledTimes(4);
      expect(String(tx.$executeRaw.mock.calls[0][0])).toContain('usd-entry-fee-identity-v1');
      expect(tx.registration.findUnique).toHaveBeenCalledTimes(2);
      expect(tx.registration.findUnique.mock.invocationCallOrder[1]).toBeGreaterThan(tx.$executeRaw.mock.invocationCallOrder[3]);
      expect(tx.registrationClass.create).not.toHaveBeenCalled();
    }finally{if(old===undefined)delete process.env.USD_ENTRY_FEES_ENABLED;else process.env.USD_ENTRY_FEES_ENABLED=old}
  });
  it('does not create new assessment after completion of a priced stage',async()=>{
    const old=process.env.USD_ENTRY_FEES_ENABLED;
    process.env.USD_ENTRY_FEES_ENABLED='1';
    try{
      tx.registration.findUnique.mockResolvedValue({...registration,stage:{isDeleted:false,status:'COMPLETED'},entryFeeParticipationCycles:[{id:'fee-cycle'}]});
      tx.$queryRaw=jest.fn().mockResolvedValueOnce([{id:'stage-1',seasonId:'season',seasonStatus:'ACTIVE',seriesCode:'RU',hostCountryCode:'RU'}]).mockResolvedValueOnce([{blocked:false}]).mockResolvedValueOnce([{code:'RU',currencyCode:'RUB',currencyExponent:2,isEnabled:true}]).mockResolvedValueOnce([{id:registration.id}]);
      tx.registrationClass={create:jest.fn(),deleteMany:jest.fn()};
      await expect(service.updateRegistrationClasses(registration.id,['class-new'],actor)).rejects.toMatchObject({response:{code:'FEE_STAGE_CLOSED'}});
      expect(tx.registrationClass.create).not.toHaveBeenCalled();
      expect(tx.registrationClass.deleteMany).not.toHaveBeenCalled();
    }finally{if(old===undefined)delete process.env.USD_ENTRY_FEES_ENABLED;else process.env.USD_ENTRY_FEES_ENABLED=old}
  });
  it.each(['DRAFT','ARCHIVED'])('blocks priced edits for a %s season even if the stage is published',async (seasonStatus)=>{
    const old=process.env.USD_ENTRY_FEES_ENABLED;
    process.env.USD_ENTRY_FEES_ENABLED='1';
    try{
      tx.registration.findUnique.mockResolvedValue({...registration,entryFeeParticipationCycles:[{id:'fee-cycle'}]});
      tx.$queryRaw=jest.fn().mockResolvedValueOnce([{id:'stage-1',seasonId:'season',seasonStatus,seriesCode:'RU',hostCountryCode:'RU'}]).mockResolvedValueOnce([{blocked:false}]).mockResolvedValueOnce([{code:'RU',currencyCode:'RUB',currencyExponent:2,isEnabled:true}]).mockResolvedValueOnce([{id:registration.id}]);
      tx.registrationClass={create:jest.fn(),deleteMany:jest.fn()};
      tx.entryFeeAssessment={create:jest.fn()};
      await expect(service.updateRegistrationClasses(registration.id,['class-new'],actor)).rejects.toMatchObject({response:{code:'FEE_STAGE_CLOSED'}});
      expect(tx.registrationClass.create).not.toHaveBeenCalled();
      expect(tx.registrationClass.deleteMany).not.toHaveBeenCalled();
      expect(tx.entryFeeAssessment.create).not.toHaveBeenCalled();
    }finally{if(old===undefined)delete process.env.USD_ENTRY_FEES_ENABLED;else process.env.USD_ENTRY_FEES_ENABLED=old}
  });
  it.each([['class-new','400','0'],['class-old','300','100']])('prices a frozen class assessment with exact cash credit: %s',async (target,total,credit)=>{
    const old=process.env.USD_ENTRY_FEES_ENABLED;
    process.env.USD_ENTRY_FEES_ENABLED='1';
    try{
      const noChange=target==='class-old';
      const policy={id:'p1',revision:1,countryCode:'RU',currencyCode:'RUB',currencyExponent:2,enabled:true,baseMinor:300n,additionalClassMinor:100n};
      const currentQuote=quoteEntryFee({stageId:'stage-1',seasonId:'season',carId:'car-1',seriesCode:'RU',hostCountryCode:'RU',currency:{code:'RUB',exponent:2},classIds:['class-old'],eligibleClasses:[{stageId:'stage-1',classId:'class-old',isEligible:true}],countryPolicy:{kind:'COUNTRY',id:'p1',revision:1,countryCode:'RU',enabled:true,currency:{code:'RUB',exponent:2},baseMinor:300,additionalClassMinor:100}});
      const number={...numberOwner,id:'number-1',number:1,isPrimary:true};
      const cls=(id:string,directionId:string)=>({id,name:id,directionId,direction:{name:directionId}});
      tx.registration.findUnique.mockResolvedValue({...registration,numbers:[number],entryFeeParticipationCycles:[{id:'c'}],classes:[{id:'rc1',registrationId:'registration-1',classId:'class-old',numberId:'number-1',number,class:cls('class-old','SPL'),results:[]}]});
      tx.$queryRaw=jest.fn().mockResolvedValueOnce([{id:'stage-1',seasonId:'season',seasonStatus:'ACTIVE',seriesCode:'RU',hostCountryCode:'RU'}]).mockResolvedValueOnce([{blocked:false}]).mockResolvedValueOnce([{code:'RU',currencyCode:'RUB',currencyExponent:2,isEnabled:true}]).mockResolvedValueOnce([{id:registration.id}]).mockResolvedValueOnce([{role:'ADMIN',isActive:true,emailVerifiedAt:new Date(),sportAuthorityMode:'LEGACY_RU'}]).mockResolvedValueOnce([{cycleId:'c'}]);
      tx.stageClass={findMany:jest.fn().mockResolvedValue([{classId:'class-old',class:cls('class-old','SPL')},...(!noChange?[{classId:'class-new',class:cls('class-new','BFSPL')}]:[])])};
      tx.registrationClass={create:jest.fn(),deleteMany:jest.fn()};
      tx.entryFeeAssessment={create:jest.fn()};tx.entryFeeCycleState={update:jest.fn()};
      tx.entryFeeParticipationCycle={findUnique:jest.fn().mockResolvedValue({id:'c',registrationId:registration.id,stageId:registration.stageId,carId:registration.carId,cycleNumber:1,seasonId:'season',seriesCode:'RU',countryCode:'RU',currencyCode:'RUB',currencyExponent:2,policySource:'COUNTRY',countryPolicy:policy,stagePolicy:null,state:{status:'ACTIVE',currentRevision:1,currentAssessmentId:'a1',currentAssessment:{id:'a1',cycleId:'c',revision:1,quoteDigest:currentQuote.digest,totalMinor:300n,baseMinor:300n,additionalClassMinor:100n,classIds:['class-old']}},assessments:[{receipts:[{kind:'COLLECTION',amountMinor:400n}]}]})};
      const res=await service.updateRegistrationClasses(registration.id,noChange?['class-old']:['class-new','class-old'],{userId:'admin',role:'ADMIN'});
      expect(res.entryFee).toMatchObject({assessedMinor:total,collectedMinor:'400',dueMinor:'0',creditMinor:credit,revision:noChange?1:2});
      expect(tx.entryFeeAssessment.create).toHaveBeenCalledTimes(noChange?0:1);
      expect(tx.entryFeeCycleState.update).toHaveBeenCalledTimes(noChange?0:1);
      if(!noChange)expect(tx.entryFeeAssessment.create).toHaveBeenCalledWith({data:expect.objectContaining({cycleId:'c',revision:2,source:'CLASS_CHANGE',baseMinor:300n,additionalClassMinor:100n,totalMinor:400n})});
    }finally{if(old===undefined)delete process.env.USD_ENTRY_FEES_ENABLED;else process.env.USD_ENTRY_FEES_ENABLED=old}
  });
  it('allows correcting classes after a passed inspection and audits the change', async () => {
    const registrationRow: any = {
      ...registration,
      stage: { isDeleted: false, status: 'PUBLISHED' },
      numbers: [{...numberOwner, id: 'number-1', number: 1, isPrimary: true }],
      inspection: { status: 'PASSED' },
      classes: [{
        id: 'registration-class-old',
        registrationId: 'registration-1',
        classId: 'class-old',
        numberId: 'number-1',
        number: {...numberOwner, id: 'number-1', number: 1 },
        class: { id: 'class-old', name: 'Old class', directionId: 'direction-1', direction: { name: 'SPL' } },
        results: [],
        inspection: null,
      }],
    };
    tx.registration = { findUnique: jest.fn().mockResolvedValue(registrationRow) };
    tx.stageClass = { findMany: jest.fn().mockResolvedValue([{
      classId: 'class-new',
      class: { id: 'class-new', name: 'New class', directionId: 'direction-1', direction: { name: 'SPL' } },
    }]) };
    tx.registrationClass = {
      create: jest.fn().mockResolvedValue({ id: 'registration-class-new' }),
      deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
    };

    const result = await service.updateRegistrationClasses('registration-1', ['class-new'], actor);

    expect(tx.registrationClass.create).toHaveBeenCalledWith({
      data: { registrationId: 'registration-1', classId: 'class-new', numberId: 'number-1' },
    });
    expect(tx.registrationClass.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ['registration-class-old'] },AND:[clsScope] } });
    expect(tx.registrationNumber.deleteMany).toHaveBeenCalledWith({
      where: { registrationId: 'registration-1', stageId:'stage-1',registration:regScope,stage:stageScope,isPrimary: false, classes: { none: {} } },
    });
    expect(tx.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: 'REGISTRATION_CLASSES_CHANGED', entityId: 'registration-1' }),
    }));
    expect(result.success).toBe(true);
    expect(result.added).toEqual(['New class']);
    expect(result.removed).toEqual(['Old class']);
  });

  it('reuses a previously reserved BassRace number when adding another BassRace class', async () => {
    const numberRows = [
      {...numberOwner, id: 'number-2', number: 2, isPrimary: true },
      {...numberOwner, id: 'number-3', number: 3, isPrimary: false },
      {...numberOwner, id: 'number-4', number: 4, isPrimary: false },
      {...numberOwner, id: 'number-6', number: 6, isPrimary: false },
    ];
    const currentBassRace = {
      id: 'registration-class-bass-129',
      registrationId: 'registration-1',
      classId: 'class-bass-129',
      numberId: 'number-2',
      number: numberRows[0],
      class: { id: 'class-bass-129', name: 'BassRace 129.9', directionId: 'direction-bass', direction: { name: 'BassRace' } },
      results: [],
      inspection: null,
    };
    const registrationRow: any = {
      ...registration,
      stage: { isDeleted: false, status: 'PUBLISHED' },
      numbers: numberRows,
      inspection: { status: 'PASSED' },
      classes: [currentBassRace],
    };
    tx.registration = { findUnique: jest.fn().mockResolvedValue(registrationRow) };
    tx.stageClass = { findMany: jest.fn().mockResolvedValue([
      { classId: 'class-bass-129', class: currentBassRace.class },
      { classId: 'class-bass-139', class: { id: 'class-bass-139', name: 'BassRace 139.9', directionId: 'direction-bass', direction: { name: 'BassRace' } } },
    ]) };
    tx.registrationClass = {
      create: jest.fn().mockResolvedValue({ id: 'registration-class-bass-139' }),
      deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
    };

    await service.updateRegistrationClasses('registration-1', ['class-bass-129', 'class-bass-139'], actor);

    expect(tx.registrationClass.create).toHaveBeenCalledWith({
      data: { registrationId: 'registration-1', classId: 'class-bass-139', numberId: 'number-3' },
    });
    expect(tx.registrationNumber?.create).not.toHaveBeenCalled();
  });

  it('keeps five ordinary classes on the primary sticker and assigns two extra BassRace numbers after class editing',async()=>{
    const primary={...numberOwner,id:'primary-2',number:2,isPrimary:true};
    const secondary=[{...numberOwner,id:'other-3',number:3,isPrimary:false},{...numberOwner,id:'other-4',number:4,isPrimary:false}];
    const ordinary=(i:number)=>({
      id:'registration-class-r'+i,registrationId:'registration-1',classId:'r'+i,numberId:primary.id,number:primary,
      class:{id:'r'+i,name:'SPL '+i,directionId:'direction-'+i,direction:{name:'Direction '+i}},
      results:[],inspection:null,
    });
    const bass=(i:number)=>({
      id:'registration-class-b'+i,registrationId:'registration-1',classId:'b'+i,numberId:primary.id,number:primary,
      class:{id:'b'+i,name:'BassRace '+i,directionId:'direction-bass',direction:{name:'BassRace'}},
      results:[],inspection:null,
    });
    tx.registration={findUnique:jest.fn().mockResolvedValue({
      ...registration,stage:{isDeleted:false,status:'PUBLISHED'},numbers:[primary,...secondary],
      classes:[...Array.from({length:4},(_,i)=>ordinary(i)),bass(0)],
    })};
    tx.stageClass={findMany:jest.fn().mockResolvedValue([
      ...Array.from({length:5},(_,i)=>({classId:'r'+i,class:ordinary(i).class})),
      ...Array.from({length:2},(_,i)=>({classId:'b'+i,class:bass(i).class})),
    ])};
    tx.registrationClass={
      create:jest.fn().mockResolvedValue({id:'added'}),
      update:jest.fn().mockResolvedValue({id:'moved'}),
      deleteMany:jest.fn().mockResolvedValue({count:0}),
    };
    await service.updateRegistrationClasses('registration-1',
      ['r0','r1','r2','r3','r4','b0','b1'],actor);
    expect(tx.registrationClass.create).toHaveBeenCalledWith({data:{
      registrationId:'registration-1',classId:'r4',numberId:'primary-2',
    }});
    expect(tx.registrationClass.update).toHaveBeenCalledWith({where:{
      id:'registration-class-b0',AND:[clsScope],
    },data:{numberId:'other-3'}});
    expect(tx.registrationClass.create).toHaveBeenCalledWith({data:{
      registrationId:'registration-1',classId:'b1',numberId:'other-4',
    }});
    expect(tx.registrationNumber.create).not.toHaveBeenCalled();
  });

  it('refuses silent renumbering of a judged BassRace class when the primary sticker fills',async()=>{
    const primary={...numberOwner,id:'primary',number:1,isPrimary:true};
    const rows=Array.from({length:4},(_,i)=>({
      id:'regular-'+i,registrationId:'registration-1',classId:'r'+i,numberId:'primary',number:primary,
      class:{name:'Direction '+i,directionId:'direction-'+i,direction:{name:'Direction '+i}},
      results:[],inspection:null,
    }));
    const bass={id:'bass-old',registrationId:'registration-1',classId:'b0',numberId:'primary',number:primary,
      class:{name:'BassRace 129.9',directionId:'bass',direction:{name:'BassRace'}},
      results:[{id:'official-result'}],inspection:null};
    tx.registration={findUnique:jest.fn().mockResolvedValue({
      ...registration,stage:{isDeleted:false,status:'PUBLISHED'},
      numbers:[primary,{...numberOwner,id:'extra',number:2,isPrimary:false}],classes:[...rows,bass],
    })};
    tx.stageClass={findMany:jest.fn().mockResolvedValue([
      ...rows.map(row=>({classId:row.classId,class:row.class})),
      {classId:'r4',class:{name:'Direction 4',directionId:'direction-4',direction:{name:'Direction 4'}}},
      {classId:'b0',class:bass.class},
    ])};
    tx.registrationClass={create:jest.fn(),update:jest.fn(),deleteMany:jest.fn()};
    await expect(service.updateRegistrationClasses('registration-1',
      ['r0','r1','r2','r3','r4','b0'],actor))
      .rejects.toThrow('записанным результатом');
    expect(tx.registrationClass.deleteMany).not.toHaveBeenCalled();
  });

  it('blocks removing a class that already has a result', async () => {
    tx.registration = { findUnique: jest.fn().mockResolvedValue({
      ...registration,
      stage: { isDeleted: false, status: 'PUBLISHED' },
      numbers: [{...numberOwner, id: 'number-1', number: 1, isPrimary: true }],
      classes: [{
        id: 'registration-class-old',registrationId:'registration-1',numberId:'number-1',
        classId: 'class-old',
        class: { id: 'class-old', name: 'Old class', directionId: 'direction-1', direction: { name: 'SPL' } },
        number: {...numberOwner, id: 'number-1', number: 1 },
        results: [{ id: 'result-1' }],
        inspection: null,
      }],
    }) };
    tx.stageClass = { findMany: jest.fn().mockResolvedValue([]) };
    tx.registrationClass = { deleteMany: jest.fn() };

    await expect(service.updateRegistrationClasses('registration-1', ['class-new'], actor))
      .rejects.toBeInstanceOf(ConflictException);
    expect(tx.registrationClass.deleteMany).not.toHaveBeenCalled();
  });

  describe('offline inspection replay', () => {
    const operationId = '56775125-66cf-4aac-9a9a-a5922c9ce660';
    const draft = {
      operationId, stageId:'stage-1', registrationId:'registration-1',
      actorId:'judge-1', createdAt:new Date().toISOString(),
      baseInspectionId:null, status:'FAILED' as const, notes:'Незакреплённый аккумулятор',
    };

    it('imports a fresh offline decision once and writes its durable receipt', async () => {
      const result=await service.syncOfflineInspection(draft,actor);
      expect(result).toMatchObject({
        success:true, operationId, inspectionId:'inspection-new', repeated:false,
      });
      expect(tx.$executeRaw.mock.calls.filter((call:any[])=>call[1]!==undefined).slice(0,4).map((call:any[])=>call[1])).toEqual([operationId,'bassrace-import:stage-1','stage-1',registration.id]);
      expect(tx.inspection.create).toHaveBeenCalledTimes(1);
      expect(tx.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({
          action:'OFFLINE_INSPECTION_SYNCED',entity:'OfflineInspectionOperation',
          entityId:operationId,userId:actor.userId,
        }),
      }));
    });

    it('returns the same receipt after a lost response without creating another inspection', async () => {
      const created=await service.syncOfflineInspection(draft,actor);
      const receipt=(tx.auditLog.create as jest.Mock).mock.calls
        .map(([arg]:any[])=>arg?.data).find((item:any)=>item?.action==='OFFLINE_INSPECTION_SYNCED');
      tx.auditLog.findFirst.mockResolvedValue({
        userId:actor.userId,metadata:receipt.metadata,
      });
      const retried=await service.syncOfflineInspection(draft,actor);
      expect(retried).toMatchObject({
        repeated:true,operationId,inspectionId:created.inspectionId,
      });
      expect(tx.inspection.create).toHaveBeenCalledTimes(1);
    });

    it('rejects a tampered replay, a different judge, and a failed inspection without notes', async () => {
      const created=await service.syncOfflineInspection(draft,actor);
      const receipt=(tx.auditLog.create as jest.Mock).mock.calls
        .map(([arg]:any[])=>arg?.data).find((item:any)=>item?.action==='OFFLINE_INSPECTION_SYNCED');
      tx.auditLog.findFirst.mockResolvedValue({userId:actor.userId,metadata:receipt.metadata});
      await expect(service.syncOfflineInspection({...draft,notes:'Совсем другая причина'},actor))
        .rejects.toBeInstanceOf(ConflictException);
      await expect(service.syncOfflineInspection({...draft,actorId:'another-judge'},actor))
        .rejects.toBeInstanceOf(ForbiddenException);
      await expect(service.syncOfflineInspection({...draft,notes:' '},actor))
        .rejects.toBeInstanceOf(BadRequestException);
      expect(created.inspectionId).toBe('inspection-new');
      expect(tx.inspection.create).toHaveBeenCalledTimes(1);
    });

    it('refuses conflicting central data and keeps the original inspection unchanged', async () => {
      tx.registration.findUnique.mockResolvedValue({...registration,inspection:{id:'already-synced'}});
      await expect(service.syncOfflineInspection(draft,actor))
        .rejects.toBeInstanceOf(ConflictException);
      expect(tx.inspection.create).not.toHaveBeenCalled();
      tx.registration.findUnique.mockResolvedValue({...registration,stageId:'another-stage'});
      await expect(service.syncOfflineInspection(draft,actor))
        .rejects.toBeInstanceOf(ConflictException);
      tx.registration.findUnique.mockResolvedValue({...registration,stage:{...registration.stage,resultsPublishedAt:new Date()}});
      await expect(service.syncOfflineInspection(draft,actor))
        .rejects.toBeInstanceOf(ConflictException);
      expect(tx.auditLog.create).not.toHaveBeenCalled();
    });

    it('refuses expired operations and unexpected baseline inspection IDs', async () => {
      await expect(service.syncOfflineInspection({...draft,createdAt:'2020-01-01T00:00:00Z'},actor))
        .rejects.toBeInstanceOf(ConflictException);
      await expect(service.syncOfflineInspection({...draft,baseInspectionId:'inspection-old'},actor))
        .rejects.toBeInstanceOf(ConflictException);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });
  });

});
