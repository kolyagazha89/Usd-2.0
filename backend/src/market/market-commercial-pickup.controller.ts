import {BadRequestException,Body,Controller,Get,Header,Post,Req} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Roles} from '../auth/roles.decorator';
import {MarketCommercialFulfillmentService} from './market-commercial-fulfillment.service';

const validId=(value:unknown):value is string=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(value);
function pickupScope(input:unknown){
 if(!input||typeof input!=='object'||Array.isArray(input))throw new BadRequestException('Выберите точку выдачи.');
 const value=input as Record<string,unknown>;
 if(Object.keys(value).some(key=>key!=='warehouseId'&&key!=='stageId')||!validId(value.warehouseId)||
  value.stageId!==null&&!validId(value.stageId))throw new BadRequestException('Выберите точку выдачи.');
 return {warehouseId:value.warehouseId,stageId:value.stageId};
}

/** A short-lived private collection claim appears inside the existing USD ID, never as public data. */
@Roles('PARTICIPANT','ADMIN') @Controller('market/commercial/pickup-proof')
export class MarketCommercialPickupController{
 constructor(private readonly fulfillment:MarketCommercialFulfillmentService){}
 @Header('Cache-Control','private, no-store') @Get('status')
 status(@Req() req:AuthenticatedRequest){return this.fulfillment.pickupScopes(req.user);}
 @Header('Cache-Control','private, no-store') @Post()
 async mint(@Req() req:AuthenticatedRequest,@Body() input:unknown){return this.fulfillment.mintPickupProof(req.user,pickupScope(input));}
}
