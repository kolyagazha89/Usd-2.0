import { jest } from '@jest/globals';
import { createHash } from 'crypto';
import { NameNormalizerService } from '../common/names/name-normalizer.service';
import { ImportsService } from './imports.service';
import { consolidateApprovedHistoricalIdentities } from './historical-identity-consolidation';

const names = new NameNormalizerService();
const hash = (part: string) => 'HISTORICAL_ALIAS:' + createHash('sha256').update(part).digest('hex');
const p = (id: string, alias: string, stage: string) => ({
  id, lastName: alias, firstName: '', middleName: null, createdAt: new Date(stage),
  legacyId: hash(stage + ':' + alias.toLowerCase()), historicalAlias: alias,
  phone: null, photoUrl: null, birthDate: null, user: null,
  registrations: [{ source: 'IMPORT' }],
});

function setup(people: any[], opts: { sameStageInspections?: boolean; conflictingClassStickers?: boolean; emails?: Array<{ participantId: string; email: string }>; protectedUser?: boolean } = {}) {
  let current = people.map(item => ({ ...item }));
  if (opts.protectedUser) current[1].user = { id: 'owner' };
  const updates: Array<{ model: string; args: any }> = [];
  const write = (model: string) => jest.fn(async (args: any) => {
    updates.push({ model, args });
    return { count: 1 };
  });
  const participant = {
    findMany: jest.fn(async ({ where }: any = {}) => where?.id?.in
      ? current.filter(p => where.id.in.includes(p.id)) : current),
    findFirst: jest.fn(async () => null),
    update: jest.fn(async (args: any) => { updates.push({ model: 'participant.update', args }); return {}; }),
    deleteMany: jest.fn(async (args: any) => { updates.push({ model: 'participant.deleteMany', args }); return { count: 1 }; }),
  };
  const emails = opts.emails ?? [];
  const db:any = {
    participant,
    car: { updateMany: write('car') },
    registration: {
      updateMany: write('registration'),
      findMany: jest.fn(async () => opts.conflictingClassStickers ? [
        { participantId: 'a', stageId: 'one', participantNumber: 157, classes: [{ classId: 'bassrace149' }] },
        { participantId: 'b', stageId: 'one', participantNumber: 105, classes: [{ classId: 'bassrace149' }] },
      ] : []),
    },
    record: { updateMany: write('record') },
    disqualification: { updateMany: write('disqualification') },
    participantStageInspection: {
      findMany: jest.fn(async () => opts.sameStageInspections
        ? [{ participantId: 'a', stageId: 'stage' }, { participantId: 'b', stageId: 'stage' }]
        : [{ participantId: 'a', stageId: 'stage-a' }, { participantId: 'b', stageId: 'stage-b' }]),
      updateMany: write('participantStageInspection'),
    },
    importRow: { updateMany: write('importRow') },
    participantLegacyEmail: {
      findMany: jest.fn(async () => emails),
      upsert: jest.fn(async () => ({})),
      deleteMany: jest.fn(async () => ({})),
    },
    $queryRaw: jest.fn(async (strings: TemplateStringsArray) => strings.join(' ').includes('historical_scope_conflict') ? [{ historical_scope_conflict: false }] : []),
    $executeRaw:jest.fn(async()=>0),entryFeeParticipationCycle:{findFirst:jest.fn(async()=>null)},
  };
  db.$transaction = jest.fn(async (cb: (tx: any) => Promise<unknown>) => cb(db));
  return { db, updates, participant };
}

