import {jest} from '@jest/globals';
import {ConflictException,NotFoundException} from '@nestjs/common';
import {GarageJournalService} from './garage-journal.service';
import {journalLegacyHash} from './journal-rich-storage';

const actor={sub:'test-owner',role:'PARTICIPANT'} as const;
const legalDocument='legal-document-photoProfileConsent-fixture';
const consent='publication-v4@'+legalDocument;
const flags={featureControls:{communityFollows:true,garageArticleEditorV2:true}};
const legal={legalApproved:true,legalVersion:'4',documents:{photoProfileConsent:{url:'https://test.invalid/consent',targetId:legalDocument}}};
const ownerCar={id:'fixture-car',isActive:true,isPublic:true,participantId:'fixture-athlete',participant:{isPublic:true,
 publicationConsentAt:new Date(),publicationConsentVersion:consent,publicationConsent:{identity:true,car:true,carPhoto:true}}};
const article={id:'fixture-article',title:'Прежняя статья',body:'Старый текст',blocks:[{kind:'paragraph',text:'Старый текст'}],
 ownerParticipantId:'fixture-athlete',car:ownerCar,version:4,status:'PUBLISHED',publishedAt:new Date('2026-01-01'),reviewReason:null};
const newBlock={kind:'paragraph',text:'Новый абзац',runs:[{text:'Новый ',bold:true},{text:'абзац'}]};
const req={format:2 as const,legacyVersion:4,draftRevision:0,title:'После замеров',blocks:[newBlock]};
const publish={format:2 as const,legacyVersion:4,draftRevision:1,requestKey:'ed1882ca-fc8e-41eb-960a-2db582917f88'};
const save={draft:{format:2,blocks:[newBlock]},draftTitle:req.title,draftRevision:1,legacyVersion:4,draftLegacyHash:journalLegacyHash(article),published:null,publishedLegacyHash:null,publicationRequestKey:null};
const fixture=()=>{
 const tx={
  siteSettings:{findUnique:jest.fn<any>().mockResolvedValue({navigation:flags,legal})},
  car:{findUnique:jest.fn<any>().mockResolvedValue(ownerCar),findFirst:jest.fn<any>().mockResolvedValue(ownerCar)},
  garageJournalEntry:{findFirst:jest.fn<any>().mockResolvedValue(article),findMany:jest.fn<any>().mockResolvedValue([article]),
   updateMany:jest.fn<any>().mockResolvedValue({count:1})},
  garageJournalRichDocument:{findUnique:jest.fn<any>().mockResolvedValue(null),
   create:jest.fn<any>().mockResolvedValue(save),updateMany:jest.fn<any>().mockResolvedValue({count:1})},
  garageJournalPhotoUpload:{count:jest.fn<any>().mockResolvedValue(0)},
  auditLog:{create:jest.fn<any>().mockResolvedValue({})},
 };
 const db={...tx,$transaction:jest.fn<any>().mockImplementation(async fn=>fn(tx))};
 return {tx,service:new GarageJournalService(db as any)};
};

test('saves a v2 private revision and leaves the published row and audits untouched',async()=>{
 const {tx,service}=fixture();
 expect(await service.saveRichDraft(actor,'fixture-car',article.id,req)).toMatchObject({draftRevision:1,legacyVersion:4});
 expect(tx.garageJournalEntry.findFirst).toHaveBeenCalledWith(expect.objectContaining({where:expect.objectContaining({
  car:expect.objectContaining({participant:expect.objectContaining({user:{id:actor.sub,isActive:true}})}),
 })}));
 expect(tx.garageJournalRichDocument.create).toHaveBeenCalledWith({data:expect.objectContaining({
  entryId:article.id,draft:save.draft,draftLegacyHash:save.draftLegacyHash,
 })});
 expect(tx.garageJournalEntry.updateMany).not.toHaveBeenCalled();
 expect(tx.auditLog.create).not.toHaveBeenCalled();
 tx.garageJournalRichDocument.findUnique.mockResolvedValue(save);
 const reader=await service.published('fixture-car',undefined,article.id,true);
 expect(reader.items?.[0]).toMatchObject({title:article.title,blocks:article.blocks});
});

test('rejects stale authors, including legacy data changed without incrementing version',async()=>{
 const {tx,service}=fixture();
 tx.garageJournalRichDocument.findUnique.mockResolvedValue({...save,draftLegacyHash:'stale hash'});
 await expect(service.saveRichDraft(actor,'fixture-car',article.id,{...req,draftRevision:1})).rejects.toBeInstanceOf(ConflictException);
 await expect(service.ownerAction(actor,'fixture-car',article.id,{action:'EDIT',version:4,title:'Прежняя статья',body:'Чужая старая вкладка'}))
   .rejects.toBeInstanceOf(ConflictException);
 expect(tx.garageJournalRichDocument.updateMany).not.toHaveBeenCalled();
 expect(tx.garageJournalEntry.updateMany).not.toHaveBeenCalled();
});

test('only explicit publication advances the legacy projection, adds one audit and idempotently returns receipt',async()=>{
 const {tx,service}=fixture();
 tx.garageJournalRichDocument.findUnique.mockResolvedValue(save);
 const receipt=await service.publishRichDraft(actor,'fixture-car',article.id,publish);
 expect(receipt).toMatchObject({legacyVersion:5,published:true});
 const plain=[{kind:'paragraph',text:'Новый абзац'}];
 expect(tx.garageJournalEntry.updateMany).toHaveBeenCalledWith(expect.objectContaining({data:expect.objectContaining({
  blocks:plain,title:req.title,status:'PUBLISHED',publishedAt:article.publishedAt,submittedAt:article.publishedAt,
 })}));
 const published={...article,version:5,title:req.title,body:'Новый абзац',blocks:plain};
 const sidecar={...save,draft:null,draftLegacyHash:null,published:save.draft,
  legacyVersion:5,publishedLegacyHash:journalLegacyHash(published),publicationRequestKey:publish.requestKey};
 tx.garageJournalEntry.findFirst.mockResolvedValue(published);tx.garageJournalEntry.findMany.mockResolvedValue([published]);
 tx.garageJournalRichDocument.findUnique.mockResolvedValue(sidecar);
 expect(await service.publishRichDraft(actor,'fixture-car',article.id,publish)).toEqual(receipt);
 expect(tx.garageJournalEntry.updateMany).toHaveBeenCalledTimes(1);
 expect(tx.auditLog.create).toHaveBeenCalledTimes(1);
 expect((await service.published('fixture-car',undefined,article.id,true)).items?.[0]).toMatchObject({articleFormat:2,blocks:[newBlock]});
 expect((await service.published('fixture-car',undefined,article.id)).items?.[0]).toMatchObject({blocks:plain});
});

test('owner authorization and feature toggle take precedence over access to sidecar',async()=>{
 const {tx,service}=fixture();
 tx.garageJournalEntry.findFirst.mockResolvedValue(null);
 await expect(service.richDraft(actor,'wrong-car',article.id)).rejects.toBeInstanceOf(NotFoundException);
 tx.siteSettings.findUnique.mockResolvedValue({navigation:{featureControls:{communityFollows:true,garageArticleEditorV2:false}},legal});
 await expect(service.saveRichDraft(actor,'fixture-car',article.id,req)).rejects.toBeInstanceOf(NotFoundException);
 expect(tx.garageJournalRichDocument.findUnique).not.toHaveBeenCalled();
});
