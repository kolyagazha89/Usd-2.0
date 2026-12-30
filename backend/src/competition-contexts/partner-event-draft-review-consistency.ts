import {ConflictException} from '@nestjs/common';

/** Internal immutable receipt binding. A separate READ COMMITTED statement can
 * see a review of a later proposal revision than the selected proposal. Never
 * combine those snapshots or expose internal comparison fields to callers. */
export type ProposalReviewBinding={
 proposalId:string;ownerId:string;authorityOperationId:string;countryCode:string;seriesCode:string;seasonId:string;
 proposalRevision:string;proposalGeneration:number;proposalReceiptDigest:string;
};
export type ReviewableProposal={
 id:string;ownerId:string;authorityOperationId:string;countryCode:string;seriesCode:string;seasonId:string;
 revision:string;generation:number;receiptDigest:string;
};
export function requireMatchingPartnerProposalReview<T extends ProposalReviewBinding>(p:ReviewableProposal,r:T|null):T|null{
 if(r&&(r.proposalId!==p.id||r.ownerId!==p.ownerId||r.authorityOperationId!==p.authorityOperationId||
      r.countryCode!==p.countryCode||r.seriesCode!==p.seriesCode||r.seasonId!==p.seasonId||
      r.proposalRevision!==p.revision||r.proposalGeneration!==p.generation||r.proposalReceiptDigest!==p.receiptDigest))
  throw new ConflictException('Заявка или решение изменились. Обновите список.');
 return r;
}
