import {Controller,Get,Header,Param,Query,Req} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Roles} from '../auth/roles.decorator';
import {PrismaService} from '../prisma/prisma.service';
import {readNationalMeasurementQueue,readNationalMeasurementDetail} from './national-measurement-review';
@Controller('competition-contexts/admin/national-measurements')
export class NationalMeasurementReviewController{
 constructor(private readonly prisma:PrismaService){}
 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @Get()
 list(@Req() req:AuthenticatedRequest,@Query() q:Record<string,unknown>){return readNationalMeasurementQueue(this.prisma,req,q);}
 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @Get(':operationId')
 detail(@Req() req:AuthenticatedRequest,@Param('operationId') operationId:string,@Query() q:Record<string,unknown>){return readNationalMeasurementDetail(this.prisma,req,operationId,q);}
}
