import {BadRequestException,Body,Controller,Get,Header,HttpCode,Post,Query,Req} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Roles} from '../auth/roles.decorator';
import {PrismaService} from '../prisma/prisma.service';
import {capabilityNationalIntakeV2,detailsNationalIntakeV2,lookupNationalIntakeV2,optionsNationalIntakeSelfV2,paymentNationalIntakeV2,quoteNationalIntakeV2,registerNationalIntakeV2} from './national-intake-v2';
const noQuery=(q:Record<string,unknown>)=>{if(Object.keys(q).length)throw new BadRequestException('Параметры запроса не поддерживаются');};
@Controller('competition-contexts/partner/national-intake')
@Roles('PARTICIPANT')
export class NationalIntakeV2Controller{
 constructor(private readonly db:PrismaService){}
 @Header('Cache-Control','private, no-store') @Get('capability') capability(@Req() req:AuthenticatedRequest,@Query() q:Record<string,unknown>){if(Object.keys(q).length!==1||typeof q.stageId!=='string')throw new BadRequestException('Требуется этап');return capabilityNationalIntakeV2(this.db,req,q.stageId);}
 @Header('Cache-Control','private, no-store') @HttpCode(200) @Post('lookup') lookup(@Req() req:AuthenticatedRequest,@Query() q:Record<string,unknown>,@Body() b:unknown){noQuery(q);return lookupNationalIntakeV2(this.db,req,b);}
 @Header('Cache-Control','private, no-store') @HttpCode(200) @Post('quote') quote(@Req() req:AuthenticatedRequest,@Query() q:Record<string,unknown>,@Body() b:unknown){noQuery(q);return quoteNationalIntakeV2(this.db,req,b);}
 @Header('Cache-Control','private, no-store') @HttpCode(200) @Post('register') register(@Req() req:AuthenticatedRequest,@Query() q:Record<string,unknown>,@Body() b:unknown){noQuery(q);return registerNationalIntakeV2(this.db,req,b);}
 @Header('Cache-Control','private, no-store') @HttpCode(200) @Post('details') details(@Req() req:AuthenticatedRequest,@Query() q:Record<string,unknown>,@Body() b:unknown){noQuery(q);return detailsNationalIntakeV2(this.db,req,b);}
 @Header('Cache-Control','private, no-store') @HttpCode(200) @Post('payment') payment(@Req() req:AuthenticatedRequest,@Query() q:Record<string,unknown>,@Body() b:unknown){noQuery(q);return paymentNationalIntakeV2(this.db,req,b);}
}
@Controller('competition-contexts/national-intake/me')
@Roles('PARTICIPANT')
export class NationalIntakeSelfV2Controller{
 constructor(private readonly db:PrismaService){}
 @Header('Cache-Control','private, no-store') @Get('options') options(@Req() req:AuthenticatedRequest,@Query() q:Record<string,unknown>){if(Object.keys(q).length!==1||typeof q.stageId!=='string')throw new BadRequestException('Требуется этап');return optionsNationalIntakeSelfV2(this.db,req,q.stageId);}
 @Header('Cache-Control','private, no-store') @HttpCode(200) @Post('quote') quote(@Req() req:AuthenticatedRequest,@Query() q:Record<string,unknown>,@Body() b:unknown){noQuery(q);return quoteNationalIntakeV2(this.db,req,b,true);}
 @Header('Cache-Control','private, no-store') @HttpCode(200) @Post('register') register(@Req() req:AuthenticatedRequest,@Query() q:Record<string,unknown>,@Body() b:unknown){noQuery(q);return registerNationalIntakeV2(this.db,req,b,true);}
}
