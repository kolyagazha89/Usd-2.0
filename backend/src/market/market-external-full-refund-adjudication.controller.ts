import {Body,Controller,Get,Header,HttpCode,Param,Post,Req} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Roles} from '../auth/roles.decorator';
import {MarketExternalFullRefundAdjudicationService,parseExternalAdjudication} from './market-external-full-refund-adjudication.service';

/** GET-only provider observation. POST can only record an independently
 * completed external refund and its fiscal receipt, never send money or stock. */
@Roles('ADMIN')
@Controller('market/admin/commercial/orders/:orderRef/refunds/:refundRef/external-evidence')
export class MarketExternalFullRefundAdjudicationController {
 constructor(private readonly service:MarketExternalFullRefundAdjudicationService){}

 @Header('Cache-Control','private, no-store') @Get()
 detail(@Req() req:AuthenticatedRequest,@Param('orderRef') orderRef:string,@Param('refundRef') refundRef:string){
  return this.service.observeConfigured(req.user,orderRef,refundRef);
 }
 @Header('Cache-Control','private, no-store') @HttpCode(200) @Post()
 adjudicate(@Req() req:AuthenticatedRequest,@Param('orderRef') orderRef:string,@Param('refundRef') refundRef:string,@Body() body:unknown){
  return this.service.adjudicateConfigured(req.user,orderRef,refundRef,parseExternalAdjudication(body).requestKey);
 }
 @Header('Cache-Control','private, no-store') @Get('submitted/:requestKey')
 submitted(@Req() req:AuthenticatedRequest,@Param('orderRef') orderRef:string,@Param('refundRef') refundRef:string,@Param('requestKey') requestKey:string){
  return this.service.readback(req.user,orderRef,refundRef,requestKey);
 }
}
