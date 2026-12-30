import {BadRequestException,Body,Controller,Get,Header,HttpCode,Param,Post,Query,Req} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Roles} from '../auth/roles.decorator';
import {PrismaService} from '../prisma/prisma.service';
import {readCurrentRegionalStaffActivationHold,writeRegionalStaffActivationHold} from './regional-staff-activation-hold';
function noQuery(query:Record<string,unknown>){if(Object.keys(query).length)throw new BadRequestException('Параметры запроса не поддерживаются');}
/** Explicitly named HOLD API. Operator-disabled by default; no activation endpoint. */
@Controller('competition-contexts/admin/regional-staff/users/:userId/activation-hold')
export class RegionalStaffActivationHoldController{
 constructor(private readonly prisma:PrismaService){}
 @Roles('ADMIN')
 @Header('Cache-Control','no-store')
 @Get()
 read(@Req() req:AuthenticatedRequest,@Param('userId') userId:string,@Query() query:Record<string,unknown>){noQuery(query);return readCurrentRegionalStaffActivationHold(this.prisma,req.user,userId);}
 @Roles('ADMIN')
 @Header('Cache-Control','no-store')
 @HttpCode(200)
 @Post()
 append(@Req() req:AuthenticatedRequest,@Param('userId') userId:string,@Query() query:Record<string,unknown>,@Body() body:unknown){noQuery(query);return writeRegionalStaffActivationHold(this.prisma,req.user,userId,body);}
}
