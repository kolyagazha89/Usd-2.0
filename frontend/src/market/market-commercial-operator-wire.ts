// Browser's wire view of the commercial order projection. The frontend is a
// standalone image: do not import server sources, even as TypeScript types.
// Compatibility with the server is checked by check-market-commercial-operator-wire.mts.
export type CommercialLabel={code:string;label:string};
export type CommercialOperatorOrderRow={
 orderRef:string;shortRef:string;order:CommercialLabel;
 payment:CommercialLabel&{dispatch:CommercialLabel|null;outcome:CommercialLabel|null;providerReferencePresent:boolean;observedAt:string|null;claimedAt:string|null;notSentAt:string|null;reviewAt:string|null;reviewRequired:boolean;review:CommercialLabel|null};
 fiscal:CommercialLabel&{prepayment:CommercialLabel&{registeredAt:string|null;checkedAt:string|null};settlement:CommercialLabel&{registeredAt:string|null;review:CommercialLabel|null;unboundReceiptObserved:boolean}};
 stock:CommercialLabel&{orderedUnits:number;reservedUnits:number|null;releasedUnits:number|null;issuedUnits:number|null;carrierTransferredUnits?:number|null};
 warehouse:{id:string;label:string};receiving:CommercialLabel&{locationLabel:string;stageId:string|null};
 amounts:{currency:string;goodsMinor:number;feeMinor:number;totalMinor:number};
 createdAt:string;reservedUntil:string;paidAt:string|null;closedAt:string|null;lineCount:number;reconciliation:CommercialLabel[];
 fulfillment:CommercialLabel&{assembledAt:string|null;issuedAt:string|null};
 refund:CommercialLabel&{confirmedMinor:number|null;requestedMinor:number;reviewRequired:boolean;requiresDisposition:boolean;physical:{quarantinedUnits:number|null;restockedUnits:number|null;scrappedUnits:number|null}};
};
export type CommercialOperatorOrderDetail=CommercialOperatorOrderRow&{
 refundItems:{sequence:number;kind:string;amountMinor:number;quantity:number;state:CommercialLabel;createdAt:string|null;observedAt:string|null;fiscalRegisteredAt:string|null;proofKind?:'EXTERNAL'|'NATIVE'|null;review:CommercialLabel|null}[];
 lines:{skuCode:string;title:string;variant:string;color:string|null;size:string|null;priceMinor:number;quantity:number;subtotalMinor:number}[];
};
