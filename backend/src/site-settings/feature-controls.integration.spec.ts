import {jest} from '@jest/globals';
import {SiteSettingsService} from './site-settings.service';
import {siteFeatureEnabled} from './feature-controls';
import {GarageJournalService} from '../garage-journal/garage-journal.service';
import {AudioToolsService} from '../audio-tools/audio-tools.service';
import {StudioApplicationsService} from './studio-applications.service';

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
 expect(published.features.automaticSeasonChampions).toBe(false);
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

test('pausing USD Pro removes public studio data, stops new applications and retains editorial work',async()=>{
 const studioProfile={city:'Тюмень',verifiedOn:'2025-12-11',services:['Настройка'],contactUrl:'https://example.test/studio'};
 const studio={id:'studio-7258f712-0053-4264-bcd4-f8a38afe368a',name:'Тестовая студия',tier:'STUDIO',isActive:true,isPublished:true,studioProfile};
 const draft={...studio,id:'fixture-draft',name:'Черновик',isPublished:false};
 const manual={...studio,id:'legacy-studio'}; // Previous PartnerShowcase rendered manual profiles too.
 const partner={id:'local-partner-studio',name:'Партнёр',tier:'STUDIO'};
 const pausedProfile={...manual,id:'off-profile',isActive:false};
 const unverifiedApplication={...studio,id:'studio-cbd0a439-1725-46e3-a6d7-cd39c021f09c',studioProfile:null};
 let row:any={navigation:{},partners:[studio,draft,manual,partner,pausedProfile,unverifiedApplication,{id:'sponsor',tier:'GENERAL',isPublished:true}]};
 const db:any={
  $executeRaw:jest.fn<any>().mockResolvedValue(0),
  $queryRaw:jest.fn<any>().mockResolvedValue([]),
  $transaction:async (run:any)=>run(db),
  siteSettings:{findUnique:async()=>row,upsert:async ({update}:any)=>(row={...row,...update})},
  studioApplication:{findMany:jest.fn<any>().mockResolvedValue([{id:'app-pending'}]),create:jest.fn()},
  auditLog:{create:jest.fn<any>().mockResolvedValue({})},
 };
 const cms=new SiteSettingsService(db),applications=new StudioApplicationsService(db);
 const publicBefore=(await cms.getPublic('site')).settings;
 expect(publicBefore.features.usdPro).toBe(true);
 expect(publicBefore.partners.find((partner:any)=>partner.id===studio.id)?.studioProfile?.contactUrl).toContain('example.test');
 expect(publicBefore.partners.filter((partner:any)=>partner.tier==='STUDIO').map((partner:any)=>[partner.id,partner.studioPlacement]))
  .toEqual([[studio.id,'USD_PRO'],[manual.id,'BOTH'],[partner.id,'PARTNERS']]);
 await cms.update({featureControls:{usdPro:false}},'admin');
 const paused=(await cms.getPublic('site')).settings;
 expect(paused.features.usdPro).toBe(false);
 expect(paused.partners.map((partner:any)=>partner.id)).toEqual([manual.id,partner.id,'sponsor']);
 expect(paused.partners[0]).toHaveProperty('studioPlacement','PARTNERS');
 expect(paused.partners[0]).not.toHaveProperty('studioProfile');
 const applicant={sub:'u1',role:'PARTICIPANT'} as any;
 const editor={sub:'admin',role:'ADMIN'} as any;
 await expect(applications.submit(applicant,{name:'Тестовая студия',city:'Тюмень',services:['Настройка'],
  contactUrl:'https://example.test/studio',acknowledged:true})).rejects.toThrow('Приём заявок');
 expect(db.studioApplication.create).not.toHaveBeenCalled();
 await expect(applications.queue(editor)).resolves.toMatchObject({items:[{id:'app-pending'}]});
 await expect(applications.mine(applicant)).resolves.toMatchObject({items:[{id:'app-pending'}]});
 await cms.update({featureControls:{usdPro:true}},'admin');
 const reopened=(await cms.getPublic('site')).settings;
 expect(reopened.partners.some((partner:any)=>partner.id===studio.id)).toBe(true);
 expect(row.partners).toContainEqual(draft);
 expect(row.partners).toContainEqual(manual);
});

test('approving a studio application writes a draft that is not public until editorial publication',async()=>{
 const request={id:'fixture-application',name:'Тестовая студия',state:'PENDING',nameKey:'тестовая студия@тюмень',
  description:'Тестовое описание',profile:{city:'Тюмень',services:['Установка'],contactUrl:'https://example.test/request'}};
 let row:any={navigation:{},partners:[]};
 const db:any={
  $executeRaw:jest.fn<any>().mockResolvedValue(0),
  $queryRaw:jest.fn<any>().mockResolvedValue([]),
  $transaction:async (run:any)=>run(db),
  siteSettings:{findUnique:async()=>row,update:async ({data}:any)=>(row={...row,...data}),
   upsert:async ({update}:any)=>(row={...row,...update})},
  studioApplication:{findUnique:async()=>request,update:async ({data}:any)=>({...request,...data})},
  auditLog:{create:jest.fn<any>().mockResolvedValue({})},
 };
 const cms=new SiteSettingsService(db),service=new StudioApplicationsService(db);
 const result=await service.decide({sub:'admin',role:'ADMIN'} as any,request.id,{action:'ACCEPT',reason:'Контакт проверен'});
 expect(result).toMatchObject({state:'ACCEPTED',partnerId:'studio-fixture-application'});
 expect(row.partners).toMatchObject([{id:result.partnerId,isPublished:false,studioPlacement:'USD_PRO',website:request.profile.contactUrl}]);
 expect((await cms.getPublic('site')).settings.partners).toHaveLength(0);
 await cms.update({_partnersRevision:(await cms.getAdmin()).settings._partnersRevision,
  partners:row.partners.map((studio:any)=>({...studio,isPublished:true}))},'admin');
 expect((await cms.getPublic('site')).settings.partners[0]).toMatchObject({id:result.partnerId,isPublished:true,studioPlacement:'USD_PRO',
  studioProfile:{contactUrl:request.profile.contactUrl}});
 const savePlacement=async (studioPlacement:string)=>cms.update({
  _partnersRevision:(await cms.getAdmin()).settings._partnersRevision,
  partners:row.partners.map((studio:any)=>({...studio,studioPlacement})),
 },'admin');
 await expect(savePlacement('UNKNOWN')).rejects.toThrow('где показывать');
 await savePlacement('BOTH');
 expect((await cms.getPublic('site')).settings.partners[0]).toMatchObject({studioPlacement:'BOTH',studioProfile:{contactUrl:request.profile.contactUrl}});
 await savePlacement('PARTNERS');
 expect((await cms.getPublic('site')).settings.partners[0]).not.toHaveProperty('studioProfile');
 expect(row.partners[0].studioProfile.contactUrl).toBe(request.profile.contactUrl);
});
