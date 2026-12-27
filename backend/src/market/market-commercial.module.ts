import {Module} from '@nestjs/common';
import {PrismaService} from '../prisma/prisma.service';
import {PrismaModule} from '../prisma/prisma.module';
import {MarketCommercialCdekService} from './delivery/commercial-cdek.service';
import {MarketCommercialCourierController,MARKET_COMMERCIAL_COURIER_OPERATOR,MARKET_COMMERCIAL_COURIER_RETURN,type MarketCommercialCourierReturnPort} from './market-commercial-courier.controller';
import {CommercialDeliveryDraftService} from './delivery/commercial-delivery-draft';
import {MarketCommercialCatalogController} from './market-commercial-catalog.controller';
import {MarketCommercialCatalogService} from './market-commercial-catalog.service';
import {MarketCommercialCheckoutController} from './market-commercial-checkout.controller';
import {MarketCommercialCheckoutService} from './market-commercial-checkout.service';
import {MarketCommercialBuyerService} from './market-commercial-buyer.service';
import {MarketAdminClassificationController} from './market-admin-classification.controller';
import {MarketAdminClassificationService} from './market-admin-classification.service';
import {MarketExternalFullRefundAdjudicationController} from './market-external-full-refund-adjudication.controller';
import {MarketExternalFullRefundAdjudicationService} from './market-external-full-refund-adjudication.service';
import {MarketCommercialReadinessController} from './market-commercial-readiness.controller';
import {MarketPartialIssuePlanController} from './market-partial-issue-plan.controller';
import {MarketCommercialPickupController} from './market-commercial-pickup.controller';
import {MarketCommercialOperatorController} from './market-commercial-operator.controller';
import {MarketCommercialOperatorActionService} from './market-commercial-operator-actions';
import {MarketCommercialRecoveryWorker} from './market-commercial-recovery-worker';
import {MarketCommercialOperatorService} from './market-commercial-operator.service';
import {MarketCommercialOrderService} from './market-commercial-order.service';
import {MarketCommercialLaunchAuthority} from './market-commercial-launch-authority';
import {createCommercialFiscalAdmissionPort} from './market-commercial-fiscal-admission';
import {MarketSkuFiscalService} from './market-sku-fiscal.service';
import {MarketCommercialRefundService} from './market-commercial-refund.service';
import {MarketCommercialFulfillmentService} from './market-commercial-fulfillment.service';

// Composition of real implementations, not synthetic routes. All new sales
// depend on explicit launch authority; history is independently gated, and
// provider I/O never runs at construction. No fallback to a test port.
@Module({
 imports:[PrismaModule],
 controllers:[MarketPartialIssuePlanController,MarketCommercialCheckoutController,MarketCommercialOperatorController,MarketCommercialCatalogController,MarketCommercialPickupController,MarketAdminClassificationController,MarketCommercialReadinessController,MarketCommercialCourierController,MarketExternalFullRefundAdjudicationController],
 providers:[MarketExternalFullRefundAdjudicationService,MarketAdminClassificationService,MarketCommercialBuyerService,MarketCommercialOperatorService,MarketSkuFiscalService,MarketCommercialFulfillmentService,MarketCommercialRefundService,
  {provide:CommercialDeliveryDraftService,inject:[PrismaService],useFactory:(db:PrismaService)=>new CommercialDeliveryDraftService(db)},
  {provide:MarketCommercialCdekService,inject:[PrismaService,CommercialDeliveryDraftService],useFactory:(db:PrismaService,drafts:CommercialDeliveryDraftService)=>new MarketCommercialCdekService(db,drafts)},
  {provide:MARKET_COMMERCIAL_COURIER_OPERATOR,useExisting:MarketCommercialCdekService},
  {provide:MARKET_COMMERCIAL_COURIER_RETURN,inject:[MarketCommercialRefundService,MarketCommercialCdekService],useFactory:(refunds:MarketCommercialRefundService,cdek:MarketCommercialCdekService):MarketCommercialCourierReturnPort=>(actor,id,input)=>refunds.intakeCourier(actor,id,input,cdek)},
  {provide:MarketCommercialLaunchAuthority,inject:[PrismaService],useFactory:(db:PrismaService)=>new MarketCommercialLaunchAuthority(db)},
  {provide:MarketCommercialCatalogService,inject:[PrismaService,MarketCommercialLaunchAuthority],useFactory:(db:PrismaService,authority:MarketCommercialLaunchAuthority)=>new MarketCommercialCatalogService(db,authority)},
  {provide:MarketCommercialOrderService,inject:[PrismaService,CommercialDeliveryDraftService],useFactory:(db:PrismaService,drafts:CommercialDeliveryDraftService)=>new MarketCommercialOrderService(db,drafts,createCommercialFiscalAdmissionPort())},
  {provide:MarketCommercialOperatorActionService,inject:[PrismaService,MarketCommercialOrderService,MarketCommercialFulfillmentService,MarketCommercialRefundService],
   useFactory:(db:PrismaService,orders:MarketCommercialOrderService,fulfillment:MarketCommercialFulfillmentService,refunds:MarketCommercialRefundService)=>new MarketCommercialOperatorActionService(db,orders,fulfillment,refunds)},
  {provide:MarketCommercialRecoveryWorker,inject:[PrismaService,MarketCommercialOrderService,MarketCommercialFulfillmentService,MarketCommercialRefundService,MarketCommercialCdekService],
   useFactory:(db:PrismaService,orders:MarketCommercialOrderService,fulfillment:MarketCommercialFulfillmentService,refunds:MarketCommercialRefundService,cdek:MarketCommercialCdekService)=>new MarketCommercialRecoveryWorker(db,orders,fulfillment,refunds,{carrier:cdek})},
  {provide:MarketCommercialCheckoutService,inject:[PrismaService,MarketCommercialOrderService,MarketCommercialBuyerService,CommercialDeliveryDraftService,MarketCommercialLaunchAuthority],
   useFactory:(db:PrismaService,orders:MarketCommercialOrderService,buyers:MarketCommercialBuyerService,drafts:CommercialDeliveryDraftService,authority:MarketCommercialLaunchAuthority)=>new MarketCommercialCheckoutService(db,orders,buyers,drafts,authority)},
 ],
 exports:[MarketCommercialOrderService,MarketCommercialBuyerService,MarketCommercialOperatorService,MarketCommercialFulfillmentService,MarketCommercialRefundService,MarketSkuFiscalService],
})
export class MarketCommercialModule{}
