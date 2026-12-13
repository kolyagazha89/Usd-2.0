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
const pending={carId:'car',ownerParticipantId:'owner-athlete',status:'PENDING',version:2,submittedPublicationVersion:recorded,car};

function fixture(){
 const tx={
  car:{findFirst:jest.fn<any>().mockResolvedValue(car),findUnique:jest.fn<any>().mockResolvedValue(car)},
  siteSettings:{findUnique:jest.fn<any>().mockResolvedValue(settings)},
  garageJournalEntry:{findFirst:jest.fn<any>().mockResolvedValue(pending),findUnique:jest.fn<any>().mockResolvedValue(pending),
   findMany:jest.fn<any>().mockResolvedValue([]),updateMany:jest.fn<any>().mockResolvedValue({count:1}),
   upsert:jest.fn<any>().mockResolvedValue({id:'journal',status:'DRAFT'}),findFirstOrThrow:jest.fn<any>().mockResolvedValue({id:'journal'}),
   findUniqueOrThrow:jest.fn<any>().mockResolvedValue({id:'journal'})},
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
   select:{id:true,title:true,body:true,publishedAt:true},
  }));
  tx.car.findUnique.mockResolvedValueOnce({...car,isPublic:false});
  await expect(service.published('car')).rejects.toBeInstanceOf(NotFoundException);
  expect(tx.garageJournalEntry.findMany).toHaveBeenCalledTimes(1);
 });
 it('blocks submission without an explicit decision and prevents stale saves',async()=>{
  const {tx,service}=fixture();
  tx.garageJournalEntry.findFirst.mockResolvedValue({...pending,status:'DRAFT',version:1});
  await expect(service.ownerAction(actor,'car','journal',{version:1,action:'SUBMIT'})).rejects.toBeInstanceOf(BadRequestException);
  await expect(service.ownerAction(actor,'car','journal',{version:2,action:'WITHDRAW'})).rejects.toBeInstanceOf(ConflictException);
  expect(tx.garageJournalEntry.updateMany).not.toHaveBeenCalled();
  await service.ownerAction(actor,'car','journal',{version:1,action:'SUBMIT',publicationConfirmed:true});
  expect(tx.garageJournalEntry.updateMany).toHaveBeenCalledWith(expect.objectContaining({
   where:expect.objectContaining({id:'journal',status:'DRAFT',version:1}),
   data:expect.objectContaining({status:'PENDING',submittedPublicationVersion:recorded,publishedAt:null}),
  }));
 });
 it('only lets an administrator review the submitted revision and rechecks consent',async()=>{
  const {tx,service}=fixture();
  await expect(service.moderate(actor,'journal',{version:2,action:'APPROVE'})).rejects.toBeInstanceOf(ForbiddenException);
  tx.garageJournalEntry.findUnique.mockResolvedValueOnce({...pending,submittedPublicationVersion:recorded+'-old'});
  await expect(service.moderate(moderator,'journal',{version:2,action:'APPROVE'})).rejects.toBeInstanceOf(ConflictException);
  expect(tx.garageJournalEntry.updateMany).not.toHaveBeenCalled();
  await service.moderate(moderator,'journal',{version:2,action:'APPROVE'});
  expect(tx.garageJournalEntry.updateMany).toHaveBeenCalledWith(expect.objectContaining({
   where:{id:'journal',version:2,status:'PENDING'},data:expect.objectContaining({status:'PUBLISHED'}),
  }));
 });
 it('withdraws or edits published content without keeping public status or old consent',async()=>{
  const {tx,service}=fixture();
  tx.garageJournalEntry.findFirst.mockResolvedValue({...pending,status:'PUBLISHED'});
  await service.ownerAction(actor,'car','journal',{action:'EDIT',version:2,title:'Правка',body:'Новый текст.'});
  expect(tx.garageJournalEntry.updateMany).toHaveBeenCalledWith(expect.objectContaining({
   data:expect.objectContaining({status:'DRAFT',publishedAt:null,submittedPublicationVersion:null}),
  }));
 });
});
