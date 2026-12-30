import type {Prisma} from '../generated/prisma/client';

/** Shared existing admission/financial/history protection for stage mutations. */
export async function hasStageHostHistory(tx:Prisma.TransactionClient,stageId:string){
 const history=await tx.stage.findUnique({where:{id:stageId},select:{_count:{select:{registrations:true,registrationNumbers:true,participantInspections:true,records:true,imports:true,disqualifications:true,entryFeeParticipationCycles:true,entryFeeTariffVersions:true,entryFeeTariffCurrents:true,entryFeeTariffOperations:true,venueSyncAuthorizations:true,marketOfflineBatches:true}}}});
 const [sandboxOrders,commercialOrders,pickupProofs,sandboxCheckouts,commercialProofs,issueGrants]=await Promise.all([
  tx.marketOrder.count({where:{receivingStageId:stageId}}),tx.marketCommercialOrder.count({where:{stageId}}),tx.marketEventPickupProof.count({where:{stageId}}),
  // The simulator may choose EVENT after a warehouse-only reservation;
  // checkout.eventId and both kinds of proof/grant have independent links.
  tx.marketSandboxCheckout.count({where:{eventId:stageId}}),tx.marketCommercialPickupProof.count({where:{stageId}}),tx.marketIssueGrant.count({where:{method:'EVENT',eventRef:stageId}}),
 ]);
 return !history||Object.values(history._count).some(value=>value!==0)||[sandboxOrders,commercialOrders,pickupProofs,sandboxCheckouts,commercialProofs,issueGrants].some(value=>value!==0);
}
