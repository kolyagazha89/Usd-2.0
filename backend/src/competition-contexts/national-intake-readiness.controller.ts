import {BadRequestException,Body,Controller,Header,HttpCode,Post,Query,Req} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Roles} from '../auth/roles.decorator';
import {PrismaService} from '../prisma/prisma.service';
import {readNationalIntakeLookup,readNationalIntakeReadiness} from './national-intake-readiness';
@Controller('competition-contexts')
export class NationalIntakeReadinessController {
 constructor(private readonly prisma:PrismaService){}
 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @HttpCode(200) @Post('admin/national-registration-intake/readiness')
 preview(@Req() req:AuthenticatedRequest,@Query() query:Record<string,unknown>,@Body() body:unknown){if(Object.keys(query).length)throw new BadRequestException('Параметры запроса не поддерживаются');return readNationalIntakeReadiness(this.prisma,req,body);}
 @Roles('ADMIN') @Header('Cache-Control','private, no-store') @HttpCode(200) @Post('admin/national-registration-intake/lookup')
 lookup(@Req() req:AuthenticatedRequest,@Query() query:Record<string,unknown>,@Body() body:unknown){if(Object.keys(query).length)throw new BadRequestException('Параметры запроса не поддерживаются');return readNationalIntakeLookup(this.prisma,req,body);}
}
