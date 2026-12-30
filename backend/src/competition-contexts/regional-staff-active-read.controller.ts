import {BadRequestException,Body,Controller,Get,Header,HttpCode,Param,Post,Query,Req} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Roles} from '../auth/roles.decorator';
import {PrismaService} from '../prisma/prisma.service';
import {readAuthorizedRegionalStaffCalendar,readRegionalStaffCalendarAuthority,writeRegionalStaffCalendarAuthority} from './regional-staff-active-read';
function noQuery(query:Record<string,unknown>){if(Object.keys(query).length)throw new BadRequestException('Параметры запроса не поддерживаются');}
@Controller('competition-contexts')
export class RegionalStaffActiveReadController{
 constructor(private readonly prisma:PrismaService){}
 @Roles('ADMIN') @Header('Cache-Control','no-store') @Get('admin/regional-staff/users/:userId/calendar-authority')
 adminRead(@Req() req:AuthenticatedRequest,@Param('userId') userId:string,@Query() query:Record<string,unknown>){noQuery(query);return readRegionalStaffCalendarAuthority(this.prisma,req,userId);}
 @Roles('ADMIN') @Header('Cache-Control','no-store') @HttpCode(200) @Post('admin/regional-staff/users/:userId/calendar-authority')
 append(@Req() req:AuthenticatedRequest,@Param('userId') userId:string,@Query() query:Record<string,unknown>,@Body() body:unknown){noQuery(query);return writeRegionalStaffCalendarAuthority(this.prisma,req,userId,body);}
 // Deliberately separate path. No access to existing global ADMIN routes.
 @Roles('PARTICIPANT') @Header('Cache-Control','no-store') @Get('regional-staff/read/calendar')
 calendar(@Req() req:AuthenticatedRequest,@Query() query:Record<string,unknown>){noQuery(query);return readAuthorizedRegionalStaffCalendar(this.prisma,req);}
}
