import {Body,Controller,Get,Header,NotFoundException,Param,Post,Query,Req} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Public} from '../auth/public.decorator';
import {Roles} from '../auth/roles.decorator';
import {MarketCommercialCatalogService} from './market-commercial-catalog.service';

/** Deliberately dormant until the separate commercial module and release are accepted. */
@Controller('market/commercial')
export class MarketCommercialCatalogController{
 constructor(private readonly catalogService:MarketCommercialCatalogService){}
 @Public() @Header('Cache-Control','no-store') @Get('status')
 async status(){
  if(!await this.catalogService.commercialModePresent())throw new NotFoundException('Коммерческий магазин пока недоступен.');
  return this.catalogService.status();
 }
 @Public() @Header('Cache-Control','no-store') @Get('catalog')
 catalog(@Query('page') page?:string,@Query('category') category?:string,@Query('q') q?:string,@Query('point') point?:string,@Query('inStock') inStock?:string){
  return this.catalogService.catalog(page,category,q,point,inStock);
 }
 @Public() @Header('Cache-Control','no-store') @Get('catalog/:id')
 product(@Param('id') id:string){return this.catalogService.product(id);}
 @Public() @Header('Cache-Control','no-store') @Get('points')
 points(){return this.catalogService.points();}
 @Roles('PARTICIPANT','ADMIN') @Header('Cache-Control','private, no-store') @Post('receiving-options')
 options(@Req() req:AuthenticatedRequest,@Body() input:unknown){return this.catalogService.receivingOptions(req.user,input);}
}
