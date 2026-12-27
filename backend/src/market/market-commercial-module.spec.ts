import {Test} from '@nestjs/testing';
import {PrismaService} from '../prisma/prisma.service';
import {MarketCommercialModule} from './market-commercial.module';
import {MarketCommercialCatalogController} from './market-commercial-catalog.controller';
import {MarketCommercialCheckoutController} from './market-commercial-checkout.controller';
import {MarketCommercialOperatorActionService} from './market-commercial-operator-actions';
import {MarketCommercialRecoveryWorker} from './market-commercial-recovery-worker';
import {MarketCommercialCourierController} from './market-commercial-courier.controller';
import {MarketExternalFullRefundAdjudicationController} from './market-external-full-refund-adjudication.controller';
import {MarketCommercialReadinessController} from './market-commercial-readiness.controller';
import {MarketAdminClassificationController} from './market-admin-classification.controller';
import {MarketCommercialPickupController} from './market-commercial-pickup.controller';
import {MarketCommercialOperatorController} from './market-commercial-operator.controller';
import {MarketCommercialRefundService} from './market-commercial-refund.service';
import {MarketCommercialFulfillmentService} from './market-commercial-fulfillment.service';
import {MarketCommercialOrderService} from './market-commercial-order.service';
import {MarketCommercialCheckoutService} from './market-commercial-checkout.service';
import {MarketCommercialLaunchAuthority} from './market-commercial-launch-authority';

test('real checkout DI composes explicitly without any provider network or automatic enablement',async()=>{
 const module=await Test.createTestingModule({imports:[MarketCommercialModule]}).overrideProvider(PrismaService).useValue({}).compile();
 try{
  expect(module.get(MarketCommercialCheckoutController)).toBeInstanceOf(MarketCommercialCheckoutController);
  expect(module.get(MarketCommercialCatalogController)).toBeInstanceOf(MarketCommercialCatalogController);
  expect(module.get(MarketCommercialOperatorController)).toBeInstanceOf(MarketCommercialOperatorController);
  expect(module.get(MarketCommercialPickupController)).toBeInstanceOf(MarketCommercialPickupController);
  expect(module.get(MarketAdminClassificationController)).toBeInstanceOf(MarketAdminClassificationController);
  expect(module.get(MarketCommercialCourierController)).toBeInstanceOf(MarketCommercialCourierController);
  expect(module.get(MarketCommercialReadinessController)).toBeInstanceOf(MarketCommercialReadinessController);
  expect(module.get(MarketExternalFullRefundAdjudicationController)).toBeInstanceOf(MarketExternalFullRefundAdjudicationController);
  expect(module.get(MarketCommercialOperatorActionService)).toBeInstanceOf(MarketCommercialOperatorActionService);
  const recovery=module.get(MarketCommercialRecoveryWorker);
  await expect(recovery.runOnce()).resolves.toEqual({attempted:0,failed:0,expired:0,expiryReview:0,carrierChecked:0,carrierReview:0});
  expect(module.get(MarketCommercialOrderService)).toBeInstanceOf(MarketCommercialOrderService);
  expect(module.get(MarketCommercialCheckoutService)).toBeInstanceOf(MarketCommercialCheckoutService);
  expect(module.get(MarketCommercialRefundService)).toBeInstanceOf(MarketCommercialRefundService);
  expect(module.get(MarketCommercialFulfillmentService)).toBeInstanceOf(MarketCommercialFulfillmentService);
  await expect(module.get(MarketCommercialLaunchAuthority).assertAcceptedForNewSales()).rejects.toMatchObject({status:503});
 }finally{await module.close();}
});
