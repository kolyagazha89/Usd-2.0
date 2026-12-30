import {BadRequestException,Body,Controller,Get,Header,HttpCode,Param,Post,Query,Req} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Roles} from '../auth/roles.decorator';
import {PrismaService} from '../prisma/prisma.service';
import {readJudgeInspectionAuthority,writeJudgeInspectionAuthority} from './regional-judge-inspection-authority';
import {createRegionalJudgeVehicleInspection,readRegionalJudgeInspectionCapability,readRegionalJudgeInspectionTarget,readRegionalJudgeInspectionOperation,readExactSticker} from './regional-judge-vehicle-inspection';
function noQuery(query:Record<string,unknown>){if(Object.keys(query).length)throw new BadRequestException('Параметры запроса не поддерживаются');}
@Controller('competition-contexts')
export class RegionalJudgeInspectionController{
 constructor(private readonly prisma:PrismaService){}
 @Roles('ADMIN') @Header('Cache-Control','no-store') @Get('admin/regional-staff/users/:userId/inspection-create-authority')
 adminRead(@Req() req:AuthenticatedRequest,@Param('userId') userId:string,@Query() query:Record<string,unknown>){noQuery(query);return readJudgeInspectionAuthority(this.prisma,req,userId);}
 @Roles('ADMIN') @Header('Cache-Control','no-store') @HttpCode(200) @Post('admin/regional-staff/users/:userId/inspection-create-authority')
 append(@Req() req:AuthenticatedRequest,@Param('userId') userId:string,@Query() query:Record<string,unknown>,@Body() body:unknown){noQuery(query);return writeJudgeInspectionAuthority(this.prisma,req,userId,body);}
 @Roles('PARTICIPANT') @Header('Cache-Control','no-store') @Get('regional-staff/judge/inspection-create-capability')
 capability(@Req() req:AuthenticatedRequest,@Query() query:Record<string,unknown>){noQuery(query);return readRegionalJudgeInspectionCapability(this.prisma,req);}
 @Roles('PARTICIPANT') @Header('Cache-Control','no-store') @Get('regional-staff/judge/vehicle-inspections/number/:number')
 byNumber(@Req() req:AuthenticatedRequest,@Param('number') number:string,@Query() query:Record<string,unknown>){noQuery(query);return readRegionalJudgeInspectionTarget(this.prisma,req,{kind:'number',number:readExactSticker(number)});}
 @Roles('PARTICIPANT') @Header('Cache-Control','no-store') @Get('regional-staff/judge/vehicle-inspections/registration/:registrationId')
 byRegistration(@Req() req:AuthenticatedRequest,@Param('registrationId') registrationId:string,@Query() query:Record<string,unknown>){noQuery(query);return readRegionalJudgeInspectionTarget(this.prisma,req,{kind:'registration',registrationId});}
 @Roles('PARTICIPANT') @Header('Cache-Control','no-store') @Get('regional-staff/judge/vehicle-inspections/operations/:operationId')
 operation(@Req() req:AuthenticatedRequest,@Param('operationId') operationId:string,@Query() query:Record<string,unknown>){noQuery(query);return readRegionalJudgeInspectionOperation(this.prisma,req,operationId);}
 @Roles('PARTICIPANT') @Header('Cache-Control','no-store') @HttpCode(200) @Post('regional-staff/judge/vehicle-inspections')
 create(@Req() req:AuthenticatedRequest,@Query() query:Record<string,unknown>,@Body() body:unknown){noQuery(query);return createRegionalJudgeVehicleInspection(this.prisma,req,body);}
}
