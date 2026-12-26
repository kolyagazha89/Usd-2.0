import {BadRequestException,Body,Controller,Header,HttpCode,Param,Post,Req} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Roles} from '../auth/roles.decorator';
import {MarketCommercialFulfillmentService} from './market-commercial-fulfillment.service';
import {commercialOperatorId,parseOperatorAssemble,parseOperatorPreview} from './market-commercial-operator-input';

/** Diagnostic only. Admin-route guard forbids custom roles. There is no
 * issuing/dispatching endpoint paired with this planning response. */
@Roles('ADMIN')
@Controller('market/admin/commercial/orders/:orderRef/partial-issue-plan')
export class MarketPartialIssuePlanController {
 constructor(private readonly fulfillment:MarketCommercialFulfillmentService){}
 @HttpCode(200) @Header('Cache-Control','private, no-store') @Post()
 plan(@Req() req:AuthenticatedRequest,@Param('orderRef') orderRef:string,@Body() input:unknown){
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!['warehouseId','stageId','proof','sportsToken','lines'].includes(k)))
   throw new BadRequestException('Некорректный состав предварительного расчёта.');
  const body=input as Record<string,unknown>;
  const {scope,lines}=parseOperatorAssemble({warehouseId:body.warehouseId,stageId:body.stageId,lines:body.lines});
  const {proof,sportsToken}=parseOperatorPreview({warehouseId:body.warehouseId,stageId:body.stageId,proof:body.proof,sportsToken:body.sportsToken});
  return this.fulfillment.planPartialIssue(req.user,commercialOperatorId(orderRef),scope,{proof,sportsToken,lines});
 }
}
