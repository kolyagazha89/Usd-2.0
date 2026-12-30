import {BadRequestException,Body,Controller,Get,Header,Param,Post,Query,Req} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Roles} from '../auth/roles.decorator';
import {EntryFeeReceiptService} from './entry-fee-receipt.service';

function exactQuery(query:Record<string,unknown>,keys:string[]){
  if(Object.keys(query).some(key=>!keys.includes(key)))throw new BadRequestException('ENTRY_FEE_RECEIPT_INPUT_INVALID');
  return query;
}
@Controller('entry-fees/inspection')
@Roles('ADMIN')
export class EntryFeeReceiptController {
  constructor(private readonly service:EntryFeeReceiptService){}
  @Get('access') @Header('Cache-Control','no-store')
  access(@Req() req:AuthenticatedRequest,@Query() query:Record<string,unknown>){exactQuery(query,[]);return this.service.access(req.user);}
  @Get('registrations/:id') @Header('Cache-Control','no-store')
  details(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Query() query:Record<string,unknown>){
    exactQuery(query,['cycleId','beforeReceiptId']);return this.service.details(req.user,id,query.cycleId,query.beforeReceiptId);
  }
  @Post('registrations/:id/collect') @Header('Cache-Control','no-store')
  collect(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() body:unknown,@Query() query:Record<string,unknown>){
    exactQuery(query,[]);return this.service.collect(req.user,id,body);
  }
  @Post('registrations/:id/correction-reversal') @Header('Cache-Control','no-store')
  reverse(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() body:unknown,@Query() query:Record<string,unknown>){
    exactQuery(query,[]);return this.service.reverse(req.user,id,body);
  }
  @Post('registrations/:id/refund') @Header('Cache-Control','no-store')
  refund(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() body:unknown,@Query() query:Record<string,unknown>){
    exactQuery(query,[]);return this.service.refund(req.user,id,body);
  }
}
