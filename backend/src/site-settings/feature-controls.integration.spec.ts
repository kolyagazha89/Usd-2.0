import {jest} from '@jest/globals';
import {SiteSettingsService} from './site-settings.service';
import {siteFeatureEnabled} from './feature-controls';
import {GarageJournalService} from '../garage-journal/garage-journal.service';
import {AudioToolsService} from '../audio-tools/audio-tools.service';

test('admin changes survive independent API reads without exposing sandbox or changing the menu',async()=>{
 let row:any={navigation:{items:[{id:'home',label:'Главная',path:'/',enabled:true,sortOrder:0}]}};
 const db:any={
  $executeRaw:jest.fn<any>().mockResolvedValue(0),
  $queryRaw:jest.fn<any>().mockResolvedValue([]),
  $transaction:async (run:any)=>run(db),
  siteSettings:{findUnique:async()=>row,upsert:async ({update}:any)=>(row={...row,...update})},
  auditLog:{create:jest.fn<any>().mockResolvedValue({})},
 };
 const cms=new SiteSettingsService(db);
 const garage=new GarageJournalService(db);
 const tools=new AudioToolsService(db);
 expect((await cms.getPublic('site')).settings.features.marketPilot).toBe(false);
 expect((await cms.getPublic('site')).settings.features).toMatchObject({sportShowcase:true,sportPosters:true});
 await cms.update({featureControls:{communityFollows:true,audioTools:true,publicEquipment:true,marketPilot:true}},'admin');
 expect(await garage.enabled()).toBe(true);
 await expect(tools.calculate('energy',{outputWatts:1000,voltage:12.5,efficiencyPct:80,runHours:0.5})).resolves.toBeTruthy();
 const published=(await cms.getPublic('site')).settings;
 expect(published.features).toMatchObject({communityFollows:true,audioTools:true,publicEquipment:true,marketPilot:true,marketSandbox:false,wiki:true});
 expect(published.navigation).toEqual({items:[{id:'home',label:'Главная',path:'/',enabled:true,sortOrder:0}]});
 await cms.update({navigation:{items:[]}},'admin');
 expect(await siteFeatureEnabled(db,'marketPilot')).toBe(true);
 await cms.update({featureControls:{communityFollows:false,audioTools:false,marketPilot:false,sportShowcase:false,sportPosters:false}},'admin');
 expect(await garage.enabled()).toBe(false);
 expect((await cms.getPublic('site')).settings.features).toMatchObject({sportShowcase:false,sportPosters:false});
 await expect(tools.calculate('energy',{})).rejects.toThrow('Калькуляторы пока недоступны');
 expect(await siteFeatureEnabled(db,'publicEquipment')).toBe(true);
 expect(await siteFeatureEnabled(db,'marketPilot')).toBe(false);
 expect(db.auditLog.create).toHaveBeenCalledTimes(3);
});
