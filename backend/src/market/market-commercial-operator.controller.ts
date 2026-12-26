import {Body,Controller,Get,Header,HttpCode,Inject,Param,Post,Query,Req} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Roles} from '../auth/roles.decorator';
import {MarketCommercialOperatorActionService} from './market-commercial-operator-actions';
import {MarketCommercialOperatorService,type CommercialOperatorFilter} from './market-commercial-operator.service';

// The whole commercial module remains dormant until release acceptance. Reads
// containing an account proof use POST bodies; no proof, provider ID, or money
// snapshot appears in a URL. Global bearer/role guards and exact DB checks apply.
const noStore='private, no-store';

@Roles('ADMIN')
@Controller('market/admin/commercial/orders')
export class MarketCommercialOperatorController{
 constructor(@Inject(MarketCommercialOperatorService) private readonly orders:MarketCommercialOperatorService,
  @Inject(MarketCommercialOperatorActionService) private readonly operation:MarketCommercialOperatorActionService){}

 @HttpCode(200) @Header('Cache-Control',noStore) @Post()
 list(@Req() req:AuthenticatedRequest,@Body() filter:CommercialOperatorFilter){return this.orders.list(req.user,filter);}
 @Header('Cache-Control',noStore) @Get('access')
 access(@Req() req:AuthenticatedRequest){return this.operation.access(req.user);}
 @Header('Cache-Control',noStore) @Get('pickup/context')
 context(@Req() req:AuthenticatedRequest,@Query('stageId') stageId:unknown){return this.operation.pickupContext(req.user,stageId);}
 @HttpCode(200) @Header('Cache-Control',noStore) @Post('pickup/preview')
 preview(@Req() req:AuthenticatedRequest,@Body() input:unknown){return this.operation.previewPickup(req.user,input);}
 @Header('Cache-Control',noStore) @Get(':orderRef')
 detail(@Req() req:AuthenticatedRequest,@Param('orderRef') orderRef:string){return this.orders.detail(req.user,orderRef);}
 @Header('Cache-Control',noStore) @Get(':orderRef/actions')
 actions(@Req() req:AuthenticatedRequest,@Param('orderRef') id:string){return this.operation.actions(req.user,id);}
 @Header('Cache-Control',noStore) @Get(':orderRef/requests/:requestKey')
 readback(@Req() req:AuthenticatedRequest,@Param('orderRef') id:string,@Param('requestKey') key:string,@Query() action:unknown){return this.operation.readback(req.user,id,key,action);}

 @HttpCode(200) @Header('Cache-Control',noStore) @Post(':orderRef/payment/reconcile')
 payment(@Req() req:AuthenticatedRequest,@Param('orderRef') id:string,@Body() input:unknown){return this.operation.reconcilePayment(req.user,id,input);}
 @HttpCode(200) @Header('Cache-Control',noStore) @Post(':orderRef/prepayment/refresh')
 prepayment(@Req() req:AuthenticatedRequest,@Param('orderRef') id:string,@Body() input:unknown){return this.operation.refreshPrepayment(req.user,id,input);}
 @HttpCode(200) @Header('Cache-Control',noStore) @Post(':orderRef/assemble')
 assemble(@Req() req:AuthenticatedRequest,@Param('orderRef') id:string,@Body() input:unknown){return this.operation.assemble(req.user,id,input);}
 @HttpCode(200) @Header('Cache-Control',noStore) @Post(':orderRef/handover')
 handover(@Req() req:AuthenticatedRequest,@Param('orderRef') id:string,@Body() input:unknown){return this.operation.handover(req.user,id,input);}
 @HttpCode(200) @Header('Cache-Control',noStore) @Post(':orderRef/settlement/:handoverId/dispatch')
 settle(@Req() req:AuthenticatedRequest,@Param('orderRef') id:string,@Param('handoverId') h:string,@Body() input:unknown){return this.operation.dispatchSettlement(req.user,id,h,input);}
 @HttpCode(200) @Header('Cache-Control',noStore) @Post(':orderRef/settlement/:handoverId/reconcile')
 checkSettlement(@Req() req:AuthenticatedRequest,@Param('orderRef') id:string,@Param('handoverId') h:string,@Body() input:unknown){return this.operation.reconcileSettlement(req.user,id,h,input);}
 @HttpCode(200) @Header('Cache-Control',noStore) @Post(':orderRef/refunds/cancel')
 cancel(@Req() req:AuthenticatedRequest,@Param('orderRef') id:string,@Body() input:unknown){return this.operation.cancelBeforeIssue(req.user,id,input);}
 @HttpCode(200) @Header('Cache-Control',noStore) @Post(':orderRef/refunds/intake')
 intake(@Req() req:AuthenticatedRequest,@Param('orderRef') id:string,@Body() input:unknown){return this.operation.intakeReturn(req.user,id,input);}
 @HttpCode(200) @Header('Cache-Control',noStore) @Post(':orderRef/refunds/:refundId/dispatch')
 refund(@Req() req:AuthenticatedRequest,@Param('orderRef') id:string,@Param('refundId') r:string,@Body() input:unknown){return this.operation.dispatchRefund(req.user,id,r,input);}
 @HttpCode(200) @Header('Cache-Control',noStore) @Post(':orderRef/refunds/:refundId/reconcile')
 checkRefund(@Req() req:AuthenticatedRequest,@Param('orderRef') id:string,@Param('refundId') r:string,@Body() input:unknown){return this.operation.reconcileRefund(req.user,id,r,input);}
 @HttpCode(200) @Header('Cache-Control',noStore) @Post(':orderRef/refunds/:refundId/lines/:lineId/disposition')
 disposition(@Req() req:AuthenticatedRequest,@Param('orderRef') id:string,@Param('refundId') r:string,@Param('lineId') line:string,@Body() input:unknown){return this.operation.disposition(req.user,id,r,line,input);}
}
