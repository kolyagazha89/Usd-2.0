import {communityAthleteWhere,communityGarageFollowing} from './community-follow-policy';

test('private or merged athletes cannot be followed and current identity consent is mandatory',()=>{
 const where=communityAthleteWhere('@legal-document-photoProfileConsent-2');
 expect(where).toMatchObject({isPublic:true,mergeAsSource:null,publicationConsentAt:{not:null},
  publicationConsentVersion:{endsWith:'@legal-document-photoProfileConsent-2'}});
 expect(where.AND).toContainEqual({publicationConsent:{path:['identity'],equals:true}});
});
test('subscription feed uses one OR across exact user car and athlete IDs, and current team membership only in full mode',()=>{
 expect(communityGarageFollowing('u',false).OR).toHaveLength(2);
 expect(communityGarageFollowing('u',true).OR).toContainEqual({participant:{teamMembership:{
  status:'APPROVED',team:{isActive:true,communityFollowers:{some:{userId:'u'}}},
 }}});
});
