import {Test} from '@nestjs/testing';
import {PrismaService} from '../prisma/prisma.service';
import {MarketCommercialModule} from './market-commercial.module';
import {MarketCommercialCatalogController} from './market-commercial-catalog.controller';
import {MarketCommercialCheckoutController} from './market-commercial-checkout.controller';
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
  expect(module.get(MarketCommercialOrderService)).toBeInstanceOf(MarketCommercialOrderService);
  expect(module.get(MarketCommercialCheckoutService)).toBeInstanceOf(MarketCommercialCheckoutService);
  expect(module.get(MarketCommercialRefundService)).toBeInstanceOf(MarketCommercialRefundService);
  expect(module.get(MarketCommercialFulfillmentService)).toBeInstanceOf(MarketCommercialFulfillmentService);
  await expect(module.get(MarketCommercialLaunchAuthority).assertAcceptedForNewSales()).rejects.toMatchObject({status:503});
 }finally{await module.close();}
});
