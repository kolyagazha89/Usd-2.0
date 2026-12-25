import {Body,Controller,Get,Header,HttpCode,Param,Post,Req} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Roles} from '../auth/roles.decorator';
import {MarketCommercialOperatorService,type CommercialOperatorFilter} from './market-commercial-operator.service';

// Deliberately not registered in MarketModule before real checkout, fiscal evidence,
// fulfillment and release acceptance. POST is a read operation: USD ID must not enter URLs.
@Roles('ADMIN')
@Controller('market/admin/commercial/orders')
export class MarketCommercialOperatorController{
 constructor(private readonly orders:MarketCommercialOperatorService){}
 @HttpCode(200) @Header('Cache-Control','private, no-store') @Post()
 list(@Req() req:AuthenticatedRequest,@Body() filter:CommercialOperatorFilter){return this.orders.list(req.user,filter);}
 @Header('Cache-Control','private, no-store') @Get(':orderRef')
 detail(@Req() req:AuthenticatedRequest,@Param('orderRef') orderRef:string){return this.orders.detail(req.user,orderRef);}
}
