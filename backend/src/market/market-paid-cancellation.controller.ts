import {Body,Controller,Get,Header,Module,Param,Post,Req} from '@nestjs/common';
import {Equals,IsInt,IsString,IsUUID,Length,Max,Min} from 'class-validator';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Roles} from '../auth/roles.decorator';
import {MarketPaidCancellationService} from './market-paid-cancellation.service';

class CancelPaidDto {
 @IsUUID('4') requestKey!:string;
 @Equals(true) confirmed!:true;
 @IsInt() @Min(1) @Max(100100000) expectedTotalMinor!:number;
 @IsString() @Length(3,240) reason!:string;
}

@Roles('ADMIN')
@Controller('market/admin/sandbox/orders/:id/paid-cancellation')
export class MarketPaidCancellationController {
 constructor(private readonly service:MarketPaidCancellationService){}
 @Get() @Header('Cache-Control','private, no-store')
 read(@Req() req:AuthenticatedRequest,@Param('id') id:string){return this.service.read(req.user,id);}
 @Post() @Header('Cache-Control','private, no-store')
 cancel(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() dto:CancelPaidDto){return this.service.cancel(req.user,id,dto);}
}

@Module({controllers:[MarketPaidCancellationController],providers:[MarketPaidCancellationService]})
export class MarketPaidCancellationModule{}
