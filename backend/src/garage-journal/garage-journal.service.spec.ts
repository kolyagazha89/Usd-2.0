import {jest} from '@jest/globals';
import {BadRequestException,ConflictException,ForbiddenException,NotFoundException} from '@nestjs/common';
import {GarageJournalService} from './garage-journal.service';

const doc='legal-document-photoProfileConsent-fixture';
const settings={legal:{legalApproved:true,legalVersion:'4',documents:{photoProfileConsent:{url:'https://test.invalid/consent',targetId:doc}}}};
const recorded='publication-v4@'+doc;
const actor={sub:'owner-user',role:'PARTICIPANT'} as const;
const moderator={sub:'admin-user',role:'ADMIN'} as const;
const car={isPublic:true,isActive:true,participantId:'owner-athlete',participant:{isPublic:true,publicationConsentAt:new Date(),publicationConsentVersion:recorded,
 publicationConsent:{identity:true,car:true},mergeAsSource:null}};
const pending={carId:'car',ownerParticipantId:'owner-athlete',status:'PUBLISHED',version:2,submittedPublicationVersion:recorded,car,body:'Текст',publishedAt:new Date()};

function fixture(){
 const tx={
  car:{findMany:jest.fn<any>().mockResolvedValue([]),findFirst:jest.fn<any>().mockResolvedValue(car),findUnique:jest.fn<any>().mockResolvedValue(car)},
  siteSettings:{findUnique:jest.fn<any>().mockResolvedValue(settings)},
  garageJournalEntry:{findFirst:jest.fn<any>().mockResolvedValue(pending),findUnique:jest.fn<any>().mockResolvedValue(pending),
   findMany:jest.fn<any>().mockResolvedValue([]),updateMany:jest.fn<any>().mockResolvedValue({count:1}),
   upsert:jest.fn<any>().mockResolvedValue({id:'journal',status:'DRAFT'}),findFirstOrThrow:jest.fn<any>().mockResolvedValue({id:'journal'}),
   findUniqueOrThrow:jest.fn<any>().mockResolvedValue({id:'journal'})},
  garageCarFollow:{findUnique:jest.fn<any>().mockResolvedValue(null),createMany:jest.fn<any>().mockResolvedValue({count:1}),deleteMany:jest.fn<any>().mockResolvedValue({count:1})},
  garageJournalRichDocument:{findUnique:jest.fn<any>().mockResolvedValue(null)},
  garageJournalPhotoUpload:{count:jest.fn<any>().mockResolvedValue(0)},
  auditLog:{create:jest.fn<any>().mockResolvedValue({id:'audit'})},
 };
 const db={...tx,$transaction:jest.fn<any>().mockImplementation(async (run:any)=>run(tx))};
 return {db,tx,service:new GarageJournalService(db as any)};
}

