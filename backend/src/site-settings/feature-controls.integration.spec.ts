import {jest} from '@jest/globals';
import {SiteSettingsService} from './site-settings.service';
import {siteFeatureEnabled} from './feature-controls';
import {GarageJournalService} from '../garage-journal/garage-journal.service';
import {AudioToolsService} from '../audio-tools/audio-tools.service';
import {StudioApplicationsService} from './studio-applications.service';

const ownerLegal={legalApproved:true,legalVersion:'fixture-v1',documents:{photoProfileConsent:{url:'https://example.test/consent',targetId:'legal-document-photoProfileConsent-fixture'}}};
const publicOwner={isActive:true,participant:{id:'fixture-participant',firstName:'Иван',lastName:'Тестов',middleName:null,photoUrl:null,mergeAsSource:null,isPublic:true,publicationConsent:{identity:true},publicationConsentAt:new Date('2025-01-01'),publicationConsentVersion:'publication-vfixture-v1@legal-document-photoProfileConsent-fixture',publicationRestrictions:null}};
const ownerLock=async(strings:TemplateStringsArray)=>/FROM "User"|FROM "Participant"/.test(strings.join(''))?[{id:'fixture-owner'}]:[];


test('admin changes survive independent API reads without exposing sandbox or changing the menu',async()=>{
 let row:any={navigation:{items:[{id:'home',label:'Главная',path:'/',enabled:true,sortOrder:0}]}};
 const db:any={
  studioRegistry:{findMany:async()=>[],findUnique:async()=>null,count:async()=>0},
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
 let row:any={legal:ownerLegal,navigation:{},partners:[studio,draft,manual,partner,pausedProfile,unverifiedApplication,{id:'sponsor',tier:'GENERAL',isPublished:true}]};
 const db:any={
  studioRegistry:{findMany:async()=>[],findUnique:async()=>null,count:async()=>0},
  $executeRaw:jest.fn<any>().mockResolvedValue(0),
  $queryRaw:jest.fn<any>().mockResolvedValue([]),
  $transaction:async (run:any)=>run(db),
  siteSettings:{findUnique:async()=>row,upsert:async ({update}:any)=>(row={...row,...update})},
  user:{findUnique:async()=>publicOwner},
  studioApplication:{findMany:jest.fn<any>().mockImplementation(async({where}:any)=>where.id?.in?[{id:studio.id.slice(7),partnerId:studio.id,user:publicOwner}]:[{id:'app-pending'}]),create:jest.fn()},
  auditLog:{create:jest.fn<any>().mockResolvedValue({})},
 };
 const cms=new SiteSettingsService(db),applications=new StudioApplicationsService(db);
 const publicBefore=(await cms.getPublic('site')).settings;
 expect(publicBefore.features.usdPro).toBe(true);
 expect(publicBefore.partners.find((partner:any)=>partner.id===studio.id)?.studioProfile?.contactUrl).toContain('example.test');
 expect(publicBefore.partners.filter((partner:any)=>partner.tier==='STUDIO').map((partner:any)=>[partner.id,partner.studioPlacement]))
  .toEqual([[studio.id,'USD_PRO'],[manual.id,'PARTNERS'],[partner.id,'PARTNERS']]);
 expect(publicBefore.partners.find((entry:any)=>entry.id===manual.id)).not.toHaveProperty('studioProfile');
 publicOwner.participant.isPublic=false;
 try{const closed=(await cms.getPublic('site')).settings;expect(closed.partners.some((entry:any)=>entry.id===studio.id)).toBe(false);expect(closed.partners.some((entry:any)=>entry.id===manual.id)).toBe(true);}
 finally{publicOwner.participant.isPublic=true;}
 expect((await cms.getPublic('site')).settings.partners.some((entry:any)=>entry.id===studio.id)).toBe(true);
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

test('approval publishes only in USD Pro and grants editing exclusively to the accepted applicant',async()=>{
 const id='a0000000-0000-0000-0000-000000000001';
 const applicant={sub:'u1',role:'PARTICIPANT'} as any;
 const other={sub:'u2',role:'PARTICIPANT'} as any;
 let request:any={id,userId:applicant.sub,user:publicOwner,name:'Тестовая студия',state:'PENDING',nameKey:'тестовая студия@тюмень',
  description:'Тестовое описание',profile:{city:'Тюмень',services:['Установка'],contactUrl:'https://example.test/request'}};
 const findOwned=(where:any)=>request.userId===where.userId&&request.state===where.state&&request.partnerId&&
  (where.id===undefined||request.id===where.id)&&(typeof where.partnerId!=='string'||where.partnerId===request.partnerId);
 let row:any={legal:ownerLegal,navigation:{},partners:[]};
 const db:any={
  studioRegistry:{findMany:async()=>[],findUnique:async()=>null,count:async()=>0},
  $executeRaw:jest.fn<any>().mockResolvedValue(0),
  $queryRaw:jest.fn<any>().mockImplementation(ownerLock),
  user:{findUnique:async({where}:any)=>where.id===applicant.sub?publicOwner:null},
  $transaction:async (run:any)=>run(db),
  siteSettings:{findUnique:async()=>row,update:async ({data}:any)=>(row={...row,...data})},
  studioApplication:{findUnique:async()=>request,update:async ({data}:any)=>(request={...request,...data}),
   findMany:async ({where}:any)=>where.id?.in?where.id.in.includes(request.id)&&request.state==='ACCEPTED'?[request]:[]:findOwned(where)?[request]:[],findFirst:async ({where}:any)=>(where.userId===undefined?where.id===request.id&&where.partnerId===request.partnerId&&request.state==='ACCEPTED':findOwned(where))?request:null},
  auditLog:{create:jest.fn<any>().mockResolvedValue({})},
 };
 const cms=new SiteSettingsService(db),service=new StudioApplicationsService(db);
 const result=await service.decide({sub:'admin',role:'ADMIN'} as any,request.id,{action:'ACCEPT',reason:'Контакт проверен'});
 expect(result).toMatchObject({state:'ACCEPTED',partnerId:'studio-'+id});
 expect(row.partners).toMatchObject([{id:result.partnerId,isPublished:true,studioPlacement:'USD_PRO'}]);
 expect((await cms.getPublic('site')).settings.partners[0]).toMatchObject({id:result.partnerId,isPublished:true,studioPlacement:'USD_PRO'});
 await expect(service.cabinet(other)).resolves.toEqual({items:[],ownerPublicProfile:false});
 await expect(service.cabinet(applicant)).resolves.toMatchObject({items:[{id:result.partnerId,isPublished:true}]});
 const payload={description:'Новая студия',services:['Настройка'],works:[{title:'Пример',url:'https://example.test/work'}]};
 await expect(service.saveCabinet(other,result.partnerId,payload)).rejects.toThrow('Студия не найдена');
 await expect(service.saveCabinet(applicant,result.partnerId,{...payload,works:[{title:'Неверная ссылка',url:'javascript:void(0)'}]})).rejects.toThrow('HTTPS');
 await expect(service.saveCabinet(applicant,result.partnerId,payload)).resolves.toMatchObject({
  description:payload.description,profile:{services:payload.services,works:payload.works,contactUrl:request.profile.contactUrl}});
 row.partners[0].studioPlacement='BOTH';
 expect((await cms.getPublic('site')).settings.partners[0]).toMatchObject({studioPlacement:'USD_PRO',studioProfile:{works:payload.works}});
 row.partners[0].isPublished=false;
 await service.saveCabinet(applicant,result.partnerId,payload);
 expect((await cms.getPublic('site')).settings.partners).toHaveLength(0);
});
