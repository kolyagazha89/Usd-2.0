import {Controller,Get,Header,Query} from '@nestjs/common';
import {Public} from '../auth/public.decorator';
import {PrismaService} from '../prisma/prisma.service';
import {publicCalendarCatalog,publicCalendarSeasons,publicCalendarStages} from './scoped-public-read-preview';
import type {PublicCalendarCatalogResponse,PublicCalendarSeasonsResponse,PublicCalendarStagesResponse} from './public-calendar-v1.contract';

/** Separate future calendar capability, never legacy RU or full sporting access. */
@Controller('competition-contexts/public/calendar-v1')
export class PublicCalendarV1Controller {
 constructor(private readonly prisma:PrismaService){}
 @Public()
 @Header('Cache-Control','no-store')
 @Get('catalog')
 catalog(@Query() raw:unknown):Promise<PublicCalendarCatalogResponse>{return publicCalendarCatalog(this.prisma,raw);}
 @Public()
 @Header('Cache-Control','no-store')
 @Get('seasons')
 seasons(@Query() raw:unknown):Promise<PublicCalendarSeasonsResponse>{return publicCalendarSeasons(this.prisma,raw);}
 @Public()
 @Header('Cache-Control','no-store')
 @Get('stages')
 stages(@Query() raw:unknown):Promise<PublicCalendarStagesResponse>{return publicCalendarStages(this.prisma,raw);}
}