describe('historical identity consolidation', () => {
  it('reuses a single profile across five stages, preserving all linked historical rows', async () => {
    const items = Array.from({ length: 5 }, (_, i) => p(String.fromCharCode(97 + i),
      i % 2 ? '34 Sound' : '34sound', '2026-01-0' + (i + 1)));
    const { db, updates, participant } = setup(items);
    const result = await consolidateApprovedHistoricalIdentities(db, names);
    expect(result).toEqual({ groupsMerged: 1, profilesMerged: 4, namesCorrected: 0, skipped: [] });
    const survivor = 'a';
    for (const model of ['car','registration','record','disqualification','participantStageInspection','importRow']) {
      expect(updates).toContainEqual(expect.objectContaining({
        model, args: { where: { participantId: { in: ['b', 'c', 'd', 'e'] } }, data: { participantId: survivor } },
      }));
    }
    expect(participant.deleteMany).toHaveBeenCalledTimes(1);
    expect(participant.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: survivor },
      data: expect.objectContaining({
        legacyId: hash('GLOBAL:34sound'), lastName: '34 Sound', historicalAlias: '34 Sound',
      }),
    }));
  });


  it('holds a group with retained foreign scope before any identity reassignment or deletion',async()=>{
    const {db,updates}=setup([p('a','34sound','2026-01-01'),p('b','34 Sound','2026-01-02')]);
    db.$queryRaw.mockImplementation(async (strings:TemplateStringsArray)=>strings.join(' ').includes('historical_scope_conflict')?[{historical_scope_conflict:true}]:[]);
    const result=await consolidateApprovedHistoricalIdentities(db,names);
    expect(result.profilesMerged).toBe(0);
    expect(result.skipped[0].reason).toContain('другой спортивной серии');
    expect(updates).toEqual([]);
  });
  it('fails closed if the fresh scoped history proof is absent',async()=>{
    const {db,updates}=setup([p('a','34sound','2026-01-01'),p('b','34 Sound','2026-01-02')]);
    db.$queryRaw.mockResolvedValue([]);
    const result=await consolidateApprovedHistoricalIdentities(db,names);
    expect(result.profilesMerged).toBe(0);
    expect(result.skipped[0].reason).toContain('другой спортивной серии');
    expect(updates).toEqual([]);
  });

  it('skips archive alias consolidation when either profile has fee history, preserving all rows',async()=>{
    const items=[p('a','34sound','2026-01-01'),p('b','34 Sound','2026-01-02')];
    const {db,updates}=setup(items);
    db.entryFeeParticipationCycle.findFirst.mockResolvedValue({id:'existing-cycle'});
    const result=await consolidateApprovedHistoricalIdentities(db,names);
    expect(result.profilesMerged).toBe(0);
    expect(result.skipped[0].reason).toContain('стоимости участия');
    expect(updates).toEqual([]);
  });
  it('repairs existing archive-only misspellings without deleting results or registrations', async () => {
    const original = {
      ...p('a', 'unused', '2026-06-01'),
      lastName: 'Сулеыманов', firstName: 'Руслан', historicalAlias: null, legacyId: null,
    };
    const { db, participant, updates } = setup([original]);
    const outcome = await consolidateApprovedHistoricalIdentities(db, names);
    expect(outcome).toMatchObject({ groupsMerged: 0, profilesMerged: 0, namesCorrected: 1, skipped: [] });
    expect(participant.update).toHaveBeenCalledWith({
      where: { id: 'a' }, data: { lastName: 'Сулейманов', firstName: 'Руслан' },
    });
    expect(updates.filter(record => ['registration','car','record','participant.deleteMany'].includes(record.model))).toEqual([]);
  });

  it('restores historical Ksy Aperol as a stage-scoped alias without changing any results', async () => {
    const original = {
      ...p('a', 'unused', '2026-06-01'),
      lastName: 'Ксы', firstName: 'Аперол', historicalAlias: null, legacyId: null,
      registrations: [{ source: 'IMPORT', stageId: 'final-2026' }],
    };
    const { db, participant, updates } = setup([original]);
    const result = await consolidateApprovedHistoricalIdentities(db, names);
    const expectedLegacyId = hash('final-2026:ksy aperol');
    expect(result).toMatchObject({ profilesMerged: 0, namesCorrected: 1, skipped: [] });
    expect(participant.update).toHaveBeenCalledWith({
      where: { id: 'a' },
      data: {
        legacyId: expectedLegacyId, historicalAlias: 'Ксю Апероль',
        lastName: 'Ксю Апероль', firstName: '', middleName: null,
      },
    });
    expect(updates.filter(entry => entry.model !== 'participant.update')).toEqual([]);
  });

  it('protects a Ksy Aperol profile with an attached real account', async () => {
    const person = {
      ...p('a', 'unused', '2026-06-01'),
      lastName: 'Ксы', firstName: 'Аперол', historicalAlias: null, legacyId: null,
      registrations: [{ source: 'IMPORT', stageId: 'final-2026' }],
      user: { id: 'claimed-user' },
    };
    const { db, participant } = setup([person]);
    const result = await consolidateApprovedHistoricalIdentities(db, names);
    expect(result.namesCorrected).toBe(0);
    expect(participant.update).not.toHaveBeenCalled();
  });

  it('does not rename a malformed name linked to an onsite registration', async () => {
    const original = {
      ...p('a', 'unused', '2026-06-01'),
      lastName: 'Чудаыкин', firstName: 'Дмитрий', historicalAlias: null, legacyId: null,
      registrations: [{ source: 'ON_SITE' }],
    };
    const { db, participant } = setup([original]);
    const outcome = await consolidateApprovedHistoricalIdentities(db, names);
    expect(outcome.namesCorrected).toBe(0);
    expect(participant.update).not.toHaveBeenCalled();
  });

  it('normalizes the remaining sole 34sound profile and its global legacy identity', async () => {
    const { db, participant } = setup([p('a', '34sound', '2026-04-01')]);
    const outcome = await consolidateApprovedHistoricalIdentities(db, names);
    expect(outcome).toMatchObject({ groupsMerged: 0, profilesMerged: 0, namesCorrected: 1 });
    expect(participant.update).toHaveBeenCalledWith({
      where: { id: 'a' },
      data: { lastName: '34 Sound', historicalAlias: '34 Sound', legacyId: hash('GLOBAL:34sound') },
    });
    expect(participant.deleteMany).not.toHaveBeenCalled();
  });

  it('refuses rewriting a historical name when its canonical profile already exists', async () => {
    const original = {
      ...p('a', 'unused', '2026-06-01'),
      lastName: 'Чудаыкин', firstName: 'Дмитрий', historicalAlias: null, legacyId: null,
    };
    const { db, participant } = setup([original]);
    db.participant.findFirst.mockResolvedValueOnce({ id: 'already-canonical' });
    const outcome = await consolidateApprovedHistoricalIdentities(db, names);
    expect(outcome.namesCorrected).toBe(0);
    expect(outcome.skipped[0].reason).toMatch(/Правильное ФИО уже занято/);
    expect(participant.update).not.toHaveBeenCalled();
  });

  it('does not consolidate an on-site registration even when archive aliases match', async () => {
    const { db, participant } = setup([p('a','34sound','2026-01-01'),p('b','34 Sound','2026-01-02')]);
    const entries = await db.participant.findMany();
    entries[1].registrations[0].source = 'ON_SITE';
    const summary = await consolidateApprovedHistoricalIdentities(db, names);
    expect(summary.profilesMerged).toBe(0);
    expect(summary.skipped[0].reason).toMatch(/защищённые/);
    expect(participant.deleteMany).not.toHaveBeenCalled();
  });

  it('protects two real competitors sharing an archive alias and class with different stickers', async () => {
    const { db, participant } = setup([p('a','34sound','2026-01-01'),p('b','34 Sound','2026-01-02')],{ conflictingClassStickers:true });
    const result = await consolidateApprovedHistoricalIdentities(db, names);
    expect(result.profilesMerged).toBe(0);
    expect(result.skipped[0].reason).toMatch(/разными номерами/);
    expect(participant.deleteMany).not.toHaveBeenCalled();
  });

  it('refuses to merge a duplicate tied to a real account', async () => {
    const { db, participant } = setup([p('a','34sound','2026-01-01'),p('b','34 Sound','2026-01-02')],{ protectedUser:true });
    const result = await consolidateApprovedHistoricalIdentities(db, names);
    expect(result.profilesMerged).toBe(0);
    expect(result.skipped[0].reason).toMatch(/защищённые/);
    expect(participant.deleteMany).not.toHaveBeenCalled();
  });

  it('refuses conflicting stage inspections and keeps all results unchanged', async () => {
    const { db, participant } = setup([p('a','34sound','2026-01-01'),p('b','34 Sound','2026-01-02')],{ sameStageInspections:true });
    const result = await consolidateApprovedHistoricalIdentities(db, names);
    expect(result.profilesMerged).toBe(0);
    expect(result.skipped[0].reason).toMatch(/техосмотры/);
    expect(participant.deleteMany).not.toHaveBeenCalled();
  });

  it('refuses distinct legacy emails rather than guessing who owns them', async () => {
    const { db, participant } = setup([p('a','34sound','2026-01-01'),p('b','34 Sound','2026-01-02')],{
      emails: [{ participantId: 'a', email: 'alice@example.com' },{ participantId: 'b', email: 'bob@example.com' }],
    });
    const result = await consolidateApprovedHistoricalIdentities(db, names);
    expect(result.skipped[0].reason).toMatch(/email/);
    expect(participant.deleteMany).not.toHaveBeenCalled();
  });

  it('uses a common legacy identity for the same alias on different stages', async () => {
    const service = new ImportsService({} as never, names) as unknown as {
      createHistoricalAliasParticipant: (
        tx: unknown, stage: string, alias: string, sticker?: string,
      ) => Promise<unknown>;
    };
    const ids: string[] = [];
    const tx = { participant: { upsert: jest.fn(async (arg: any) => {
      ids.push(arg.where.legacyId as string);
      return { id: 'single-profile' };
    }) } };
    await service.createHistoricalAliasParticipant(tx, 'stage-1', '34sound');
    await service.createHistoricalAliasParticipant(tx, 'stage-2', '34 Sound');
    await service.createHistoricalAliasParticipant(tx, 'stage-3', '34 Sound');
    expect(new Set(ids).size).toBe(1);
    expect(ids[0]).toBe(hash('GLOBAL:34sound'));
  });

  it('reuses Bassmarket across stages now that source numbers no longer conflict', async () => {
    const service = new ImportsService({} as never, names) as unknown as {
      createHistoricalAliasParticipant: (tx: unknown, stage: string, alias: string) => Promise<unknown>;
    };
    const ids: string[] = [];
    const tx = { participant: { upsert: jest.fn(async (arg: any) => {
      ids.push(arg.where.legacyId);
      return { id: 'profile' };
    }) } };
    await service.createHistoricalAliasParticipant(tx, 'stage-1', 'Bass Market');
    await service.createHistoricalAliasParticipant(tx, 'stage-2', 'Bassmarket');
    expect(ids[0]).toBe(ids[1]);
  });
});


