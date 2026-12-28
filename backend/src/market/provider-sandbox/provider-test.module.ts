import {MarketProviderTestRefundModule} from './provider-test-refund.module';
import {MarketProviderTestFulfillmentModule} from './provider-test-fulfillment.module';
import {Body,Controller,Get,Header,Module,Param,Post,Req} from '@nestjs/common';
import {IsInt,IsUUID,Max,Min} from 'class-validator';
import {Roles} from '../../auth/roles.decorator';
import type {AuthenticatedRequest} from '../../auth/authenticated-request';
import {MarketProviderTestService} from './provider-test.service';
class ProviderIntentDto{
 @IsInt() @Min(1) @Max(2147483647) version!:number;
 @IsUUID('4') requestKey!:string;
}
@Roles('PARTICIPANT') @Controller('market/sandbox/orders/:id/provider-attempt')
class MarketProviderTestController{
 constructor(private readonly service:MarketProviderTestService){}
 @Get('availability') @Header('Cache-Control','private, no-store') availability(@Req() req:AuthenticatedRequest,@Param('id') id:string){return this.service.availability(req.user.sub,id);}
 @Get() @Header('Cache-Control','private, no-store') status(@Req() req:AuthenticatedRequest,@Param('id') id:string){return this.service.status(req.user.sub,id);}
 @Post() @Header('Cache-Control','private, no-store') start(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() dto:ProviderIntentDto){return this.service.start(req.user.sub,id,dto.version,dto.requestKey);}
 @Post('reconcile') @Header('Cache-Control','private, no-store') reconcile(@Req() req:AuthenticatedRequest,@Param('id') id:string){return this.service.reconcile(req.user.sub,id);}
}
@Module({imports:[MarketProviderTestFulfillmentModule,MarketProviderTestRefundModule],controllers:[MarketProviderTestController],providers:[MarketProviderTestService]})
export class MarketProviderTestModule{}
