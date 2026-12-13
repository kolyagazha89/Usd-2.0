import {Body,Controller,Get,Header,Param,Patch,Post,Query,Req} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Public} from '../auth/public.decorator';
import {Roles} from '../auth/roles.decorator';
import {MarketCatalogService} from './market-catalog.service';
import {MarketAdjustDto,MarketProductDto,MarketReserveDto,MarketSkuDto,MarketWarehouseDto} from './market.dto';
import {MarketSandboxPlanDto,MarketSandboxPayDto} from './market-sandbox.dto';
import {MarketSandboxService} from './market-sandbox.service';
import {marketPilotEnabled,MarketReservationService} from './market-reservation.service';

@Controller('market')
export class MarketController{
 constructor(private readonly catalogService:MarketCatalogService,private readonly reservation:MarketReservationService,private readonly sandbox:MarketSandboxService){}

 @Public() @Header('Cache-Control','no-store') @Get('status')
 status(){return {enabled:marketPilotEnabled()};}
 @Public() @Header('Cache-Control','no-store') @Get('catalog')
 catalog(@Query('page') page?:string,@Query('category') category?:string,@Query('q') q?:string){
  return this.catalogService.catalog(page,category,q);
 }
 @Public() @Header('Cache-Control','no-store') @Get('catalog/:id')
 product(@Param('id') id:string){return this.catalogService.product(id);}
 @Public() @Header('Cache-Control','no-store') @Get('points')
 points(){return this.catalogService.points();}

 @Roles('PARTICIPANT') @Post('orders')
 reserve(@Req() req:AuthenticatedRequest,@Body() dto:MarketReserveDto){return this.reservation.reserve(req.user,dto);}
 @Roles('PARTICIPANT') @Header('Cache-Control','private, no-store') @Get('orders/me')
 orders(@Req() req:AuthenticatedRequest,@Query('page') page?:string){return this.reservation.list(req.user,page);}
 @Roles('PARTICIPANT') @Header('Cache-Control','private, no-store') @Get('orders/me/:id')
 order(@Req() req:AuthenticatedRequest,@Param('id') id:string){return this.reservation.detail(req.user,id);}
 @Roles('PARTICIPANT') @Patch('orders/me/:id/cancel')
 cancel(@Req() req:AuthenticatedRequest,@Param('id') id:string){return this.reservation.cancel(req.user,id);}

 @Roles('PARTICIPANT') @Header('Cache-Control','private, no-store') @Get('sandbox/orders/:id')
 sandboxChoices(@Req() req:AuthenticatedRequest,@Param('id') id:string){return this.sandbox.choices(req.user,id);}
 @Roles('PARTICIPANT') @Post('sandbox/orders/:id/plan')
 sandboxPlan(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() dto:MarketSandboxPlanDto){return this.sandbox.plan(req.user,id,dto);}
 @Roles('PARTICIPANT') @Post('sandbox/orders/:id/simulate')
 sandboxPay(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() dto:MarketSandboxPayDto){return this.sandbox.simulate(req.user,id,dto);}

 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @Get('admin')
 manage(@Req() req:AuthenticatedRequest,@Query('page') page?:string){return this.catalogService.manage(req.user,page);}
 @Roles('ADMIN') @Post('admin/products')
 addProduct(@Req() req:AuthenticatedRequest,@Body() dto:MarketProductDto){return this.catalogService.addProduct(req.user,dto);}
 @Roles('ADMIN') @Patch('admin/products/:id')
 editProduct(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() dto:MarketProductDto){return this.catalogService.editProduct(req.user,id,dto);}
 @Roles('ADMIN') @Post('admin/products/:id/variants')
 addSku(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() dto:MarketSkuDto){return this.catalogService.addSku(req.user,id,dto);}
 @Roles('ADMIN') @Patch('admin/variants/:id')
 editSku(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() dto:MarketSkuDto){return this.catalogService.editSku(req.user,id,dto);}
 @Roles('ADMIN') @Post('admin/points')
 addPoint(@Req() req:AuthenticatedRequest,@Body() dto:MarketWarehouseDto){return this.catalogService.addWarehouse(req.user,dto);}
 @Roles('ADMIN') @Patch('admin/points/:id')
 editPoint(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() dto:MarketWarehouseDto){return this.catalogService.editWarehouse(req.user,id,dto);}
 @Roles('ADMIN') @Post('admin/adjust')
 adjust(@Req() req:AuthenticatedRequest,@Body() dto:MarketAdjustDto){return this.catalogService.adjust(req.user,dto);}
 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @Get('admin/inventory/:id')
 movements(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Query('page') page?:string){
  return this.catalogService.movements(req.user,id,page);
 }
}
