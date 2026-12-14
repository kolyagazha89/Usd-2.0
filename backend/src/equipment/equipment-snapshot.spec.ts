import {equipmentSnapshotField,snapshotHasCatalogModel} from './equipment-snapshot';

test('matches only normalized equipment saved in the event-day snapshot',()=>{
 expect(equipmentSnapshotField('HEAD_UNIT')).toBe('headUnits');
 expect(equipmentSnapshotField('AMPLIFIER')).toBe('amplifiers');
 const snapshot={configurationPending:false,configurationId:'old',audioComponents:[
  {catalogEntryId:'sub1',type:'SUBWOOFER'},{catalogEntryId:'front1',type:'MIDBASS'},
 ]};
 expect(snapshotHasCatalogModel(snapshot,'SUBWOOFER','sub1')).toBe(true);
 expect(snapshotHasCatalogModel(snapshot,'SUBWOOFER','front1')).toBe(false);
 expect(snapshotHasCatalogModel(snapshot,'AUDIO_COMPONENT','front1')).toBe(true);
 expect(snapshotHasCatalogModel(snapshot,'AUDIO_COMPONENT','sub1')).toBe(false);
 expect(snapshotHasCatalogModel(snapshot,'AMPLIFIER','sub1')).toBe(false);
});
test('does not infer an install from pending, historic placeholder, post-stage completion, or free text',()=>{
 const retained={type:'SUBWOOFER',catalogEntryId:'sub1'};
 for(const value of [
  {configurationPending:true,audioComponents:[retained]},
  {legacyImport:true,configurationAvailable:false,audioComponents:[retained]},
  {audioComponents:[],postStageCompletion:{audioComponents:[retained]}},
  {audioComponents:[{type:'SUBWOOFER',brand:'sub1',model:'sub1'}]},
 ])expect(snapshotHasCatalogModel(value,'SUBWOOFER','sub1')).toBe(false);
});
test('catalog-only categories never infer power or processor installs from a same-name or misfiled snapshot',()=>{
 for(const category of ['DSP','BATTERY','GENERATOR','WIRING','ACCESSORY'] as const){
  expect(equipmentSnapshotField(category)).toBeNull();
  expect(snapshotHasCatalogModel({audioComponents:[{catalogEntryId:'sample',type:'OTHER'}],
   batteries:[{brand:'sample',model:'sample'}]},category,'sample')).toBe(false);
 }
});
