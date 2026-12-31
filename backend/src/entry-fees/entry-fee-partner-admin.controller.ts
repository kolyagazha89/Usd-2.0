import { BadRequestException, Body, Controller, Get, Header, Param, Put, Query, Req } from '@nestjs/common';
import type { AuthenticatedRequest } from '../auth/authenticated-request';
import { Roles } from '../auth/roles.decorator';
import { EntryFeeAdminService } from './entry-fee-admin.service';

function exactQuery(query:Record<string,unknown>,keys:string[]) {
  if(Object.keys(query).some(key=>!keys.includes(key)))throw new BadRequestException('ENTRY_FEE_INPUT_INVALID');
  return query;
}
/** Not a global admin route: every service call checks independently granted
 * live country-administrator authority in the same DB transaction. */
@Controller('entry-fees/partner')
@Roles('PARTICIPANT')
export class EntryFeePartnerAdminController {
  constructor(private readonly service:EntryFeeAdminService) {}

  @Get('countries') @Header('Cache-Control','no-store')
  countries(@Req() req:AuthenticatedRequest,@Query() query:Record<string,unknown>){
    exactQuery(query,[]);return this.service.partnerCountries(req);
  }
  @Get('countries/:code') @Header('Cache-Control','no-store')
  country(@Req() req:AuthenticatedRequest,@Param('code') code:string,@Query() query:Record<string,unknown>){
    return this.service.partnerCountry(req,code,exactQuery(query,['beforeRevision']).beforeRevision);
  }
  @Put('countries/:code') @Header('Cache-Control','no-store')
  editCountry(@Req() req:AuthenticatedRequest,@Param('code') code:string,@Body() body:unknown,@Query() query:Record<string,unknown>){
    exactQuery(query,[]);return this.service.editPartnerCountry(req,code,body);
  }
  @Get('stages') @Header('Cache-Control','no-store')
  stages(@Req() req:AuthenticatedRequest,@Query() query:Record<string,unknown>){
    exactQuery(query,['page']);return this.service.partnerStages(req,query.page);
  }
  @Get('stages/:id') @Header('Cache-Control','no-store')
  stage(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Query() query:Record<string,unknown>){
    return this.service.partnerStage(req,id,exactQuery(query,['beforeRevision']).beforeRevision);
  }
  @Put('stages/:id') @Header('Cache-Control','no-store')
  editStage(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() body:unknown,@Query() query:Record<string,unknown>){
    exactQuery(query,[]);return this.service.editPartnerStage(req,id,body);
  }
}
