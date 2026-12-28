import {jest} from '@jest/globals';
import {publicCommentUserWhere} from './comment-public-profile';

const document='legal-document-photoProfileConsent-fixture';
const current='publication-v2@'+document;

test('public discussion eligibility preserves same-document historical consent and rejects invalid candidates before pagination/counts',async()=>{
 const tx={$queryRaw:jest.fn<any>().mockResolvedValue([
  {version:current,restrictions:null},
  {version:'publication-v1@'+document,restrictions:'\u00a0',blankName:'\u00a0'},
  {version:'invalid@'+document,restrictions:null},
  {version:'publication-v1@wrong@'+document,restrictions:null},
  {version:'publication-v3@'+document,restrictions:'Требуется проверка'},
 ])};
 const where=await publicCommentUserWhere(tx as any,current);
 expect(where).toEqual({isActive:true,participant:{is:{isPublic:true,mergeAsSource:null,firstName:{notIn:['','\u00a0']},publicationConsentAt:{not:null},
  publicationConsentVersion:{in:[current,'publication-v1@'+document]},
  AND:[{OR:[{publicationRestrictions:null},{publicationRestrictions:{in:['\u00a0']}}]},{publicationConsent:{path:['identity'],equals:true}}]}}});
 expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
 expect(tx.$queryRaw.mock.calls[0][2]).toBe('^publication-v[^@]+@'+document+'$');
});

test('missing or malformed current publication document must see no users, without querying private rows',async()=>{
 const tx={$queryRaw:jest.fn<any>()};
 for(const version of [null,'','old@'+document,'publication-v@'+document])
  expect(await publicCommentUserWhere(tx as any,version)).toEqual({id:{in:[]}});
 expect(tx.$queryRaw).not.toHaveBeenCalled();
});
