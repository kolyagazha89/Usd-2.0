import {jest} from '@jest/globals';
import {projectPublicOwnedStudios,publicOwnedStudios} from './public-studio-ownership';

const id=(n:number)=>'studio-a0000000-0000-4000-8000-'+String(n).padStart(12,'0');
const row=(n:number,patch:Record<string,unknown>={})=>({
 studioId:id(n),unambiguous:true,publicMeta:{id:id(n),name:'Студия '+n,tier:'STUDIO',isActive:true,isPublished:true,
  studioProfile:{city:'Тюмень',services:['DSP'],verifiedOn:'2025-01-01',contactUrl:'https://example.test/contact',
   secret:'never return'},...patch},
}) as any;
const legal={legalApproved:true,legalVersion:'1',documents:{photoProfileConsent:{targetId:'legal-document-photoProfileConsent-current',url:'https://example.test/policy'}}};
const publicPerson={isPublic:true,publicationConsent:{identity:true},publicationConsentAt:new Date(),
 publicationConsentVersion:'publication-v1@legal-document-photoProfileConsent-current',mergeAsSource:null};

describe('public approved studio owner badge',()=>{
 it('exposes only the published studio identity, supporting multiple studios',()=>{
  expect(projectPublicOwnedStudios([row(1),row(2)])).toEqual([{id:id(1),name:'Студия 1'},{id:id(2),name:'Студия 2'}]);
 });
 it('fails closed on hidden, inactive, unpublished, unverified, mismatched and ambiguous entries',()=>{
  expect(projectPublicOwnedStudios([
   row(1,{hiddenByOwner:true}),row(2,{isActive:false}),row(3,{isPublished:false}),
   row(4,{studioProfile:{}}),row(5,{id:id(1)}),row(6),row(6),
   {...row(7),unambiguous:false},row(8,{tier:'GENERAL'}),
  ])).toEqual([]);
 });
 it('skips the studio source if profile consent is missing or the feature is disabled',async()=>{
  const tx={siteSettings:{findUnique:jest.fn<()=>Promise<any>>().mockResolvedValue({legal,navigation:{featureControls:{usdPro:false}}})},
   participant:{findUnique:jest.fn<()=>Promise<any>>().mockResolvedValue(publicPerson)},
   $queryRaw:jest.fn<()=>Promise<any>>().mockResolvedValue([row(1)])};
  const db={$transaction:async(fn:any,options:any)=>{expect(options.isolationLevel).toBe('RepeatableRead');return fn(tx)}};
  await expect(publicOwnedStudios(db as any,'person')).resolves.toEqual([]);
  tx.siteSettings.findUnique.mockResolvedValue({legal,navigation:{featureControls:{usdPro:true}}});
  for(const person of [{...publicPerson,isPublic:false},{...publicPerson,publicationConsent:null},
    {...publicPerson,mergeAsSource:{targetId:'merged'}},null]){
   tx.participant.findUnique.mockResolvedValue(person);
   await expect(publicOwnedStudios(db as any,'person')).resolves.toEqual([]);
  }
  expect(tx.$queryRaw).not.toHaveBeenCalled();
  tx.participant.findUnique.mockResolvedValue(publicPerson);
  await expect(publicOwnedStudios(db as any,'person')).resolves.toEqual([{id:id(1),name:'Студия 1'}]);
  const query=(tx.$queryRaw.mock.calls as any)[0][0];
  const sql=query.sql;
  expect(query.values).toContain('person');
  expect(query.values).toContain('legal-document-photoProfileConsent-current');
  expect(sql).toContain('owner."participantId"=');
  expect(sql).toContain('owner."isActive"');
  expect(sql).toContain("app.state='ACCEPTED'");
  expect(sql).toContain("app.\"partnerId\"='studio-'||app.id");
  expect(sql).toContain('"StudioCatalogueReadSource"');
  expect(sql).toContain('person."isPublic"=true');
  expect(sql).toContain("person.\"publicationConsent\"->'identity'='true'::jsonb");
 });
});
