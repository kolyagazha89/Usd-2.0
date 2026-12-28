import {Body,Controller,Get,Header,Param,Post,Query,Req} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Roles} from '../auth/roles.decorator';
import {MarketCommercialCheckoutService} from './market-commercial-checkout.service';
/** Compile-ready production routes, not imported into MarketModule until the entire
 * commercial lifecycle and explicit operator launch authority are integrated. */
@Roles('PARTICIPANT','ADMIN') @Controller('market/commercial')
export class MarketCommercialCheckoutController {
 constructor(private readonly checkout:MarketCommercialCheckoutService){}
 @Header('Cache-Control','private, no-store') @Post('delivery/drafts') draft(@Req() req:AuthenticatedRequest,@Body() input:unknown){return this.checkout.draft(req.user,input);}
 @Header('Cache-Control','private, no-store') @Get('delivery/drafts/:id') readDraft(@Req() req:AuthenticatedRequest,@Param('id') id:string){return this.checkout.readDraft(req.user,id);}
 @Header('Cache-Control','private, no-store') @Get('delivery/drafts/:id/cities') cities(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Query('q') q?:string){return this.checkout.cities(req.user,id,q);}
 @Header('Cache-Control','private, no-store') @Get('delivery/drafts/:id/points') points(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Query('city') city:string,@Query('q') q?:string,@Query('page') page?:string){return this.checkout.points(req.user,id,/^[1-9]\d{0,8}$/.test(city)?Number(city):null,q,page===undefined?undefined:/^(0|[1-9]\d{0,2})$/.test(page)&&Number(page)<=250?Number(page):null);}
 @Header('Cache-Control','private, no-store') @Post('delivery/drafts/:id/quote') quote(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() destination:unknown){return this.checkout.quote(req.user,id,destination);}
 @Header('Cache-Control','private, no-store') @Post('delivery/accept') accept(@Req() req:AuthenticatedRequest,@Body() input:unknown){return this.checkout.accept(req.user,input);}
 @Header('Cache-Control','private, no-store') @Post('orders') reserve(@Req() req:AuthenticatedRequest,@Body() input:unknown){return this.checkout.reserve(req.user,input);}
 @Header('Cache-Control','private, no-store') @Get('orders/recovery/:requestKey') recover(@Req() req:AuthenticatedRequest,@Param('requestKey') requestKey:string){return this.checkout.recover(req.user,requestKey);}
 @Header('Cache-Control','private, no-store') @Get('orders/me') list(@Req() req:AuthenticatedRequest,@Query('page') page?:string){return this.checkout.list(req.user,page);}
 @Header('Cache-Control','private, no-store') @Get('orders/me/:id') detail(@Req() req:AuthenticatedRequest,@Param('id') id:string){return this.checkout.detail(req.user,id);}
 @Header('Cache-Control','private, no-store') @Post('orders/:id/payment') payment(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() input:unknown){return this.checkout.startPayment(req.user,id,input);}
 @Header('Cache-Control','private, no-store') @Post('orders/:id/payment/reconcile') reconcile(@Req() req:AuthenticatedRequest,@Param('id') id:string){return this.checkout.reconcilePayment(req.user,id);}
 @Header('Cache-Control','private, no-store') @Post('orders/:id/cancel') cancel(@Req() req:AuthenticatedRequest,@Param('id') id:string){return this.checkout.cancel(req.user,id);}
}
