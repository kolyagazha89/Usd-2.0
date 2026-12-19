import { configurationStillPending } from './pending-configuration';

describe('unfinished competition-day equipment', () => {
 it('requires documentation only for a genuine on-site pending snapshot', () => {
  expect(configurationStillPending(null)).toBe(false);
  expect(configurationStillPending({configurationPending:false})).toBe(false);
  expect(configurationStillPending({configurationPending:true})).toBe(true);
  expect(configurationStillPending({configurationPending:true,postStageCompletion:{}})).toBe(true);
  expect(configurationStillPending({configurationPending:true,postStageCompletion:{versionId:''}})).toBe(true);
  expect(configurationStillPending({configurationPending:true,postStageCompletion:{versionId:'version-2'}})).toBe(false);
 });
});

it('stops chasing a removed equipment zone but preserves its original snapshot and a replacement in the same zone',()=>{
 const snapshot={configurationPending:true,deferredEquipmentClassIds:['old-class'],deferredEquipmentZones:['FRONT']};
 expect(configurationStillPending(snapshot,[{class:{name:'Street',direction:{name:'SPL'}}}])).toBe(false);
 expect(configurationStillPending(snapshot,[{class:{name:'Gate',code:'BFSPL-1',direction:{name:'SPL'}}}])).toBe(true);
 expect(configurationStillPending(snapshot,undefined)).toBe(true);
 expect(configurationStillPending({configurationPending:true},[{class:{name:'Street',direction:{name:'SPL'}}}])).toBe(true);
 expect(snapshot.deferredEquipmentClassIds).toEqual(['old-class']);
});
