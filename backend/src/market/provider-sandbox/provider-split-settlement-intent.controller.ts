import {Body,Controller,Get,Header,HttpCode,Param,Post,Req} from '@nestjs/common';
import {Equals,IsInt,Max,Min} from 'class-validator';
import type {AuthenticatedRequest} from '../../auth/authenticated-request';
import {Roles} from '../../auth/roles.decorator';
import {MarketProviderSplitSettlementIntentService} from './provider-split-settlement-intent.service';
class Confirm {
 @Equals(true) confirmed!:boolean;
 @IsInt() @Min(1) @Max(2147483647) version!:number;
 @IsInt() @Min(100) @Max(100000000) expectedTotalMinor!:number;
}
@Controller('market/admin/sandbox/orders/:id/split-settlement-intents') @Roles('ADMIN')
export class MarketProviderSplitSettlementIntentController{
 constructor(private readonly service:MarketProviderSplitSettlementIntentService){}
 @Get('availability') @Header('Cache-Control','private, no-store')
 availability(@Req() r:AuthenticatedRequest,@Param('id') id:string){return this.service.availability(r.user,id);}
 @Get(':operationKey') @Header('Cache-Control','private, no-store')
 read(@Req() r:AuthenticatedRequest,@Param('id') id:string,@Param('operationKey') op:string){return this.service.read(r.user,id,op);}
 @Post(':operationKey') @HttpCode(200) @Header('Cache-Control','private, no-store')
 start(@Req() r:AuthenticatedRequest,@Param('id') id:string,@Param('operationKey') op:string,@Body() i:Confirm){return this.service.start(r.user,id,op,i);}
 @Post(':operationKey/reconcile') @HttpCode(200) @Header('Cache-Control','private, no-store')
 reconcile(@Req() r:AuthenticatedRequest,@Param('id') id:string,@Param('operationKey') op:string){return this.service.reconcile(r.user,id,op);}
}
