import {BadRequestException,Body,Controller,Get,Header,HttpCode,Param,Post,Query,Req} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Roles} from '../auth/roles.decorator';
import {PrismaService} from '../prisma/prisma.service';
import {readMeasurementAuthority,writeMeasurementAuthority} from './regional-judge-measurement-authority';
import {writeMeasurementCandidate,readMeasurementCapability,readMeasurementSticker,readMeasurementOperationReceipt} from './regional-judge-measurement';
const noQuery=(q:Record<string,unknown>)=>{if(Object.keys(q).length)throw new BadRequestException('Параметры запроса не поддерживаются');};
@Controller('competition-contexts')
export class RegionalJudgeMeasurementController{
 constructor(private readonly prisma:PrismaService){}
 @Roles('ADMIN') @Header('Cache-Control','no-store') @Get('admin/regional-staff/users/:userId/measurement-capture-authority')
 read(@Req() req:AuthenticatedRequest,@Param('userId') id:string,@Query() q:Record<string,unknown>){noQuery(q);return readMeasurementAuthority(this.prisma,req,id);}
 @Roles('ADMIN') @Header('Cache-Control','no-store') @HttpCode(200) @Post('admin/regional-staff/users/:userId/measurement-capture-authority')
 grant(@Req() req:AuthenticatedRequest,@Param('userId') id:string,@Body() body:unknown,@Query() q:Record<string,unknown>){noQuery(q);return writeMeasurementAuthority(this.prisma,req,id,body);}
 @Roles('PARTICIPANT') @Header('Cache-Control','no-store') @Get('regional-staff/judge/measurement-capture-capability')
 capability(@Req() req:AuthenticatedRequest,@Query() q:Record<string,unknown>){noQuery(q);return readMeasurementCapability(this.prisma,req);}
 @Roles('PARTICIPANT') @Header('Cache-Control','no-store') @Get('regional-staff/judge/measurement-candidates/number/:number')
 sticker(@Req() req:AuthenticatedRequest,@Param('number') number:string,@Query() q:Record<string,unknown>){noQuery(q);return readMeasurementSticker(this.prisma,req,number);}
 @Roles('PARTICIPANT') @Header('Cache-Control','no-store') @Get('regional-staff/judge/measurement-candidates/operations/:operationId')
 receipt(@Req() req:AuthenticatedRequest,@Param('operationId') operationId:string,@Query() q:Record<string,unknown>){noQuery(q);return readMeasurementOperationReceipt(this.prisma,req,operationId);}
 @Roles('PARTICIPANT') @Header('Cache-Control','no-store') @HttpCode(200) @Post('regional-staff/judge/measurement-candidates')
 capture(@Req() req:AuthenticatedRequest,@Body() body:unknown,@Query() q:Record<string,unknown>){noQuery(q);return writeMeasurementCandidate(this.prisma,req,body);}
}
