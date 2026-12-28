import {Body,Controller,Get,Header,HttpCode,Param,Post,Req} from '@nestjs/common';
import {Equals,IsInt,Max,Min} from 'class-validator';
import type {AuthenticatedRequest} from '../../auth/authenticated-request';
import {Roles} from '../../auth/roles.decorator';
import {MarketProviderPostIssueIntentService} from './provider-post-issue-intent.service';
class Confirm {
 @Equals(true) confirmed!:boolean;
 @IsInt() @Min(1) @Max(2147483647) version!:number;
 @IsInt() @Min(100) @Max(100000000) expectedTotalMinor!:number;
}
@Controller('market/admin/sandbox') @Roles('ADMIN')
export class MarketProviderPostIssueIntentController{
 constructor(private readonly service:MarketProviderPostIssueIntentService){}
 @Get('orders/:id/settlement-intent') @Header('Cache-Control','private, no-store')
 settlement(@Req() r:AuthenticatedRequest,@Param('id') id:string){return this.service.read(r.user,'SETTLEMENT',id);}
 @Get('orders/:id/settlement-intent/availability') @Header('Cache-Control','private, no-store')
 settlementAvailability(@Req() r:AuthenticatedRequest,@Param('id') id:string){return this.service.availability(r.user,'SETTLEMENT',id);}
 @Post('orders/:id/settlement-intent') @HttpCode(200) @Header('Cache-Control','private, no-store')
 startSettlement(@Req() r:AuthenticatedRequest,@Param('id') id:string,@Body() i:Confirm){return this.service.start(r.user,'SETTLEMENT',id,i);}
 @Post('orders/:id/settlement-intent/reconcile') @HttpCode(200) @Header('Cache-Control','private, no-store')
 reconcileSettlement(@Req() r:AuthenticatedRequest,@Param('id') id:string){return this.service.reconcile(r.user,'SETTLEMENT',id);}
 @Get('returns/:id/partial-refund-intent') @Header('Cache-Control','private, no-store')
 partialRefund(@Req() r:AuthenticatedRequest,@Param('id') id:string){return this.service.read(r.user,'PARTIAL_REFUND',id);}
 @Get('returns/:id/partial-refund-intent/availability') @Header('Cache-Control','private, no-store')
 refundAvailability(@Req() r:AuthenticatedRequest,@Param('id') id:string){return this.service.availability(r.user,'PARTIAL_REFUND',id);}
 @Post('returns/:id/partial-refund-intent') @HttpCode(200) @Header('Cache-Control','private, no-store')
 startRefund(@Req() r:AuthenticatedRequest,@Param('id') id:string,@Body() i:Confirm){return this.service.start(r.user,'PARTIAL_REFUND',id,i);}
 @Post('returns/:id/partial-refund-intent/reconcile') @HttpCode(200) @Header('Cache-Control','private, no-store')
 reconcileRefund(@Req() r:AuthenticatedRequest,@Param('id') id:string){return this.service.reconcile(r.user,'PARTIAL_REFUND',id);}
}
