import {
  Body,
  ConflictException,
  Controller,
  Header,
  Get,
  Param,
  Patch,
  Post,
  Req,
  Query,
} from '@nestjs/common';

import { sportScopeFromQuery, requireRussianSportScope } from '../common/sporting-scope';
import { ResultsService } from './results.service';
import { Roles } from '../auth/roles.decorator';
import { Public } from '../auth/public.decorator';
import { CreateResultDto, UpdateResultDto, PreviewBassRaceTextDto, CommitBassRaceTextDto } from './dto/result.dto';
import { BassRaceTextImportService } from './bassrace-text-import.service';
import { DeleteResultDto } from './dto/delete-result.dto';
import { ResultDeletionService } from './result-deletion.service';
import type { AuthenticatedRequest } from '../auth/authenticated-request';

@Controller('results')
export class ResultsController {
  constructor(
    private readonly resultsService: ResultsService,
    private readonly resultDeletionService: ResultDeletionService,
    private readonly bassRaceTextImport: BassRaceTextImportService,
  ) {}

  @Roles('ADMIN')
  @Post('admin/bassrace/preview')
  previewBassRace(@Body() body: PreviewBassRaceTextDto,@Query() query:Record<string,unknown>={}) {
    requireRussianSportScope(sportScopeFromQuery(query),body.scope);
    return this.bassRaceTextImport.preview(body.stageId, body.text);
  }

  @Roles('ADMIN')
  @Post('admin/bassrace/commit')
  commitBassRace(@Body() body: CommitBassRaceTextDto, @Req() request: AuthenticatedRequest,@Query() query:Record<string,unknown>={}) {
    requireRussianSportScope(sportScopeFromQuery(query),body.scope);
    if (body.confirmed !== true) throw new ConflictException('Подтвердите сохранение протокола BassRace');
    return this.bassRaceTextImport.commit(body.stageId, body.text, body.previewHash, request);
  }

  // Unpublished on-site measurements are visible ONLY from the venue LAN.
  @Public()
  @Header('Cache-Control', 'no-store, max-age=0')
  @Get('venue-live')
  venueLive(@Query() query: Record<string,unknown> = {}) {
    return this.resultsService.findVenueLive(sportScopeFromQuery(query));
  }

  @Public()
  @Get('stage/:stageId')
  @Header('Cache-Control','no-store')
  findByStage(@Param('stageId') stageId: string, @Query() query: Record<string,unknown> = {}) {
    return this.resultsService.findByStage(stageId, sportScopeFromQuery(query));
  }

  @Roles('ADMIN')
  @Get('admin/stage/:stageId')
  findByStageAdmin(@Param('stageId') stageId: string, @Query() query: Record<string,unknown> = {}) {
    return this.resultsService.findByStageAdmin(stageId, sportScopeFromQuery(query));
  }

  @Public()
  @Get('registration/:registrationId')
  @Header('Cache-Control','no-store')
  findByRegistration(
    @Param('registrationId') registrationId: string,
    @Query() query: Record<string,unknown> = {},
  ) {
    return this.resultsService.findByRegistration(registrationId, sportScopeFromQuery(query));
  }

  @Public()
  @Get('registration-class/:registrationClassId')
  @Header('Cache-Control','no-store')
  findByRegistrationClass(
    @Param('registrationClassId') registrationClassId: string,
    @Query() query: Record<string,unknown> = {},
  ) {
    return this.resultsService.findByRegistrationClass(
      registrationClassId, sportScopeFromQuery(query),
    );
  }

  @Roles('ADMIN')
  @Get('admin/:id')
  findOneAdmin(@Param('id') id: string, @Query() query: Record<string,unknown> = {}) {
    return this.resultsService.findOneAdmin(id, sportScopeFromQuery(query));
  }

  @Public()
  @Header('Cache-Control', 'no-store')
  @Get('season-board')
  publicSeasonBoard(@Query() query: Record<string,unknown> = {}) {
    const {year,class:group,offset}=query;
    return this.resultsService.publicSeasonBoard(typeof year==='string'?year:year===undefined?undefined:'invalid', typeof group === 'string' ? group.slice(0,100) : undefined, Number(offset), sportScopeFromQuery(query));
  }

  @Public()
  @Get(':id')
  @Header('Cache-Control','no-store')
  findOne(@Param('id') id: string, @Query() query: Record<string,unknown> = {}) {
    return this.resultsService.findOne(id, sportScopeFromQuery(query));
  }

  @Roles('ADMIN')
  @Post()
  create(
    @Body() body: CreateResultDto,
    @Req() request: AuthenticatedRequest,
    @Query() query:Record<string,unknown>={},
  ) {
    return this.resultsService.create(body, request,sportScopeFromQuery(query));
  }

  @Roles('ADMIN')
  @Post(':id/delete')
  delete(
    @Param('id') id: string,
    @Body() body: DeleteResultDto,
    @Req() request: AuthenticatedRequest,
    @Query() query:Record<string,unknown>={},
  ) {
    return this.resultDeletionService.delete(id, body, request,sportScopeFromQuery(query));
  }

  @Roles('ADMIN')
  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() body: UpdateResultDto,
    @Req() request: AuthenticatedRequest,
    @Query() query:Record<string,unknown>={},
  ) {
    return this.resultsService.update(id, body, request,sportScopeFromQuery(query));
  }
}
