import {Module} from '@nestjs/common';
import {PrismaService} from '../prisma/prisma.service';
import {PrismaModule} from '../prisma/prisma.module';
import {CommercialDeliveryDraftService} from './delivery/commercial-delivery-draft';
import {MarketCommercialCatalogController} from './market-commercial-catalog.controller';
import {MarketCommercialCatalogService} from './market-commercial-catalog.service';
import {MarketCommercialCheckoutController} from './market-commercial-checkout.controller';
import {MarketCommercialCheckoutService} from './market-commercial-checkout.service';
import {MarketCommercialBuyerService} from './market-commercial-buyer.service';
import {MarketCommercialOperatorController} from './market-commercial-operator.controller';
import {MarketCommercialOperatorService} from './market-commercial-operator.service';
import {MarketCommercialOrderService} from './market-commercial-order.service';
import {MarketCommercialLaunchAuthority} from './market-commercial-launch-authority';
import {createCommercialFiscalAdmissionPort} from './market-commercial-fiscal-admission';
import {MarketSkuFiscalService} from './market-sku-fiscal.service';
import {MarketCommercialRefundService} from './market-commercial-refund.service';
import {MarketCommercialFulfillmentService} from './market-commercial-fulfillment.service';

// Composition of real implementations, not synthetic routes. Intentionally NOT imported
// by MarketModule/AppModule until real marking, fiscal/physical refund, delivery and
// operator acceptance are complete. No provider I/O on construction; explicit factories
// prevent Nest reflecting an interface as Object or falling back to a test port.
@Module({
 imports:[PrismaModule],
 controllers:[MarketCommercialCheckoutController,MarketCommercialOperatorController,MarketCommercialCatalogController],
 providers:[MarketCommercialBuyerService,MarketCommercialOperatorService,MarketSkuFiscalService,MarketCommercialFulfillmentService,MarketCommercialRefundService,
  {provide:CommercialDeliveryDraftService,inject:[PrismaService],useFactory:(db:PrismaService)=>new CommercialDeliveryDraftService(db)},
  {provide:MarketCommercialLaunchAuthority,inject:[PrismaService],useFactory:(db:PrismaService)=>new MarketCommercialLaunchAuthority(db)},
  {provide:MarketCommercialCatalogService,inject:[PrismaService,MarketCommercialLaunchAuthority],useFactory:(db:PrismaService,authority:MarketCommercialLaunchAuthority)=>new MarketCommercialCatalogService(db,authority)},
  {provide:MarketCommercialOrderService,inject:[PrismaService,CommercialDeliveryDraftService],useFactory:(db:PrismaService,drafts:CommercialDeliveryDraftService)=>new MarketCommercialOrderService(db,drafts,createCommercialFiscalAdmissionPort())},
  {provide:MarketCommercialCheckoutService,inject:[PrismaService,MarketCommercialOrderService,MarketCommercialBuyerService,CommercialDeliveryDraftService,MarketCommercialLaunchAuthority],
   useFactory:(db:PrismaService,orders:MarketCommercialOrderService,buyers:MarketCommercialBuyerService,drafts:CommercialDeliveryDraftService,authority:MarketCommercialLaunchAuthority)=>new MarketCommercialCheckoutService(db,orders,buyers,drafts,authority)},
 ],
 exports:[MarketCommercialOrderService,MarketCommercialBuyerService,MarketCommercialOperatorService,MarketCommercialFulfillmentService,MarketCommercialRefundService,MarketSkuFiscalService],
})
export class MarketCommercialModule{}
