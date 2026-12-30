import {Controller,Get,Header,Query,Req} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Roles} from '../auth/roles.decorator';
import {PrismaService} from '../prisma/prisma.service';
import {previewPublicCalendar,previewPublicSeasons} from './scoped-public-read-preview';

/** Deliberately separate ADMIN preview route; existing public paths stay RU. */
@Controller('competition-contexts/admin/public-read-preview')
export class ScopedPublicReadPreviewController {
 constructor(private readonly prisma:PrismaService){}
 @Roles('ADMIN')
 @Header('Cache-Control','private, no-store')
 @Get('seasons')
 seasons(@Req() req:AuthenticatedRequest,@Query() query:Record<string,unknown>){return previewPublicSeasons(this.prisma,req.user,query);}
 @Roles('ADMIN')
 @Header('Cache-Control','private, no-store')
 @Get('calendar')
 calendar(@Req() req:AuthenticatedRequest,@Query() query:Record<string,unknown>){return previewPublicCalendar(this.prisma,req.user,query);}
}
