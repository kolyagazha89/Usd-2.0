import {Controller,Get,Header,Param,Req} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Roles} from '../auth/roles.decorator';
import {MarketExternalFullRefundAdjudicationService} from './market-external-full-refund-adjudication.service';

/** Deliberately separate from money/stock commands. The provider requests are GET only. */
@Roles('ADMIN')
@Controller('market/admin/commercial/orders/:orderRef/refunds/:refundRef/external-evidence')
export class MarketExternalFullRefundAdjudicationController {
 constructor(private readonly service:MarketExternalFullRefundAdjudicationService){}

 @Header('Cache-Control','private, no-store') @Get()
 detail(@Req() req:AuthenticatedRequest,@Param('orderRef') orderRef:string,@Param('refundRef') refundRef:string){
  return this.service.observeConfigured(req.user,orderRef,refundRef);
 }
}
