import {describe,expect,it} from '@jest/globals';
import {requireMatchingPartnerProposalReview,type ProposalReviewBinding} from './partner-event-draft-review-consistency';

const p={id:'proposal',ownerId:'owner',authorityOperationId:'grant',countryCode:'BY',seriesCode:'USD_BY',seasonId:'season',revision:'old-revision',generation:1,receiptDigest:'old-digest'};
const receipt:ProposalReviewBinding={proposalId:p.id,ownerId:p.ownerId,authorityOperationId:p.authorityOperationId,countryCode:p.countryCode,seriesCode:p.seriesCode,seasonId:p.seasonId,proposalRevision:p.revision,proposalGeneration:p.generation,proposalReceiptDigest:p.receiptDigest};
describe('partner proposal and terminal review exact snapshot',()=>{
 it('passes pending and exact immutable terminal receipt',()=>{expect(requireMatchingPartnerProposalReview(p,null)).toBeNull();expect(requireMatchingPartnerProposalReview(p,receipt)).toBe(receipt);});
 it('never pairs a terminal receipt for a later or other proposal snapshot',()=>{
  for(const [key,value] of Object.entries(receipt)){
   const changed={...receipt,[key]:typeof value==='number'?value+1:value+'-changed'};
   expect(()=>requireMatchingPartnerProposalReview(p,changed)).toThrow('Заявка или решение изменились');
  }
  expect(()=>requireMatchingPartnerProposalReview(p,{...receipt,proposalRevision:'new-revision',proposalGeneration:2,proposalReceiptDigest:'new-digest'})).toThrow();
 });
});
