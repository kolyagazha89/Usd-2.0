import { requireRussianSportScope, sportScopeFromQuery } from '../common/sporting-scope';
import {
  Controller,
  DefaultValuePipe,
  Get,
  Param,
  ParseIntPipe,
  Query,
} from '@nestjs/common';

import { Roles } from '../auth/roles.decorator';
import { StatisticsService } from './statistics.service';
import { SeasonReportsService } from './season-reports.service';
import { DataQualityService } from '../data-quality/data-quality.service';
import { AuditService } from '../common/audit/audit.service';

@Controller('statistics')
@Roles('ADMIN')
export class StatisticsController {
  constructor(
    private readonly statisticsService: StatisticsService,
    private readonly seasonReportsService: SeasonReportsService,
    private readonly dataQualityService: DataQualityService,
    private readonly auditService: AuditService,
  ) {}

  @Get('audit')
  @Roles('ADMIN')
  getAudit(
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page = 1,
    @Query('limit', new DefaultValuePipe(50), ParseIntPipe) limit = 50,
    @Query('entity') entity?: string,
    @Query('action') action?: string,
    @Query('search') search?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.auditService.list({ page, limit, entity, action, search, from, to });
  }

  @Get('data-quality/report')
  @Roles('ADMIN')
  getDataQualityReport() {
    return this.dataQualityService.getReport();
  }

  @Get('season-report/:seasonId')
  getSeasonReport(
    @Param('seasonId') seasonId:string,@Query('compare') compare?:string,@Query('stages') stages?:string,
    @Query('direction') directionId?:string,@Query('class') classId?:string,@Query('team') teamId?:string,
    @Query() sportQuery: Record<string, unknown> = {},
  ){
    requireRussianSportScope(sportScopeFromQuery(sportQuery));
    return this.seasonReportsService.getReport(seasonId,compare,stages,{directionId,classId,teamId});
  }

  @Get('dashboard')
  getDashboard(
    @Query() sportQuery: Record<string, unknown> = {},
  ) {
    requireRussianSportScope(sportScopeFromQuery(sportQuery));
    return this.statisticsService.getDashboard();
  }

  @Get('overview')
  getOverview(
    @Query() sportQuery: Record<string, unknown> = {},
  ) {
    requireRussianSportScope(sportScopeFromQuery(sportQuery));
    return this.statisticsService.getOverview();
  }

  @Get('participants')
  getParticipants(
    @Query('search') search?: string,
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page = 1,
    @Query('limit', new DefaultValuePipe(25), ParseIntPipe) limit = 25,
    @Query() sportQuery: Record<string, unknown> = {},
  ) {
    requireRussianSportScope(sportScopeFromQuery(sportQuery));
    return this.statisticsService.getParticipants({
      search,
      page,
      limit,
    });
  }

  @Get('participants/:participantId')
  getParticipant(
    @Param('participantId') participantId: string,
    @Query() sportQuery: Record<string, unknown> = {},
  ) {
    requireRussianSportScope(sportScopeFromQuery(sportQuery));
    return this.statisticsService.getParticipant(participantId);
  }

  @Get('stages/:stageId')
  getStage(
    @Param('stageId') stageId: string,
    @Query() sportQuery: Record<string, unknown> = {},
  ) {
    requireRussianSportScope(sportScopeFromQuery(sportQuery));
    return this.statisticsService.getStage(stageId);
  }

  @Get('classes/:classId')
  getClass(
    @Param('classId') classId: string,
    @Query() sportQuery: Record<string, unknown> = {},
  ) {
    requireRussianSportScope(sportScopeFromQuery(sportQuery));
    return this.statisticsService.getClass(classId);
  }

  @Get('cars/:carId')
  getCar(
    @Param('carId') carId: string,
    @Query() sportQuery: Record<string, unknown> = {},
  ) {
    requireRussianSportScope(sportScopeFromQuery(sportQuery));
    return this.statisticsService.getCar(carId);
  }

  @Get('seasons/:seasonId/analytics')
  getSeasonAnalytics(@Param('seasonId') seasonId: string,
    @Query() sportQuery: Record<string, unknown> = {},
  ) {
    requireRussianSportScope(sportScopeFromQuery(sportQuery));
    return this.statisticsService.getSeasonAnalytics(seasonId);
  }

  @Get('seasons/:seasonId')
  getSeason(
    @Param('seasonId') seasonId: string,
    @Query() sportQuery: Record<string, unknown> = {},
  ) {
    requireRussianSportScope(sportScopeFromQuery(sportQuery));
    return this.statisticsService.getSeason(seasonId);
  }
}
