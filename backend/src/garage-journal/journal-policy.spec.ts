import {canPublishGarageJournal, journalTransition, normalizeJournalText} from './journal-policy';

const version='publication-v6@legal-document-photoProfileConsent-fixture';
const owner={isPublic:true,publicationConsentAt:new Date(),publicationConsentVersion:version,
 publicationConsent:{identity:true,car:true},publicationRestrictions:null,mergeAsSource:null};
const car={isPublic:true,isActive:true,participant:owner};

describe('garage journal policy',()=>{
 it('requires active/public car and explicit current owner publication permissions',()=>{
  expect(canPublishGarageJournal(car,version)).toBe(true);
  for(const candidate of [
   {...car,isPublic:false},{...car,isActive:false},
   {...car,participant:{...owner,isPublic:false}},
   {...car,participant:{...owner,publicationConsent:{identity:true,car:false}}},
   {...car,participant:{...owner,publicationRestrictions:'restricted'}},
   {...car,participant:{...owner,mergeAsSource:{targetId:'other'}}},
  ]) expect(canPublishGarageJournal(candidate,version)).toBe(false);
  expect(canPublishGarageJournal(car,null)).toBe(false);
  expect(canPublishGarageJournal(car,'publication-v7@legal-document-photoProfileConsent-replaced')).toBe(false);
 });
 it('lets an owner publish directly and limits moderation to taking a published post down',()=>{
  expect(journalTransition('DRAFT','owner','PUBLISH')).toBe('PUBLISHED');
  expect(journalTransition('PUBLISHED','owner','EDIT')).toBe('PUBLISHED');
  expect(journalTransition('PUBLISHED','owner','WITHDRAW')).toBe('DRAFT');
  expect(journalTransition('PUBLISHED','moderator','HIDE')).toBe('DRAFT');
  expect(journalTransition('DRAFT','moderator','PUBLISH')).toBeNull();
  expect(journalTransition('PENDING','owner','PUBLISH')).toBe('PUBLISHED');
 });
 it('bounds and normalizes plain authored text server-side',()=>{
  expect(normalizeJournalText('  Новый короб  ','  Замер\r\nСборка  ')).toEqual({title:'Новый короб',body:'Замер\nСборка'});
  expect(()=>normalizeJournalText(' ','описание')).toThrow();
  expect(()=>normalizeJournalText('x'.repeat(121),'описание')).toThrow();
  expect(()=>normalizeJournalText('Тема','x'.repeat(4001))).toThrow();
  expect(()=>normalizeJournalText('Тема','NUL\0')).toThrow();
 });
});
