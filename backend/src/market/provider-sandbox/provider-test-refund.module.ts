import {Body,Controller,Get,Header,HttpCode,Module,Param,Post,Req} from '@nestjs/common';
import {Equals,IsInt,IsString,IsUUID,Max,MaxLength,Min,MinLength} from 'class-validator';
import type {AuthenticatedRequest} from '../../auth/authenticated-request';
import {Roles} from '../../auth/roles.decorator';
import {MarketPaidCancellationService} from '../market-paid-cancellation.service';
import {MarketProviderTestRefundService} from './provider-test-refund.service';

class Confirm { @Equals(true) confirmed!:boolean; }
class FullRefund extends Confirm {
 @IsUUID('4') requestKey!:string;
 @IsInt() @Min(1) @Max(2147483647) version!:number;
 @IsInt() @Min(1) @Max(100100000) expectedTotalMinor!:number;
 @IsString() @MinLength(3) @MaxLength(240) reason!:string;
}
@Controller('market/admin/sandbox/orders/:id/provider-refund') @Roles('ADMIN')
class RefundController {
 constructor(private readonly service:MarketProviderTestRefundService){}
 @Get() @Header('Cache-Control','private, no-store') read(@Req() r:AuthenticatedRequest,@Param('id') id:string){return this.service.read(r.user,id);}
 @Post() @HttpCode(200) @Header('Cache-Control','private, no-store') start(@Req() r:AuthenticatedRequest,@Param('id') id:string,@Body() i:FullRefund){return this.service.start(r.user,id,i);}
 @Post('reconcile') @HttpCode(200) @Header('Cache-Control','private, no-store') sync(@Req() r:AuthenticatedRequest,@Param('id') id:string){return this.service.reconcile(r.user,id);}
 @Post('confirm-cancellation') @HttpCode(200) @Header('Cache-Control','private, no-store') apply(@Req() r:AuthenticatedRequest,@Param('id') id:string,@Body() i:Confirm){return this.service.apply(r.user,id,i.confirmed);}
}
@Module({controllers:[RefundController],providers:[MarketProviderTestRefundService,MarketPaidCancellationService]})
export class MarketProviderTestRefundModule {}
