import { jest } from '@jest/globals';
import { BassRaceTextImportService } from './bassrace-text-import.service';

describe('BassRace ADMIN paste import', () => {
  const source = 'BassRace\n120.0 To 129.9\n1 129,90 055 Kostrykov Alexandr\n5 129,93 050 Haritonov Danil';
  const stage = { id: 'stage-1', seasonId: 'season-1', status: 'COMPLETED', isDeleted: false };
  const sticker = (registrationId:string, number:number, stageId=stage.id) => ({id:'number-'+number,registrationId,stageId,number});
  const rows:any[] = [
    { id: 'reg-1', stageId:stage.id, participantId: 'person-1', participant: { firstName: 'Alexandr', lastName: 'Kostrykov', middleName: null },
      stageInspection: { status: 'PASSED' }, inspection: null,
      classes: [{ id: 'class-reg-1', registrationId:'reg-1', classId: 'bass-129', numberId:'number-55', number: sticker('reg-1',55), inspection: { status: 'PASSED' }, results: [] }] },
    { id: 'reg-2', stageId:stage.id, participantId: 'person-2', participant: { firstName: 'Danil', lastName: 'Haritonov', middleName: null },
      stageInspection: { status: 'PASSED' }, inspection: null,
      classes: [{ id: 'class-reg-2', registrationId:'reg-2', classId: 'bass-129', numberId:'number-50', number: sticker('reg-2',50), inspection: { status: 'PASSED' }, results: [] }] },
  ];
  const admin: any = { user: { role: 'ADMIN', sub: 'admin-1' }, ip: '127.0.0.1' };
  const originalEnv={mode:process.env.USD_VENUE_LAN_MODE,stage:process.env.VENUE_STAGE_ID};
  afterEach(()=>{if(originalEnv.mode===undefined)delete process.env.USD_VENUE_LAN_MODE;else process.env.USD_VENUE_LAN_MODE=originalEnv.mode;if(originalEnv.stage===undefined)delete process.env.VENUE_STAGE_ID;else process.env.VENUE_STAGE_ID=originalEnv.stage;});
  let db: any;
  let service: BassRaceTextImportService;

  beforeEach(() => {
    delete process.env.USD_VENUE_LAN_MODE;delete process.env.VENUE_STAGE_ID;
    db = {
      stage: { findUnique: jest.fn(async () => ({ ...stage })) },
      stageClass: { findMany: jest.fn(async () => [
        { classId: 'bass-129', isActive: true, class: { id: 'bass-129', name: 'BassRace 129.9', code: 'BASSRACE_129', direction: { name: 'BassRace' } } },
      ]) },
      registration: { findMany: jest.fn(async () => structuredClone(rows)) },
      disqualification: { findMany: jest.fn(async () => []) },
      result: { create: jest.fn(async ({ data }: any) => ({ id: 'result-' + data.registrationClassId })) },
      entryFeeParticipationCycle:{findFirst:jest.fn(async()=>null)},
      auditLog: { create: jest.fn(async () => ({ id: 'audit-1' })) },
      $executeRaw: jest.fn(async () => undefined),
      $queryRaw: jest.fn(async (sql:any,id:string) => {
        if(String(sql).includes('FROM "Result"')){
          const registrations=await db.registration.findMany();
          return registrations.flatMap((reg:any)=>reg.classes).find((cls:any)=>cls.id===id)?.results??[];
        }
        return [{id}];
      }),
    };
    db.$transaction = jest.fn(async (callback: any) => callback(db));
    service = new BassRaceTextImportService(db);
  });

  it('previews by class sticker and preserves printed place when a lower place has higher dB', async () => {
    const preview = await service.preview(stage.id, source);
    expect(preview.canCommit).toBe(true);
    expect(preview.readyCount).toBe(2);
    expect(preview.rows.map(row => ({ id: row.registrationClassId, place: row.place, value: row.value })))
      .toEqual([{ id: 'class-reg-1', place: 1, value: 129.9 }, { id: 'class-reg-2', place: 5, value: 129.93 }]);
    expect(db.result.create).not.toHaveBeenCalled();
  });

  it('accepts actual Cyrillic and code-only BassRace in generic direction without accepting similar non-BassRace labels',async()=>{
    const base={classId:'bass-129',isActive:true};
    for(const cls of [{id:'bass-129',name:'Басс-рейс 129.9',code:'LEGACY_129',direction:{name:'SPL'}},{id:'bass-129',name:'129.9',code:'IMPORTED_BASS_RACE_129',direction:{name:'SPL'}}]){
      db.stageClass.findMany.mockResolvedValue([{...base,class:cls},{classId:'regular',isActive:true,class:{id:'regular',name:'Bass Racer 129.9',code:'SPL_129',direction:{name:'SPL'}}}]);
      const preview=await service.preview(stage.id,source);expect(preview.canCommit).toBe(true);expect(preview.rows.map(r=>r.place)).toEqual([1,5]);
    }
    db.stageClass.findMany.mockResolvedValue([{...base,class:{id:'bass-129',name:'NotBassRace 129.9',code:'SPL_129',direction:{name:'SPL'}}}]);
    const denied=await service.preview(stage.id,source);expect(denied.canCommit).toBe(false);expect(denied.errors.join(' ')).toContain('отсутствует');
  });
  it('atomically writes official places and audit after explicit confirmed preview', async () => {
    const preview = await service.preview(stage.id, source);
    const result = await service.commit(stage.id, source, preview.previewHash, admin);
    expect(result).toMatchObject({ success: true, importedCount: 2, unchangedCount: 0 });
    const writes = db.result.create.mock.calls.map(([args]: any) => args.data);
    expect(writes.map((row: any) => ({ classId: row.registrationClassId, place: row.place, value: row.value })))
      .toEqual([{ classId: 'class-reg-1', place: 1, value: 129.9 }, { classId: 'class-reg-2', place: 5, value: 129.93 }]);
    expect(db.auditLog.create).toHaveBeenCalledTimes(1);
  });

  it('rejects a stale BassRace preview under held sorted registration locks before any result write',async()=>{
    const preview=await service.preview(stage.id,source);
    const freshRows=structuredClone(rows);freshRows[0].stageInspection={status:'FAILED'};
    const fresh={...db,registration:{...db.registration,findMany:jest.fn().mockResolvedValue(freshRows)}};
    db.$transaction.mockImplementation(async (run:any,options:any)=>run(options.isolationLevel==='ReadCommitted'?fresh:db));
    await expect(service.commit(stage.id,source,preview.previewHash,admin)).rejects.toMatchObject({status:409});
    expect(db.result.create).not.toHaveBeenCalled();expect(db.auditLog.create).not.toHaveBeenCalled();
    expect(db.$executeRaw.mock.calls.filter((call:any[])=>call[1]!==undefined).slice(0,2).map((call:any[])=>call[1])).toEqual(['bassrace-import:'+stage.id,stage.id]);
  });
  it('rejects a foreign sticker reassignment in fresh evidence after confirmation',async()=>{
    const preview=await service.preview(stage.id,source);
    const freshRows=structuredClone(rows);freshRows[0].classes[0].number.registrationId='reg-kz';
    const fresh={...db,registration:{...db.registration,findMany:jest.fn().mockResolvedValue(freshRows)}};
    db.$transaction.mockImplementation(async (run:any,options:any)=>run(options.isolationLevel==='ReadCommitted'?fresh:db));
    await expect(service.commit(stage.id,source,preview.previewHash,admin)).rejects.toMatchObject({status:409});
    expect(db.result.create).not.toHaveBeenCalled();expect(db.auditLog.create).not.toHaveBeenCalled();
    expect(db.$queryRaw.mock.calls.some((call:any[])=>call[1]==='class-reg-1')).toBe(true);
  });

  it('fails closed if the exact locked registration or class lineage is no longer available',async()=>{
    const preview=await service.preview(stage.id,source);
    db.$queryRaw.mockImplementation(async(_sql:any,id:string)=>id==='class-reg-1'?[]:[{id}]);
    await expect(service.commit(stage.id,source,preview.previewHash,admin)).rejects.toMatchObject({status:409});
    expect(db.result.create).not.toHaveBeenCalled();expect(db.auditLog.create).not.toHaveBeenCalled();
  });

  it('rejects concurrent direct result reparenting even for an already imported row',async()=>{
    const initial=structuredClone(rows);initial[0].classes[0].results=[{id:'old',registrationId:'reg-1',registrationClassId:'class-reg-1',place:1,value:129.9,isHistorical:false}];
    db.registration.findMany.mockResolvedValue(initial);
    const preview=await service.preview(stage.id,source);
    expect(preview.alreadyCount).toBe(1);
    db.$queryRaw.mockImplementation(async(sql:any,id:string)=>String(sql).includes('FROM "Result"')?(id==='class-reg-1'?[{...initial[0].classes[0].results[0],registrationId:'reg-kz'}]:[]):[{id}]);
    await expect(service.commit(stage.id,source,preview.previewHash,admin)).rejects.toMatchObject({status:409});
    expect(db.result.create).not.toHaveBeenCalled();expect(db.auditLog.create).not.toHaveBeenCalled();
  });

  it('retains exact results-only import on a fee-backed completed stage',async()=>{
    db.entryFeeParticipationCycle.findFirst.mockResolvedValue({id:'paid-cycle'});
    const preview=await service.preview(stage.id,source);
    await expect(service.commit(stage.id,source,preview.previewHash,admin)).resolves.toMatchObject({importedCount:2});
    expect(db.entryFeeParticipationCycle.findFirst).not.toHaveBeenCalled();
  });
  it('rejects changed text after preview and does not write', async () => {
    const preview = await service.preview(stage.id, source);
    await expect(service.commit(stage.id, source.replace('129,93', '129,92'), preview.previewHash, admin))
      .rejects.toThrow('Данные изменились');
    expect(db.result.create).not.toHaveBeenCalled();
  });

  it('blocks imports with unmatched stickers rather than creating fake entrants', async () => {
    db.registration.findMany.mockResolvedValue([structuredClone(rows[0])]);
    const preview = await service.preview(stage.id, source);
    expect(preview.canCommit).toBe(false);
    expect(preview.errors.join(' ')).toContain('Номер не найден');
    await expect(service.commit(stage.id, source, preview.previewHash, admin)).rejects.toThrow('ошибки');
    expect(db.result.create).not.toHaveBeenCalled();
  });

  it('blocks imports if another result has already been entered for that class and number', async () => {
    const withResult = structuredClone(rows);
    withResult[0].classes[0].results.push({ id: 'old', registrationId:'reg-1', registrationClassId:'class-reg-1', place: 2, value: 129.1, isHistorical: false } as never);
    db.registration.findMany.mockResolvedValue(withResult);
    const preview = await service.preview(stage.id, source);
    expect(preview.canCommit).toBe(false);
    expect(preview.rows[0].issue).toContain('уже существует');
  });

  it('reuses exact existing results without creating duplicates', async () => {
    const withResult = structuredClone(rows);
    withResult[0].classes[0].results.push({ id: 'old', registrationId:'reg-1', registrationClassId:'class-reg-1', place: 1, value: 129.9, isHistorical: false } as never);
    db.registration.findMany.mockResolvedValue(withResult);
    const preview = await service.preview(stage.id, source);
    expect(preview).toMatchObject({ readyCount: 1, alreadyCount: 1, canCommit: true });
    const result = await service.commit(stage.id, source, preview.previewHash, admin);
    expect(result).toMatchObject({ importedCount: 1, unchangedCount: 1 });
    expect(db.result.create).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['foreign sticker owner', { registrationId: 'reg-kz' }],
    ['wrong sticker stage', { stageId: 'stage-kz' }],
    ['wrong sticker relation', { id: 'foreign-number' }],
  ])('blocks split %s in preview and commit without any writes', async (_label, foreign) => {
    const split:any[] = structuredClone(rows);
    split[0].classes[0].numberId = 'number-55';
    split[0].classes[0].number = { id: 'number-55', registrationId: 'reg-1', stageId: stage.id, number: 55, ...foreign };
    db.registration.findMany.mockResolvedValue(split);
    const preview = await service.preview(stage.id, source);
    expect(preview.canCommit).toBe(false);
    expect(preview.rows[0].status).toBe('BLOCKED');
    await expect(service.commit(stage.id, source, preview.previewHash, admin)).rejects.toMatchObject({status:409});
    expect(db.result.create).not.toHaveBeenCalled();
    expect(db.auditLog.create).not.toHaveBeenCalled();
  });

  it('never classifies a foreign direct result as ALREADY_IMPORTED', async () => {
    const split:any[] = structuredClone(rows);
    split[0].classes[0].results = [{id:'foreign', registrationId:'reg-kz', registrationClassId:'class-reg-1', place:1, value:129.9, isHistorical:false}];
    db.registration.findMany.mockResolvedValue(split);
    const preview = await service.preview(stage.id, source);
    expect(preview.canCommit).toBe(false);
    expect(preview.rows[0].status).toBe('BLOCKED');
    await expect(service.commit(stage.id, source, preview.previewHash, admin)).rejects.toMatchObject({status:409});
    expect(db.result.create).not.toHaveBeenCalled();
    expect(db.auditLog.create).not.toHaveBeenCalled();
  });

  it('rejects import before stage completion', async () => {
    db.stage.findUnique.mockResolvedValue({ ...stage, status: 'PUBLISHED' });
    await expect(service.preview(stage.id, source)).rejects.toThrow('после завершения этапа');
  });

  describe('active LAN final protocol',()=>{
    const active='c510f672-79f7-44eb-8173-2a8ff94b1c0e';
    const season='c510f672-79f7-44eb-8173-2a8ff94b1c0f';
    const person='c510f672-79f7-44eb-8173-2a8ff94b1c10';
    beforeEach(()=>{
      process.env.USD_VENUE_LAN_MODE='true';process.env.VENUE_STAGE_ID=active;
      db.stage.findUnique.mockResolvedValue({...stage,id:active,seasonId:season,status:'PUBLISHED'});
      const reg=structuredClone(rows);reg[0].participantId=person;for(const r of reg){r.stageId=active;for(const cls of r.classes)cls.number.stageId=active;}db.registration.findMany.mockResolvedValue(reg);
      db.siteSettings={findUnique:jest.fn(async()=>({registration:{venueDisqualificationSnapshot:{stageId:active,generatedAt:new Date().toISOString(),records:[]}}}))};
    });
    it('imports only the pinned active stage with a valid signed ban snapshot and preserves printed places',async()=>{
      const preview=await service.preview(active,source);
      expect(preview.canCommit).toBe(true);
      await expect(service.commit(active,source,preview.previewHash,admin)).resolves.toMatchObject({importedCount:2});
      expect(db.disqualification.findMany).not.toHaveBeenCalled();
      expect(db.result.create.mock.calls.map(([x]:any)=>x.data.place)).toEqual([1,5]);
    });
    it('rejects archive/foreign stage even if it is completed',async()=>{
      db.stage.findUnique.mockResolvedValue({...stage,status:'COMPLETED'});
      await expect(service.preview(stage.id,source)).rejects.toThrow('активный этап');
      expect(db.result.create).not.toHaveBeenCalled();
    });
    it('fails closed without signed admission data and rechecks bans at commit',async()=>{
      const preview=await service.preview(active,source);
      db.siteSettings.findUnique.mockResolvedValue(null);
      await expect(service.commit(active,source,preview.previewHash,admin)).rejects.toThrow('Список дисквалификаций');
      db.siteSettings.findUnique.mockResolvedValue({registration:{venueDisqualificationSnapshot:{stageId:active,generatedAt:new Date().toISOString(),records:[{id:'c510f672-79f7-44eb-8173-2a8ff94b1c11',participantId:person,scope:'FORMAT',stageId:null,seasonId:null}]}}});
      const blocked=await service.preview(active,source);
      expect(blocked.canCommit).toBe(false);expect(blocked.rows[0].issue).toContain('дисквалифицирован');
      await expect(service.commit(active,source,preview.previewHash,admin)).rejects.toThrow('Данные изменились');
      expect(db.result.create).not.toHaveBeenCalled();
    });
  });
  it('forbids non-ADMIN commit', async () => {
    await expect(service.commit(stage.id, source, 'a'.repeat(64), {
      user: { role: 'PARTICIPANT', sub: 'judge' }, ip: '127.0.0.1',
    } as any)).rejects.toThrow('только ADMIN');
    expect(db.result.create).not.toHaveBeenCalled();
  });

  it('blocks disqualified and uninspected entries', async () => {
    db.disqualification.findMany.mockResolvedValue([{ participantId: 'person-1' }]);
    const preview = await service.preview(stage.id, source);
    expect(preview.rows[0].issue).toContain('дисквалифицирован');
    expect(preview.canCommit).toBe(false);
  });

  describe('official class from the final protocol', () => {
    const otherClass = { classId: 'bass-139', isActive: true, class: { id: 'bass-139', name: 'BassRace 139.9', code: 'BASSRACE_139', direction: { name: 'BassRace' } } };
    const originalClass = { classId: 'bass-129', isActive: true, class: { id: 'bass-129', name: 'BassRace 129.9', code: 'BASSRACE_129', direction: { name: 'BassRace' } } };
    const finalText = 'BassRace\n130.0 To 139.9\n1 139,90 055 Kostrykov Alexandr';
    let registrations: any[];
    let stickerNumbers: Map<string, number>;
    beforeEach(() => {
      registrations = structuredClone(rows);
      for (const reg of registrations) for (const cls of reg.classes) cls.numberId = 'number-' + cls.number.number;
      stickerNumbers = new Map([['number-55', 55], ['number-50', 50], ['number-56', 56], ['number-57', 57]]);
      db.stageClass.findMany.mockResolvedValue([originalClass, otherClass]);
      db.registration.findMany.mockImplementation(async () => structuredClone(registrations));
      db.registrationClass = { update: jest.fn(async ({ where, data }: any) => {
        const reg = registrations.find(r => r.classes.some(c => c.id === where.id));
        const cls = reg.classes.find(c => c.id === where.id);
        if (data.classId && reg.classes.some(c => c.id !== cls.id && c.classId === data.classId)) {
          throw new Error('unique registrationId/classId');
        }
        if (data.numberId) {
          const number = stickerNumbers.get(data.numberId);
          if (!number) throw new Error('unknown sticker');
          cls.number = sticker(reg.id,number);
        }
        Object.assign(cls, data);
        return cls;
      }) };
      db.result.create.mockImplementation(async ({ data }: any) => {
        const cls = registrations.flatMap(r => r.classes).find(c => c.id === data.registrationClassId);
        cls.results.push({ id: 'new-result', registrationId:data.registrationId, registrationClassId:data.registrationClassId, place: data.place, value: data.value, isHistorical: false });
        return { id: 'new-result' };
      });
    });

    it('refuses class remapping before results if a closed fee cycle exists',async()=>{
      db.entryFeeParticipationCycle.findFirst.mockResolvedValue({id:'closed-cycle'});
      const preview=await service.preview(stage.id,finalText);
      expect(preview.classChangeCount).toBe(1);
      await expect(service.commit(stage.id,finalText,preview.previewHash,admin)).rejects.toMatchObject({response:{code:'FEE_STAGE_MUTATION_PROTECTED'}});
      expect(db.registrationClass.update).not.toHaveBeenCalled();expect(db.result.create).not.toHaveBeenCalled();
    });
    it('moves the existing entry to the final class, preserves its sticker and imports only once', async () => {
      const preview = await service.preview(stage.id, finalText);
      expect(preview).toMatchObject({ canCommit: true, classChangeCount: 1 });
      expect(preview.rows[0]).toMatchObject({ registrationClassId: 'class-reg-1', classId: 'bass-139', previousClassId: 'bass-129', previousClassName: 'BassRace 129.9' });
      expect(registrations[0].classes[0].classId).toBe('bass-129');
      const result = await service.commit(stage.id, finalText, preview.previewHash, admin);
      expect(result).toMatchObject({ importedCount: 1, classChangeCount: 1 });
      expect(registrations[0].classes[0]).toMatchObject({ id: 'class-reg-1', classId: 'bass-139', numberId:'number-55', number: sticker('reg-1',55), inspection: { status: 'PASSED' }, results: [{ place: 1, value: 139.9 }] });
      expect(registrations[1].classes[0].classId).toBe('bass-129');
      expect(db.auditLog.create.mock.calls[0][0].data.metadata.classChanges).toEqual([{ registrationClassId: 'class-reg-1', number: 55, fromClassId: 'bass-129', toClassId: 'bass-139' }]);
      const again = await service.preview(stage.id, finalText);
      expect(again).toMatchObject({ canCommit: true, alreadyCount: 1, classChangeCount: 0 });
      await service.commit(stage.id, finalText, again.previewHash, admin);
      expect(db.result.create).toHaveBeenCalledTimes(1);
      expect(db.registrationClass.update).toHaveBeenCalledTimes(1);
    });

    it('swaps two occupied BassRace classes without violating the database unique key', async () => {
      registrations[0].classes.push({ id: 'other', registrationId:'reg-1', classId: 'bass-139', numberId: 'number-56', number: sticker('reg-1',56), inspection: { status: 'PASSED' }, results: [] });
      const protocol = finalText + '\n120.0 To 129.9\n7 129,66 056 Example Driver';
      const preview = await service.preview(stage.id, protocol);
      expect(preview).toMatchObject({ canCommit: true, classChangeCount: 2 });
      expect(registrations[0].classes.map(c => [c.number.number, c.classId])).toEqual([[55, 'bass-129'], [56, 'bass-139']]);
      await service.commit(stage.id, protocol, preview.previewHash, admin);
      expect(registrations[0].classes.map(c => [c.number.number, c.classId, c.results[0].place, c.results[0].value]).sort((a,b) => a[0]-b[0])).toEqual([
        [55, 'bass-139', 1, 139.9], [56, 'bass-129', 7, 129.66],
      ]);
      expect(registrations[0].classes.every(c => c.inspection.status === 'PASSED')).toBe(true);
      const again = await service.preview(stage.id, protocol);
      expect(again).toMatchObject({ canCommit: true, alreadyCount: 2, classChangeCount: 0 });
      await service.commit(stage.id, protocol, again.previewHash, admin);
      expect(db.result.create).toHaveBeenCalledTimes(2);
    });

    it('blocks exchange before rotating a sticker belonging to a foreign registration', async()=>{
      registrations[0].classes.push({id:'other', registrationId:'reg-1', classId:'bass-139', numberId:'number-56',
        number:sticker('reg-kz',56,'stage-kz'), inspection:{status:'PASSED'}, results:[]});
      const protocol=finalText+'\n120.0 To 129.9\n7 129,66 056 Example Driver';
      const preview=await service.preview(stage.id,protocol);
      expect(preview.canCommit).toBe(false);expect(preview.rows.every(row=>row.status==='BLOCKED')).toBe(true);
      await expect(service.commit(stage.id,protocol,preview.previewHash,admin)).rejects.toMatchObject({status:409});
      expect(db.registrationClass.update).not.toHaveBeenCalled();expect(db.result.create).not.toHaveBeenCalled();
    });

    it('resolves a chain into a free class in reverse order', async () => {
      db.stageClass.findMany.mockResolvedValue([originalClass, otherClass,
        { classId: 'bass-149', isActive: true, class: { id: 'bass-149', name: 'BassRace 149.9', code: 'BASSRACE_149', direction: { name: 'BassRace' } } },
      ]);
      registrations[0].classes.push({ id: 'other', registrationId:'reg-1', classId: 'bass-139', numberId: 'number-56', number: sticker('reg-1',56), inspection: null, results: [] });
      const protocol = finalText + '\n140.0 To 149.9\n2 149,80 056 Example Driver';
      const preview = await service.preview(stage.id, protocol);
      expect(preview).toMatchObject({ canCommit: true, classChangeCount: 2 });
      await service.commit(stage.id, protocol, preview.previewHash, admin);
      expect(registrations[0].classes.map(c => [c.number.number, c.classId, c.results[0].place])).toEqual([[55, 'bass-139', 1], [56, 'bass-149', 2]]);
    });

    it('resolves three occupied classes as one permutation', async () => {
      db.stageClass.findMany.mockResolvedValue([originalClass, otherClass,
        { classId: 'bass-149', isActive: true, class: { id: 'bass-149', name: 'BassRace 149.9', code: 'BASSRACE_149', direction: { name: 'BassRace' } } },
      ]);
      registrations[0].classes.push(
        { id: 'other', registrationId:'reg-1', classId: 'bass-139', numberId: 'number-56', number: sticker('reg-1',56), inspection: null, results: [] },
        { id: 'third', registrationId:'reg-1', classId: 'bass-149', numberId: 'number-57', number: sticker('reg-1',57), inspection: null, results: [] },
      );
      const protocol = finalText + '\n140.0 To 149.9\n2 149,80 056 Example Driver\n120.0 To 129.9\n3 129,70 057 Example Driver';
      const preview = await service.preview(stage.id, protocol);
      expect(preview).toMatchObject({ canCommit: true, classChangeCount: 3 });
      await service.commit(stage.id, protocol, preview.previewHash, admin);
      expect(registrations[0].classes.map(c => [c.number.number, c.classId, c.results[0].place]).sort((a,b) => a[0]-b[0])).toEqual([
        [55, 'bass-139', 1], [56, 'bass-149', 2], [57, 'bass-129', 3],
      ]);
    });

    it('blocks the whole exchange if one of its rows already has a result', async () => {
      registrations[0].classes.push({ id: 'other', registrationId:'reg-1', classId: 'bass-139', numberId: 'number-56', number: sticker('reg-1',56), inspection: null, results: [{ id: 'old', registrationId:'reg-1', registrationClassId:'other', place: 2, value: 139.8, isHistorical: false }] });
      const protocol = finalText + '\n120.0 To 129.9\n7 129,66 056 Example Driver';
      const preview = await service.preview(stage.id, protocol);
      expect(preview.canCommit).toBe(false);
      expect(preview.rows.every(row => row.status === 'BLOCKED')).toBe(true);
      await expect(service.commit(stage.id, protocol, preview.previewHash, admin)).rejects.toThrow('ошибки');
      expect(db.registrationClass.update).not.toHaveBeenCalled();
      expect(db.result.create).not.toHaveBeenCalled();
    });

    it('blocks when the target class already belongs to another number on the same registration', async () => {
      registrations[0].classes.push({ id: 'other', registrationId:'reg-1', classId: 'bass-139', numberId:'number-56', number: sticker('reg-1',56), inspection: null, results: [] });
      const preview = await service.preview(stage.id, finalText);
      expect(preview.canCommit).toBe(false);
      expect(preview.rows[0].issue).toContain('другим номером');
      expect(db.registrationClass.update).not.toHaveBeenCalled();
    });

    it('does not repurpose a non-BassRace number or a class with a saved result', async () => {
      registrations[0].classes[0].classId = 'spl';
      expect((await service.preview(stage.id, finalText)).canCommit).toBe(false);
      registrations[0].classes[0].classId = 'bass-129';
      registrations[0].classes[0].results.push({ id: 'old', registrationId:'reg-1', registrationClassId:'class-reg-1', value: 129.9, place: 1, isHistorical: false });
      expect((await service.preview(stage.id, finalText)).canCommit).toBe(false);
      expect(db.registrationClass.update).not.toHaveBeenCalled();
    });

    it('blocks a repeated sticker across different protocol classes', async () => {
      const text = finalText + '\n120.0 To 129.9\n1 129,90 055 Kostrykov Alexandr';
      const preview = await service.preview(stage.id, text);
      expect(preview.canCommit).toBe(false);
      expect(preview.errors.join(' ')).toContain('нескольких классах');
    });

    it('leaves other disciplines on the shared primary sticker untouched', async () => {
      registrations[0].classes.push({ id: 'spl-entry', registrationId:'reg-1', classId: 'spl', numberId:'number-55', number: sticker('reg-1',55), inspection: { status: 'PASSED' }, results: [] });
      const preview = await service.preview(stage.id, finalText);
      expect(preview.canCommit).toBe(true);
      await service.commit(stage.id, finalText, preview.previewHash, admin);
      expect(registrations[0].classes[1]).toMatchObject({ id: 'spl-entry', registrationId:'reg-1', classId: 'spl', numberId:'number-55', number: sticker('reg-1',55), results: [] });
    });

    it('blocks two stickers of the same registration from converging on one final class', async () => {
      db.stageClass.findMany.mockResolvedValue([originalClass, otherClass,
        { classId: 'bass-149', isActive: true, class: { id: 'bass-149', name: 'BassRace 149.9', code: 'BASSRACE_149', direction: { name: 'BassRace' } } },
      ]);
      registrations[0].classes.push({ id: 'other', registrationId:'reg-1', classId: 'bass-149', numberId:'number-56', number: sticker('reg-1',56), inspection: null, results: [] });
      const preview = await service.preview(stage.id, finalText + '\n2 139,80 056 Kostrykov Alexandr');
      expect(preview.canCommit).toBe(false);
      expect(preview.rows.every(row => row.status === 'BLOCKED')).toBe(true);
      await expect(service.commit(stage.id, finalText + '\n2 139,80 056 Kostrykov Alexandr', preview.previewHash, admin)).rejects.toThrow('ошибки');
      expect(db.registrationClass.update).not.toHaveBeenCalled();
    });

    it('does not move into a disabled final class', async () => {
      db.stageClass.findMany.mockResolvedValue([originalClass, { ...otherClass, isActive: false }]);
      const preview = await service.preview(stage.id, finalText);
      expect(preview.canCommit).toBe(false);
      expect(preview.rows[0].issue).toContain('отключён');
    });

    it('rechecks the original class at confirmation and preserves inspection restrictions', async () => {
      const preview = await service.preview(stage.id, finalText);
      registrations[0].classes[0].inspection.status = 'FAILED';
      await expect(service.commit(stage.id, finalText, preview.previewHash, admin)).rejects.toThrow('Данные изменились');
      expect(db.registrationClass.update).not.toHaveBeenCalled();
      expect(db.result.create).not.toHaveBeenCalled();
    });
  });
});
