import { BadRequestException, Body, Controller, Get, Header, Param, Patch, Post, Put, Query, Req } from '@nestjs/common';
import type { AuthenticatedRequest } from '../auth/authenticated-request';
import { Public } from '../auth/public.decorator';
import { Roles } from '../auth/roles.decorator';
import { CompetitionContextsService } from './competition-contexts.service';

function noQuery(query:Record<string,unknown>){
 if(Object.keys(query).length)throw new BadRequestException('Параметры запроса не поддерживаются');
}
@Controller('competition-contexts')
export class CompetitionContextsController {
  constructor(private readonly contexts: CompetitionContextsService) {}

  @Public()
  @Header('Cache-Control', 'no-store')
  @Get('public')
  publicCatalog() {
    return this.contexts.publicCatalog();
  }

  @Roles('ADMIN')
  @Header('Cache-Control', 'no-store')
  @Get('admin/catalog')
  adminCatalog(@Req() req:AuthenticatedRequest,@Query() query:Record<string,unknown>){
   noQuery(query);return this.contexts.adminCatalog(req.user);
  }

  @Roles('ADMIN')
  @Header('Cache-Control', 'no-store')
  @Post('admin/drafts')
  createDraft(@Req() req:AuthenticatedRequest,@Query() query:Record<string,unknown>,@Body() body:unknown){
   noQuery(query);return this.contexts.createDraft(req.user,body);
  }

  @Roles('ADMIN')
  @Header('Cache-Control', 'no-store')
  @Get('admin/seasons/catalog')
  scopedSeasonCatalog(@Req() req:AuthenticatedRequest,@Query() query:Record<string,unknown>){
   if(Object.keys(query).length!==2||!Object.hasOwn(query,'seriesCode')||!Object.hasOwn(query,'page')||typeof query.seriesCode!=='string'||typeof query.page!=='string'||!/^(?:[1-9]\d{0,4}|100000)$/.test(query.page))throw new BadRequestException('Укажите точную спортивную серию и страницу');
   return this.contexts.scopedSeasonCatalog(req.user,{seriesCode:query.seriesCode,page:Number(query.page)});
  }

  @Roles('ADMIN')
  @Header('Cache-Control', 'no-store')
  @Get('admin/seasons/preflight')
  seasonYearPreflight(@Req() req:AuthenticatedRequest,@Query() query:Record<string,unknown>){
   if(Object.keys(query).length!==2||!Object.hasOwn(query,'seriesCode')||!Object.hasOwn(query,'year')||typeof query.seriesCode!=='string'||typeof query.year!=='string'||!/^\d{4}$/.test(query.year))throw new BadRequestException('Укажите точный код спортивной серии и год');
   return this.contexts.seasonYearPreflight(req.user,{seriesCode:query.seriesCode,year:Number(query.year)});
  }

  @Roles('ADMIN')
  @Header('Cache-Control', 'no-store')
  @Post('admin/seasons/drafts')
  createSeasonDraft(@Req() req:AuthenticatedRequest,@Query() query:Record<string,unknown>,@Body() body:unknown){
   noQuery(query);return this.contexts.createSeasonDraft(req.user,body,req.ip);
  }

  @Roles('ADMIN')
  @Header('Cache-Control', 'no-store')
  @Patch('admin/drafts/:countryCode')
  editDraft(@Req() req:AuthenticatedRequest,@Param('countryCode') countryCode:string,@Query() query:Record<string,unknown>,@Body() body:unknown){
   noQuery(query);return this.contexts.editDraft(req.user,countryCode,body);
  }
  @Roles('ADMIN')
  @Header('Cache-Control', 'no-store')
  @Post('admin/stages/drafts')
  createStageDraft(@Req() req:AuthenticatedRequest,@Query() query:Record<string,unknown>,@Body() body:unknown){
   noQuery(query);return this.contexts.createStageDraft(req.user,body,req.ip);
  }

  @Roles('ADMIN')
  @Header('Cache-Control', 'no-store')
  @Get('admin/stages/:stageId/host-country')
  getStageHostCountry(@Req() req:AuthenticatedRequest,@Param('stageId') stageId:string,@Query() query:Record<string,unknown>){
   noQuery(query);return this.contexts.getStageHostCountry(req.user,stageId);
  }
  @Roles('ADMIN')
  @Header('Cache-Control', 'no-store')
  @Put('admin/stages/:stageId/host-country')
  setStageHostCountry(@Req() req:AuthenticatedRequest,@Param('stageId') stageId:string,@Query() query:Record<string,unknown>,@Body() body:unknown){
   noQuery(query);return this.contexts.setStageHostCountry(req.user,stageId,body);
  }

}
