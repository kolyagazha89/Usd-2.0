import {MarketProviderSplitSettlementIntentController} from './provider-split-settlement-intent.controller';
import {MarketProviderSplitSettlementIntentService} from './provider-split-settlement-intent.service';
import {MarketProviderPostIssueIntentController} from './provider-post-issue-intent.controller';
import {MarketProviderPostIssueIntentService} from './provider-post-issue-intent.service';
import {MarketProviderReturnReviewService} from './provider-return-review.service';
import {Controller, ForbiddenException, Get, Header, Module, NotFoundException, HttpCode, Post, Param, Req} from '@nestjs/common';
import type {AuthenticatedRequest} from '../../auth/authenticated-request';
import {Roles} from '../../auth/roles.decorator';
import {PrismaService} from '../../prisma/prisma.service';
import {marketKey,requireMarketPilot} from '../market-reservation.service';
import {requireMarketSandbox} from '../market-sandbox.service';
import {activeCancellationAdmin} from '../market-paid-cancellation.service';
import {providerRefundCapability} from './provider-test-refund.service';
import {cdekShipmentCapability} from '../delivery/cdek-shipment';

import {operatorOnboarding} from './provider-onboarding';
import {isolatedOnboarding} from '../market-sandbox-policy';

@Controller('market/admin/sandbox/provider-onboarding')
@Roles('ADMIN')
export class ProviderOnboardingController {
 constructor(private readonly db:PrismaService){}
 @Get() @Header('Cache-Control','private, no-store')
 async read(@Req() req:AuthenticatedRequest){
  if(!isolatedOnboarding(process.env))throw new NotFoundException();
  if(req.user?.role!=='ADMIN')throw new ForbiddenException();
  return this.db.$transaction(async tx=>{
   await activeCancellationAdmin(tx,req.user);
   await requireMarketPilot(tx);
   return operatorOnboarding(process.env);
  });
 }
}

@Controller('market/admin/sandbox/orders/:id/provider-operations')
@Roles('ADMIN')
class ProviderOperationsController {
 constructor(private readonly db:PrismaService){}
 @Get() @Header('Cache-Control','private, no-store')
 async read(@Req() req:AuthenticatedRequest,@Param('id') raw:string){
  requireMarketSandbox();
  if(req.user?.role!=='ADMIN')throw new ForbiddenException();
  const id=marketKey(raw);
  return this.db.$transaction(async tx=>{
   await activeCancellationAdmin(tx,req.user);
   await requireMarketPilot(tx);
   const order=await tx.marketOrder.findUnique({where:{id},select:{
    id:true,state:true,checkout:{select:{version:true,destination:true}},
    providerTestAttempt:{select:{id:true}},cdekSandboxShipment:{select:{id:true}}
   }});
   if(!order)throw new NotFoundException('Тестовый заказ не найден');
   const providerOrder=!!order.providerTestAttempt,cdekOrder=order.checkout?.destination==='CDEK'||!!order.cdekSandboxShipment;
   const refund=providerOrder?await providerRefundCapability(tx,req.user,id):null;
   const shipment=providerOrder&&cdekOrder&&order.checkout?await cdekShipmentCapability(tx,id,order.checkout.version):null;
   // Both may be available before choosing an operation. Neither is authorized by this advisory response.
   return {test:true,orderId:id,state:order.state,providerOrder,cdekOrder,refund,shipment};
  },{timeout:15000});
 }
}
@Controller('market/admin/sandbox/returns/:id/finance') @Roles('ADMIN')
class ReturnReviewController{
 constructor(private readonly reviews:MarketProviderReturnReviewService){}
 @Post('reconcile') @HttpCode(200) @Header('Cache-Control','private, no-store')
 reconcile(@Req() req:AuthenticatedRequest,@Param('id') id:string){return this.reviews.check(req.user,id);}
}
@Module({controllers:[ProviderOperationsController,ProviderOnboardingController,ReturnReviewController,MarketProviderPostIssueIntentController,MarketProviderSplitSettlementIntentController],providers:[MarketProviderReturnReviewService,MarketProviderPostIssueIntentService,MarketProviderSplitSettlementIntentService]})
export class MarketProviderOperationsModule{}