describe('garage journal access, moderation and publication',()=>{
 const oldFlag=process.env.USD_GARAGE_JOURNAL_ENABLED,oldLan=process.env.USD_VENUE_LAN_MODE;
 beforeEach(()=>{process.env.USD_GARAGE_JOURNAL_ENABLED='true';delete process.env.USD_VENUE_LAN_MODE;});
 afterEach(()=>{
  if(oldFlag===undefined)delete process.env.USD_GARAGE_JOURNAL_ENABLED;else process.env.USD_GARAGE_JOURNAL_ENABLED=oldFlag;
  if(oldLan===undefined)delete process.env.USD_VENUE_LAN_MODE;else process.env.USD_VENUE_LAN_MODE=oldLan;
 });
 const data={requestKey:'18b2f3cb-f7d8-466a-a3a6-d9960287a2c2',title:'Тестовая тема',body:'Запись о сборке'};

 it('does not access data when the feature is off or on a LAN server',async()=>{
  const {db,service}=fixture();
  delete process.env.USD_GARAGE_JOURNAL_ENABLED;
  await expect(service.published('car')).resolves.toMatchObject({enabled:false});
  process.env.USD_GARAGE_JOURNAL_ENABLED='true';process.env.USD_VENUE_LAN_MODE='true';
  await expect(service.create(actor,'car',data)).rejects.toBeInstanceOf(NotFoundException);
  expect(db.$transaction).not.toHaveBeenCalled();
 });
 it('reads one private draft by owner, car and article without depending on list pagination',async()=>{
  const {tx,service}=fixture();
  const draft={id:'older-entry',status:'DRAFT',version:7,blocks:[{kind:'image',assetId:'private-id',caption:'Подпись'}]};
  tx.garageJournalEntry.findFirst.mockResolvedValueOnce(draft);
  await expect(service.mineById(actor,'car','older-entry')).resolves.toEqual(draft);
  expect(tx.car.findFirst).toHaveBeenCalledWith({where:{
   id:'car',isActive:true,participant:{mergeAsSource:null,user:{id:'owner-user',isActive:true}},
  },select:{participantId:true}});
  expect(tx.garageJournalEntry.findFirst).toHaveBeenCalledWith({where:{
   id:'older-entry',carId:'car',ownerParticipantId:'owner-athlete',
  },select:expect.objectContaining({blocks:true,status:true,version:true})});
  tx.car.findFirst.mockResolvedValueOnce(null);
  await expect(service.mineById({sub:'other',role:'PARTICIPANT'},'car','older-entry')).rejects.toBeInstanceOf(NotFoundException);
  expect(tx.garageJournalEntry.findFirst).toHaveBeenCalledTimes(1);
  tx.garageJournalEntry.findFirst.mockResolvedValueOnce(null);
  await expect(service.mineById(actor,'another-car','older-entry')).rejects.toBeInstanceOf(NotFoundException);
  expect(tx.garageJournalEntry.findMany).not.toHaveBeenCalled();
  expect(tx.garageJournalEntry.updateMany).not.toHaveBeenCalled();
 });
 it('checks the actual car owner and writes only an idempotent draft',async()=>{
  const {tx,service}=fixture();
  await service.create(actor,'car',data);
  expect(tx.car.findFirst).toHaveBeenCalledWith(expect.objectContaining({where:{
   id:'car',isActive:true,participant:{mergeAsSource:null,user:{id:'owner-user',isActive:true}},
  }}));
  expect(tx.garageJournalEntry.upsert).toHaveBeenCalledWith(expect.objectContaining({
   where:{carId_ownerParticipantId_requestKey:{carId:'car',ownerParticipantId:'owner-athlete',requestKey:data.requestKey}},update:{},
  }));
  tx.car.findFirst.mockResolvedValueOnce(null);
  await expect(service.create({sub:'other',role:'PARTICIPANT'},'car',data)).rejects.toBeInstanceOf(NotFoundException);
  expect(tx.garageJournalEntry.upsert).toHaveBeenCalledTimes(1);
 });
 it('exposes only approved fields and rejects a private or closed car before reading entries',async()=>{
  const {tx,service}=fixture();
  await service.published('car');
  expect(tx.garageJournalEntry.findMany).toHaveBeenCalledWith(expect.objectContaining({
   where:{carId:'car',ownerParticipantId:'owner-athlete',status:'PUBLISHED',publishedAt:{not:null},submittedPublicationVersion:{endsWith:'@'+doc}},
   select:{id:true,title:true,body:true,blocks:true,publishedAt:true},
  }));
  tx.car.findUnique.mockResolvedValueOnce({...car,isPublic:false});
  await expect(service.published('car')).rejects.toBeInstanceOf(NotFoundException);
  expect(tx.garageJournalEntry.findMany).toHaveBeenCalledTimes(1);
 });
 it('lets the owner publish immediately and still rejects a private car and stale version',async()=>{
  const {tx,service}=fixture();
  tx.garageJournalEntry.findFirst.mockResolvedValue({...pending,status:'DRAFT',version:1,car:{...car,isPublic:false}});
  await expect(service.ownerAction(actor,'car','journal',{version:1,action:'PUBLISH'})).rejects.toBeInstanceOf(BadRequestException);
  tx.garageJournalEntry.findFirst.mockResolvedValue({...pending,status:'DRAFT',version:1,car});
  await expect(service.ownerAction(actor,'car','journal',{version:2,action:'PUBLISH'})).rejects.toBeInstanceOf(ConflictException);
  expect(tx.garageJournalEntry.updateMany).not.toHaveBeenCalled();
  await service.ownerAction(actor,'car','journal',{version:1,action:'PUBLISH'});
  expect(tx.garageJournalEntry.updateMany).toHaveBeenCalledWith(expect.objectContaining({
   where:expect.objectContaining({id:'journal',status:'DRAFT',version:1}),
   data:expect.objectContaining({status:'PUBLISHED',submittedPublicationVersion:recorded,publishedAt:expect.any(Date)}),
  }));
 });
 it('prepares an empty owner-only draft for uploads without creating example copy',async()=>{
  const {tx,service}=fixture();
  await expect(service.mine(actor,'car')).resolves.toMatchObject({canPrepareDraft:true,canSubmit:true});
  await service.create(actor,'car',{...data,body:''});
  expect(tx.garageJournalEntry.upsert).toHaveBeenCalledWith(expect.objectContaining({
   create:expect.objectContaining({carId:'car',ownerParticipantId:'owner-athlete',title:data.title,body:'',blocks:[]}),update:{},
  }));
  await expect(service.create(actor,'car',{...data,title:' ',body:''})).rejects.toBeInstanceOf(BadRequestException);
  expect(tx.garageJournalEntry.upsert).toHaveBeenCalledTimes(1);
 });
 it('never promotes an unfinished upload, empty body or invalid rich text via the legacy fallback',async()=>{
  const {tx,service}=fixture();
  for(const sample of [
   {body:'Черновик статьи',blocks:null},{body:'',blocks:[]},{body:'Старое описание',blocks:[]},
   {body:'\u200B\u200D',blocks:null},{body:'',blocks:[{kind:'paragraph',text:'\u200B'}]},
   {body:'Старое описание',blocks:[{kind:'image',assetId:'bad-reference'}]},
   {body:'Только заголовок',blocks:[{kind:'heading',text:'Только заголовок'}]},
  ]){
   tx.garageJournalEntry.findFirst.mockResolvedValueOnce({...pending,status:'DRAFT',version:1,...sample});
   await expect(service.ownerAction(actor,'car','journal',{version:1,action:'PUBLISH'})).rejects.toBeInstanceOf(BadRequestException);
  }
  expect(tx.garageJournalEntry.updateMany).not.toHaveBeenCalled();
  expect(tx.auditLog.create).not.toHaveBeenCalled();
  // Author-supplied text in an actual article is not a reserved phrase.
  tx.garageJournalEntry.findFirst.mockResolvedValueOnce({...pending,status:'DRAFT',blocks:[{kind:'paragraph',text:'Черновик статьи'}],body:'Черновик статьи'});
  await service.ownerAction(actor,'car','journal',{version:2,action:'PUBLISH'});
  expect(tx.garageJournalEntry.updateMany).toHaveBeenCalledTimes(1);
 });
 it('keeps the existing publication on rejected edits; only an explicit withdrawal takes it down',async()=>{
  const {tx,service}=fixture();
  const id='12345678-1000-4000-8000-0123456789ab';
  const edit={version:2,action:'EDIT',title:'Изменения'} as const;
  const image={kind:'image',assetId:'garage-journal-'+id+'-12345678-1000-4000-8000-0123456789ac',caption:'Фото',alt:'Короб'};
  await expect(service.ownerAction(actor,'car',id,{...edit,blocks:[]})).rejects.toThrow(/текст или фото/);
  await expect(service.ownerAction(actor,'car',id,{...edit,blocks:[image]})).rejects.toThrow(/загрузки/);
  tx.garageJournalPhotoUpload.count.mockResolvedValueOnce(1);
  await expect(service.ownerAction(actor,'car',id,{...edit,blocks:[image]})).rejects.toThrow(/фотографий/);
  expect(tx.garageJournalEntry.updateMany).not.toHaveBeenCalled();
  expect(tx.auditLog.create).not.toHaveBeenCalled();
  tx.garageJournalEntry.findFirst.mockResolvedValueOnce({...pending,car:{...car,participant:{...car.participant,publicationConsent:{identity:true,car:true,carPhoto:true}}}});
  tx.garageJournalPhotoUpload.count.mockResolvedValueOnce(1);
  await service.ownerAction(actor,'car',id,{...edit,blocks:[image]});
  expect(tx.garageJournalEntry.updateMany).toHaveBeenCalledWith(expect.objectContaining({
   data:expect.objectContaining({blocks:[image],status:'PUBLISHED',publishedAt:pending.publishedAt}),
  }));
 });
 it('admits only ADMIN takedowns, not approval of drafts',async()=>{
  const {tx,service}=fixture();
  await expect(service.moderate(actor,'journal',{version:2,action:'HIDE',reason:'Причина'})).rejects.toBeInstanceOf(ForbiddenException);
  await expect(service.moderate(moderator,'journal',{version:2,action:'HIDE'})).rejects.toBeInstanceOf(BadRequestException);
  expect(tx.garageJournalEntry.updateMany).not.toHaveBeenCalled();
  await service.moderate(moderator,'journal',{version:2,action:'HIDE',reason:'Уточните описание'});
  expect(tx.garageJournalEntry.updateMany).toHaveBeenCalledWith(expect.objectContaining({
   where:{id:'journal',version:2,status:'PUBLISHED'},data:expect.objectContaining({status:'DRAFT',publishedAt:null}),
  }));
 });
 it('lets the owner withdraw a published story and removes its exposure data',async()=>{
  const {tx,service}=fixture();
  await service.ownerAction(actor,'car','journal',{action:'WITHDRAW',version:2});
  expect(tx.garageJournalEntry.updateMany).toHaveBeenCalledWith(expect.objectContaining({
   data:expect.objectContaining({status:'DRAFT',publishedAt:null,submittedPublicationVersion:null}),
  }));
 });
 it('projects only visible feed cards, never exposes transferred cars or draft details',async()=>{
  const {tx,service}=fixture();
  tx.garageJournalEntry.findMany.mockResolvedValue([
   {...pending,id:'post',title:'История',body:'Абзац',car:{...car,id:'car',brand:'Lada',model:'Vesta'}},
   {...pending,id:'old-post',title:'Чужая история',ownerParticipantId:'other',car:{...car,id:'car',brand:'Lada',model:'Vesta'}},
  ]);
  const result=await service.feed();
  expect(result.items).toEqual([{id:'post',title:'История',publishedAt:pending.publishedAt,description:'Абзац',
   car:{id:'car',brand:'Lada',model:'Vesta'},cover:undefined}]);
 });

 it('uses the author’s later photo as the feed cover, but still honors photo consent',async()=>{
  const {tx,service}=fixture();
  const id='ed1882ca-fc8e-41eb-960a-2db582917f88';
  const picture={kind:'image',assetId:'garage-journal-'+id+'-5f5797cc-9b5b-44dd-9b0a-3cedee5496a0',alt:'Первое',caption:''};
  const cover={...picture,assetId:picture.assetId.slice(0,-1)+'1',alt:'Обложка',cover:true};
  const row={...pending,id,title:'История',blocks:[picture,cover],car:{...car,id:'car',brand:'Lada',model:'Vesta'}};
  const permitted={...row,car:{...row.car,participant:{...car.participant,publicationConsent:{identity:true,car:true,carPhoto:true}}}};
  tx.garageJournalEntry.findMany.mockResolvedValueOnce([permitted]).mockResolvedValueOnce([row]);
  expect((await service.feed()).items[0].cover).toEqual(cover);
  expect((await service.feed()).items[0].cover).toBeUndefined();
 });

 it('writes and removes a single car follow under the authenticated account',async()=>{
  const {tx,service}=fixture();
  const key={userId:actor.sub,carId:'car'};
  await expect(service.followState(actor,'car')).resolves.toEqual({following:false});
  await expect(service.followCar(actor,'car')).resolves.toEqual({following:true});
  await expect(service.followCar(actor,'car')).resolves.toEqual({following:true});
  expect(tx.garageCarFollow.createMany).toHaveBeenLastCalledWith({data:[key],skipDuplicates:true});
  await expect(service.unfollowCar(actor,'car')).resolves.toEqual({following:false});
  expect(tx.garageCarFollow.deleteMany).toHaveBeenCalledWith({where:key});
 });

 it('cannot subscribe to a hidden car or one without publication consent',async()=>{
  const {tx,service}=fixture();
  tx.car.findUnique.mockResolvedValueOnce({...car,isPublic:false}).mockResolvedValueOnce({...car,
   participant:{...car.participant,publicationConsent:{identity:true,car:false}},
  });
  await expect(service.followCar(actor,'car')).rejects.toBeInstanceOf(NotFoundException);
  await expect(service.followState(actor,'car')).rejects.toBeInstanceOf(NotFoundException);
  expect(tx.garageCarFollow.createMany).not.toHaveBeenCalled();
  expect(tx.garageCarFollow.findUnique).not.toHaveBeenCalled();
 });

 it('uses the same publication filter for the public and per-account feeds',async()=>{
  const {tx,service}=fixture();
  await service.feed();
  await service.followingFeed(actor);
  const [unfiltered,personal]=tx.garageJournalEntry.findMany.mock.calls.map(([arg]:any)=>arg.where);
  expect(personal).toEqual({...unfiltered,car:{...unfiltered.car,OR:[
    {garageFollowers:{some:{userId:actor.sub}}},{participant:{communityFollowers:{some:{userId:actor.sub}}}},
  ]}});
  expect(personal.status).toBe('PUBLISHED');
 });

 it('does not access follows in LAN mode',async()=>{
  const {db,service}=fixture();
  process.env.USD_VENUE_LAN_MODE='true';
  await expect(service.followCar(actor,'car')).rejects.toBeInstanceOf(NotFoundException);
  await expect(service.followingFeed(actor)).resolves.toMatchObject({enabled:false});
  expect(db.$transaction).not.toHaveBeenCalled();
 });

 it('lists only public followed cars for the authenticated account, including cars without articles',async()=>{
  const {tx,service}=fixture();
  tx.car.findMany.mockResolvedValue([
   {...car,id:'car',brand:'Lada',model:'Vesta',registrationNumber:'private'},
   {...car,id:'hidden-car',isPublic:false,brand:'Lada',model:'Hidden'},
  ]);
  const result=await service.followedCars(actor);
  expect(result.items).toEqual([{id:'car',brand:'Lada',model:'Vesta'}]);
  expect(tx.car.findMany).toHaveBeenCalledWith(expect.objectContaining({
   where:expect.objectContaining({garageFollowers:{some:{userId:actor.sub}},isPublic:true,isActive:true}),
  }));
 });

});
