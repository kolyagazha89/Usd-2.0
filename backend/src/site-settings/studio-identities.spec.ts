import {publicStudioOwner,studioApplicationSubmitter} from './studio-identities';
const version='publication-v2@legal-document-photoProfileConsent-owner';
const person={id:'participant-id',firstName:'Иван',lastName:'Тестов',middleName:null,photoUrl:'private-object-key',mergeAsSource:null,
 isPublic:true,publicationConsent:{identity:true,profilePhoto:true},publicationConsentAt:new Date(),publicationConsentVersion:version,publicationRestrictions:null};
const user={name:'Account label',email:'private@example.invalid',emailVerifiedAt:new Date(),isActive:true,participant:person};
describe('studio identity projections',()=>{
 it('exposes an allowlisted public profile and separate photo permission',()=>{
  expect(publicStudioOwner(user,version)).toEqual({participantId:'participant-id',name:'Тестов Иван',hasPhoto:true});
  expect(publicStudioOwner({...user,participant:{...person,publicationConsent:{identity:true}}},version)).toEqual({participantId:'participant-id',name:'Тестов Иван',hasPhoto:false});
 });
 it('fails closed on inactive, merged, closed, restricted or stale identities',()=>{
  expect(publicStudioOwner({...user,isActive:false},version)).toBeNull();
  expect(publicStudioOwner({...user,participant:null},version)).toBeNull();
  for(const patch of [{isPublic:false},{mergeAsSource:{targetId:'redirect'}},{publicationRestrictions:'closed'},{publicationConsentVersion:'publication-v1@legal-document-photoProfileConsent-other'},{publicationConsent:{profilePhoto:true}}])
   expect(publicStudioOwner({...user,participant:{...person,...patch}},version)).toBeNull();
  expect(publicStudioOwner(user,null)).toBeNull();
 });
 it('keeps real submitter separate, never guesses a linked participant or returns email if named',()=>{
  expect(studioApplicationSubmitter(user)).toEqual({name:'Тестов Иван',verifiedEmail:null,accountVerified:true,accountActive:true,participantId:'participant-id',hasPhoto:true});
  expect(studioApplicationSubmitter({...user,participant:null,name:null})).toMatchObject({name:null,verifiedEmail:'private@example.invalid',participantId:null,hasPhoto:false});
  expect(studioApplicationSubmitter({...user,participant:null,name:null,emailVerifiedAt:null})).toMatchObject({verifiedEmail:null,accountVerified:false});
  expect(studioApplicationSubmitter({...user,participant:{...person,mergeAsSource:{targetId:'redirect'}}})).toMatchObject({name:'Account label',participantId:null,hasPhoto:false});
 });
});
