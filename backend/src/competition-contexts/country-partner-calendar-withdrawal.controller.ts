import {BadRequestException,Body,Controller,Get,Header,HttpCode,Param,Post,Query,Req} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Roles} from '../auth/roles.decorator';
import {PrismaService} from '../prisma/prisma.service';
import {readCountryCalendarWithdrawal,withdrawCountryCalendarStage} from './country-partner-calendar-withdrawal';
const noQuery=(q:Record<string,unknown>)=>{if(Object.keys(q).length)throw new BadRequestException('Параметры запроса не поддерживаются');};
@Controller('competition-contexts')
export class CountryPartnerCalendarWithdrawalController{
 constructor(private readonly prisma:PrismaService){}
 @Roles('PARTICIPANT') @Header('Cache-Control','no-store') @Get('partner/stages/:stageId/calendar-withdrawal')
 preview(@Req() req:AuthenticatedRequest,@Param('stageId') stageId:string,@Query() query:Record<string,unknown>){noQuery(query);return readCountryCalendarWithdrawal(this.prisma,req,stageId);}
 @Roles('PARTICIPANT') @Header('Cache-Control','no-store') @HttpCode(200) @Post('partner/stages/:stageId/calendar-withdrawal')
 withdraw(@Req() req:AuthenticatedRequest,@Param('stageId') stageId:string,@Body() body:unknown,@Query() query:Record<string,unknown>){noQuery(query);return withdrawCountryCalendarStage(this.prisma,req,stageId,body);}
}
