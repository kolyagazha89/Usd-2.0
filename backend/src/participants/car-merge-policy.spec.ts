import { describe, expect, it } from '@jest/globals';
import { carMergeConflicts, mergeFingerprint, carMergePhotoPlan, isEmptyImportedConfiguration, type MergeFacts } from './car-merge-policy';

const facts = (overrides: Partial<MergeFacts> = {}): MergeFacts => ({
  source: { id:'source', participantId:'athlete', isActive:true, isPublic:true, photoUrl:null, legacyId:null },
  target: { id:'target', participantId:'athlete', isActive:true, isPublic:true, photoUrl:null, legacyId:null },
  sourceStageIds:['old-stage'], targetStageIds:['other-stage'], openStages:[],
  pendingVenue:0, pendingUploads:0, sourceUploads:0, targetUploads:0,
  sourcePrivateContent:false, keyCollisions:0, foreignRecords:0, unknownForeignKeys:[],
  otherPendingRequests:0, sourceDataCount:3, ...overrides,
});

describe('duplicate vehicle consolidation policy', () => {
  it('allows moving disjoint historical registrations without rewriting their history', () => {
    expect(carMergeConflicts(facts())).toEqual([]);
  });
  it('blocks vehicles belonging to different athletes', () => {
    expect(carMergeConflicts(facts({target:{...facts().target!,participantId:'other'}}))).toContain('Разные владельцы автомобилей');
  });
  it('blocks two registrations on the same stage, even when archived', () => {
    expect(carMergeConflicts(facts({targetStageIds:['old-stage']}))).toContain('Обе машины зарегистрированы на одном этапе');
  });
  it('blocks unresolved offline packages and current competitions', () => {
    const issues=carMergeConflicts(facts({pendingVenue:1,openStages:['stage']}));
    expect(issues).toContain('Есть незавершённый офлайн-возврат');
    expect(issues).toContain('Есть регистрации на незавершённых этапах');
  });
  it('never promotes previously private media or journal content', () => {
    expect(carMergeConflicts(facts({sourcePrivateContent:true}))).toContain('Сначала скройте целевую карточку от публичного доступа');
  });
  it('requires explicit resolution for two independent legacy IDs but not for two photos', () => {
    const f=facts({source:{...facts().source,legacyId:'legacy-1',photoUrl:'a'},target:{...facts().target!,legacyId:'legacy-2',photoUrl:'b'}});
    expect(carMergeConflicts(f)).toEqual(['Обе карточки имеют разные импортные идентификаторы']);
  });
  it('keeps the existing target photo and archives older source uploads outside public selection',()=>{
    expect(carMergePhotoPlan({id:'s',photoUrl:'old'},{id:'t',photoUrl:'current'},1)).toEqual({photoUrl:'current',uploadTargetId:'car-merge-archive:s',keepTarget:true});
    expect(carMergePhotoPlan({id:'s',photoUrl:'old'},{id:'t',photoUrl:null},1)).toEqual({photoUrl:null,uploadTargetId:'car-merge-archive:s',keepTarget:true});
  });
  it('uses the source photo only if the target has no photo or completed upload',()=>{
    expect(carMergePhotoPlan({id:'s',photoUrl:'old'},{id:'t',photoUrl:null},0)).toEqual({photoUrl:'old',uploadTargetId:'t',keepTarget:false});
  });
  it('does not permanently delete a car with dependent records, even without results', () => {
    expect(carMergeConflicts(facts({target:null,sourceDataCount:1}))).toContain('У автомобиля есть связанные данные; сначала объедините карточки');
    expect(carMergeConflicts(facts({target:null,sourceDataCount:0}))).toEqual([]);
  });
  it('fails closed for pending uploads, unknown foreign keys and duplicate requests', () => {
    const issues=carMergeConflicts(facts({pendingUploads:1,unknownForeignKeys:['FutureTable'],otherPendingRequests:1}));
    expect(issues).toHaveLength(3);
  });
  it('binds confirmation to the precise preview contents, not just totals', () => {
    expect(mergeFingerprint({ids:['a','b']})).not.toBe(mergeFingerprint({ids:['a','c']}));
    expect(mergeFingerprint({ids:['a','b']})).toBe(mergeFingerprint({ids:['a','b']}));
  });
});

describe('empty imported configurations',()=>{
  const version={vibrationIsolation:null,additionalDescription:'LEGACY_IMPORT: точная конфигурация автомобиля в историческом импорте отсутствовала.',_count:{amplifiers:0,audioComponents:0,batteries:0,generators:0,headUnits:0,historicalConfirmations:0}};
  const config={name:'LEGACY_IMPORT',versions:[version]};
  it('archives only placeholder import configurations, including those referenced by historical registrations',()=>{
    expect(isEmptyImportedConfiguration(config)).toBe(true);
    expect(isEmptyImportedConfiguration({...config,name:'Моя сборка'})).toBe(false);
  });
  it('preserves equipment, insulation, descriptions and confirmed versions',()=>{
    for(const v of [{...version,vibrationIsolation:'Brand'},{...version,additionalDescription:'Real build notes'},
      {...version,_count:{...version._count,audioComponents:1}},{...version,_count:{...version._count,historicalConfirmations:1}}])
      expect(isEmptyImportedConfiguration({...config,versions:[version,v]})).toBe(false);
  });
});
