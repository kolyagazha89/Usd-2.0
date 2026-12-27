import {Body, Controller, Header, HttpCode, Module, Param, Post, Req} from '@nestjs/common';
import {Equals, IsInt, Max, Min} from 'class-validator';
import type {AuthenticatedRequest} from '../../auth/authenticated-request';
import {Roles} from '../../auth/roles.decorator';
import {MarketProviderTestFulfillmentService} from './provider-test-fulfillment.service';

class ConfirmProviderTestDto {
 @IsInt() @Min(1) @Max(2147483647) version!:number;
 @Equals(true) confirmed!:boolean;
}
@Controller('market/sandbox/orders/:id/provider-attempt')
@Roles('PARTICIPANT')
class ProviderTestFulfillmentController {
 constructor(private readonly service:MarketProviderTestFulfillmentService) {}
 @Post('confirm-fulfillment') @HttpCode(200) @Header('Cache-Control','private, no-store')
 confirm(@Req() req:AuthenticatedRequest, @Param('id') id:string, @Body() input:ConfirmProviderTestDto) {
  return this.service.confirm(req.user?.sub,id,input.version,input.confirmed);
 }
}
@Module({controllers:[ProviderTestFulfillmentController],providers:[MarketProviderTestFulfillmentService]})
export class MarketProviderTestFulfillmentModule {}