describe('source-verified personal-name aliases',()=>{
 const plan:any={stages:[{results:[{'ФИО':'Цинклер Денис'}]}]};
 const personal=(id:string)=>({...p(id,'Цинклер','2025-01-01'),lastName:'Цинклер',firstName:'Денис',historicalAlias:null,legacyId:null});
 it('merges a previously synthetic Latin FIO into its canonical person and transfers every dependent reference',async()=>{
  const {db,updates,participant}=setup([p('a','Cinkler Denis','2025-01-01'),personal('b')]);
  const result=await consolidateApprovedHistoricalIdentities(db,names,plan);
  expect(result).toMatchObject({profilesMerged:1,skipped:[]});
  expect(participant.update).toHaveBeenCalledWith(expect.objectContaining({data:expect.objectContaining({lastName:'Цинклер',firstName:'Денис',historicalAlias:null})}));
  for(const model of ['car','registration','record','disqualification','participantStageInspection','importRow'])expect(updates.some(x=>x.model===model)).toBe(true);
 });
 it('repairs a single broken FIO alias without deleting its registrations or results',async()=>{
  const {db,participant}=setup([p('a','Cinkler Denis','2025-01-01')]);
  expect(await consolidateApprovedHistoricalIdentities(db,names,plan)).toMatchObject({profilesMerged:0,namesCorrected:1,skipped:[]});
  expect(participant.deleteMany).not.toHaveBeenCalled();
 });
 it('does not touch an account-linked canonical participant or merge conflicting class stickers',async()=>{
  for(const options of [{protectedUser:true},{conflictingClassStickers:true}]){
   const {db,participant}=setup([p('a','Cinkler Denis','2025-01-01'),personal('b')],options);
   const result=await consolidateApprovedHistoricalIdentities(db,names,plan);
   expect(result.profilesMerged).toBe(0);expect(result.skipped).toHaveLength(1);expect(participant.deleteMany).not.toHaveBeenCalled();
  }
 });
 it('requires exact source evidence for personal-name aliases and never uses surname similarity',async()=>{
  const {db,participant}=setup([p('a','Cinkler Denis','2025-01-01'),personal('b')]);
  expect(await consolidateApprovedHistoricalIdentities(db,names,{stages:[]} as any)).toMatchObject({profilesMerged:0,namesCorrected:0});
  expect(participant.deleteMany).not.toHaveBeenCalled();
 });
});
