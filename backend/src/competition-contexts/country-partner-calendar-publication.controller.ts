import {BadRequestException,Body,Controller,Get,Header,HttpCode,Param,Post,Query,Req} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Roles} from '../auth/roles.decorator';
import {PrismaService} from '../prisma/prisma.service';
import {readCountryCalendarZonePolicy,writeCountryCalendarZonePolicy} from './country-partner-calendar-zone-policy';
import {readCountryStageRegistration,writeCountryStageRegistration} from './country-partner-stage-registration';
import {publishCountryCalendarStage,readCountryCalendarPublication,readCountryCalendarTimeOptions} from './country-partner-calendar-publication';
const noQuery=(q:Record<string,unknown>)=>{if(Object.keys(q).length)throw new BadRequestException('Параметры запроса не поддерживаются');};
@Controller('competition-contexts')
export class CountryPartnerCalendarPublicationController{
 constructor(private readonly prisma:PrismaService){}
 @Roles('ADMIN') @Header('Cache-Control','no-store') @Get('admin/countries/:countryCode/partner-calendar-zone-policy')
 policy(@Req() req:AuthenticatedRequest,@Param('countryCode') code:string,@Query() query:Record<string,unknown>){noQuery(query);return readCountryCalendarZonePolicy(this.prisma,req,code);}
 @Roles('ADMIN') @Header('Cache-Control','no-store') @HttpCode(200) @Post('admin/countries/:countryCode/partner-calendar-zone-policy')
 changePolicy(@Req() req:AuthenticatedRequest,@Param('countryCode') code:string,@Body() body:unknown,@Query() query:Record<string,unknown>){noQuery(query);return writeCountryCalendarZonePolicy(this.prisma,req,code,body);}
 @Roles('PARTICIPANT') @Header('Cache-Control','no-store') @Get('partner/stages/:stageId/calendar-publication')
 preview(@Req() req:AuthenticatedRequest,@Param('stageId') stageId:string,@Query() query:Record<string,unknown>){noQuery(query);return readCountryCalendarPublication(this.prisma,req,stageId);}
 @Roles('PARTICIPANT') @Header('Cache-Control','no-store') @HttpCode(200) @Post('partner/stages/:stageId/calendar-publication/options')
 options(@Req() req:AuthenticatedRequest,@Param('stageId') stageId:string,@Body() body:unknown,@Query() query:Record<string,unknown>){noQuery(query);return readCountryCalendarTimeOptions(this.prisma,req,stageId,body);}
 @Roles('PARTICIPANT') @Header('Cache-Control','no-store') @HttpCode(200) @Post('partner/stages/:stageId/calendar-publication')
 publish(@Req() req:AuthenticatedRequest,@Param('stageId') stageId:string,@Body() body:unknown,@Query() query:Record<string,unknown>){noQuery(query);return publishCountryCalendarStage(this.prisma,req,stageId,body);}
 @Roles('PARTICIPANT') @Header('Cache-Control','no-store') @Get('partner/stages/:stageId/registration-setup')
 registrationSetup(@Req() req:AuthenticatedRequest,@Param('stageId') stageId:string,@Query() query:Record<string,unknown>){noQuery(query);return readCountryStageRegistration(this.prisma,req,stageId);}
 @Roles('PARTICIPANT') @Header('Cache-Control','no-store') @HttpCode(200) @Post('partner/stages/:stageId/registration-setup')
 registrationWrite(@Req() req:AuthenticatedRequest,@Param('stageId') stageId:string,@Body() body:unknown,@Query() query:Record<string,unknown>){noQuery(query);return writeCountryStageRegistration(this.prisma,req,stageId,body);}
}
