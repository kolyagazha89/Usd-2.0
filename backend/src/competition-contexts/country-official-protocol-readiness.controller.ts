import {BadRequestException,Controller,Get,Header,Param,Query,Req} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Roles} from '../auth/roles.decorator';
import {PrismaService} from '../prisma/prisma.service';
import {readCountryOfficialProtocolReadiness} from './country-official-protocol-readiness';
@Controller('competition-contexts')
export class CountryOfficialProtocolReadinessController {
 constructor(private readonly prisma:PrismaService){}
 @Roles('PARTICIPANT') @Header('Cache-Control','private, no-store, max-age=0') @Get('partner/stages/:stageId/official-protocol-readiness')
 read(@Req() req:AuthenticatedRequest,@Param('stageId') stageId:string,@Query() query:Record<string,unknown>){if(Object.keys(query).length)throw new BadRequestException('Параметры запроса не поддерживаются');return readCountryOfficialProtocolReadiness(this.prisma,req,stageId);}
}
