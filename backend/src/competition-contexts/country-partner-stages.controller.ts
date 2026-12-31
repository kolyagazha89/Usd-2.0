import {BadRequestException,Body,Controller,Get,Header,HttpCode,Param,Patch,Post,Query,Req} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Roles} from '../auth/roles.decorator';
import {PrismaService} from '../prisma/prisma.service';
import {readCountryPartnerAdminAuthority,writeCountryPartnerAdminAuthority} from './country-partner-admin-authority';
import {listCountryPartnerStages,readCountryPartnerStage,writeCountryPartnerStage} from './country-partner-stages';
const noQuery=(q:Record<string,unknown>)=>{if(Object.keys(q).length)throw new BadRequestException('Параметры запроса не поддерживаются');};
@Controller('competition-contexts')
export class CountryPartnerStagesController{
 constructor(private readonly prisma:PrismaService){}
 @Roles('ADMIN') @Header('Cache-Control','no-store') @Get('admin/regional-staff/users/:userId/national-stage-admin-authority')
 authority(@Req() req:AuthenticatedRequest,@Param('userId') userId:string,@Query() query:Record<string,unknown>){noQuery(query);return readCountryPartnerAdminAuthority(this.prisma,req,userId);}
 @Roles('ADMIN') @Header('Cache-Control','no-store') @HttpCode(200) @Post('admin/regional-staff/users/:userId/national-stage-admin-authority')
 changeAuthority(@Req() req:AuthenticatedRequest,@Param('userId') userId:string,@Body() body:unknown,@Query() query:Record<string,unknown>){noQuery(query);return writeCountryPartnerAdminAuthority(this.prisma,req,userId,body);}
 @Roles('PARTICIPANT') @Header('Cache-Control','no-store') @Get('partner/stages')
 list(@Req() req:AuthenticatedRequest,@Query() query:Record<string,unknown>){noQuery(query);return listCountryPartnerStages(this.prisma,req);}
 @Roles('PARTICIPANT') @Header('Cache-Control','no-store') @Get('partner/stages/:stageId')
 detail(@Req() req:AuthenticatedRequest,@Param('stageId') stageId:string,@Query() query:Record<string,unknown>){noQuery(query);return readCountryPartnerStage(this.prisma,req,stageId);}
 @Roles('PARTICIPANT') @Header('Cache-Control','no-store') @HttpCode(200) @Post('partner/stages')
 create(@Req() req:AuthenticatedRequest,@Body() body:unknown,@Query() query:Record<string,unknown>){noQuery(query);return writeCountryPartnerStage(this.prisma,req,null,body);}
 @Roles('PARTICIPANT') @Header('Cache-Control','no-store') @Patch('partner/stages/:stageId')
 edit(@Req() req:AuthenticatedRequest,@Param('stageId') stageId:string,@Body() body:unknown,@Query() query:Record<string,unknown>){noQuery(query);return writeCountryPartnerStage(this.prisma,req,stageId,body);}
}
