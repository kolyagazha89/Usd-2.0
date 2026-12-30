import { Body, Controller, Get, Header, Param, Patch, Query, Req } from '@nestjs/common';
import { sportScopeFromQuery, requireRussianSportScope } from '../common/sporting-scope';
import { RecordsService } from './records.service';
import { Public } from '../auth/public.decorator';
import { Roles } from '../auth/roles.decorator';
import type { AuthenticatedRequest } from '../auth/authenticated-request';

@Controller('records')
export class RecordsController {
  constructor(private readonly recordsService: RecordsService) {}

  @Public()
  @Header('Cache-Control','no-store')
  @Get()
  findAll(@Query() query: Record<string,unknown> = {}) {
    return this.recordsService.findAll(sportScopeFromQuery(query));
  }

  @Public()
  @Header('Cache-Control','no-store')
  @Get('current')
  findCurrent(@Query() query: Record<string,unknown> = {}) {
    const {classId}=query;
    return this.recordsService.findCurrent(typeof classId === 'string' ? classId : undefined, sportScopeFromQuery(query));
  }

  @Public()
  @Header('Cache-Control','no-store')
  @Get('class/:classId')
  findByClass(@Param('classId') classId: string,@Query() query: Record<string,unknown> = {}) {
    return this.recordsService.findByClass(classId, sportScopeFromQuery(query));
  }

  @Public()
  @Header('Cache-Control','no-store')
  @Get('season/:seasonId')
  findBySeason(@Param('seasonId') seasonId: string,@Query() query: Record<string,unknown> = {}) {
    return this.recordsService.findBySeason(seasonId, sportScopeFromQuery(query));
  }

  @Roles('ADMIN')
  @Header('Cache-Control','no-store')
  @Get('admin/current')
  findCurrentAdmin(@Query() query:Record<string,unknown>={}) {
    return this.recordsService.findCurrentAdmin(sportScopeFromQuery(query));
  }

  @Roles('ADMIN')
  @Header('Cache-Control','no-store')
  @Get('admin/history')
  findAllAdmin(@Query() query:Record<string,unknown>={}) {
    return this.recordsService.findAllAdmin(sportScopeFromQuery(query));
  }

  @Roles('ADMIN')
  @Header('Cache-Control','no-store')
  @Get('admin/forensic')
  findForensicAdmin(@Req() req:AuthenticatedRequest) {
    return this.recordsService.findForensicAdmin(req);
  }

  @Roles('ADMIN')
  @Get('admin/candidates')
  findManualCandidates(@Query('classId') classId: string,@Query() query:Record<string,unknown>={}) {
    return this.recordsService.findManualCandidates(classId,sportScopeFromQuery(query));
  }

  @Roles('ADMIN')
  @Patch('admin/:id/assign')
  updateManualRecord(
    @Param('id') id: string,
    @Body() body: { resultId: string; notes?: string | null; scope?:unknown },
    @Req() req: AuthenticatedRequest,
    @Query() query:Record<string,unknown>={},
  ) {
    return this.recordsService.updateManualRecord(id, body.resultId, body.notes, req,requireRussianSportScope(sportScopeFromQuery(query),sportScopeFromQuery(body)));
  }

  @Public()
  @Header('Cache-Control','no-store')
  @Get(':id')
  findOne(@Param('id') id: string,@Query() query: Record<string,unknown> = {}) {
    return this.recordsService.findOne(id, sportScopeFromQuery(query));
  }
}
