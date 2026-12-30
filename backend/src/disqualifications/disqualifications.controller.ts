import {requireRussianSportScope} from '../common/sporting-scope';
import {
  BadRequestException,
  Body,
  Req,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import type { AuthenticatedRequest } from '../auth/authenticated-request';

import { DisqualificationsService } from './disqualifications.service';
import { Roles } from '../auth/roles.decorator';
import { CreateDisqualificationDto, RevokeDisqualificationDto } from './dto/disqualification.dto';

// `scope` is the sanction kind, not a series/country. An explicit sportSeries
// is only a capability assertion; it never narrows a global FORMAT sanction.
function requireSanctionSportSeries(query:Record<string,unknown>={}) {
  if(Object.keys(query).some(key=>key!=='sportSeries'&&/^sportSeries(?:$|\[|\.)/i.test(key)))throw new BadRequestException('Неверный параметр спортивной серии');
  requireRussianSportScope(query.sportSeries);
}

@Controller('disqualifications')
@Roles('ADMIN')
export class DisqualificationsController {
  constructor(
    private readonly disqualificationsService: DisqualificationsService,
  ) {}

  /** A participant cannot choose whose disciplinary record to read. */
  @Get('me')
  @Roles('PARTICIPANT', 'ADMIN')
  listActiveForOwnProfile(@Req() request: AuthenticatedRequest) {
    return this.disqualificationsService.listActiveForOwnProfile(
      request.user.participantId,
    );
  }

  @Get()
  findAll(
    @Query('participantId')
    participantId?: string,

    @Query('scope')
    scope?: 'STAGE' | 'SEASON' | 'FORMAT',

    @Query('status')
    status?: 'ACTIVE' | 'REVOKED',

    @Query('stageId')
    stageId?: string,

    @Query('seasonId')
    seasonId?: string,

    @Query('search')
    search?: string,
    @Query() sportQuery: Record<string,unknown>={},
  ) {
    requireSanctionSportSeries(sportQuery);
    return this.disqualificationsService.findAll({
      participantId,
      scope,
      status,
      stageId,
      seasonId,
      search,
    });
  }

  @Get('participant/:participantId/stage/:stageId')
  getActiveForParticipantAtStage(
    @Param('participantId')
    participantId: string,

    @Param('stageId')
    stageId: string,
    @Query() sportQuery: Record<string,unknown>={},
  ) {
    requireSanctionSportSeries(sportQuery);
    return this.disqualificationsService.getActiveForParticipantAtStage(
      participantId,
      stageId,
    );
  }

  @Get('result/:resultId')
  getResultDisqualifications(
    @Param('resultId')
    resultId: string,
    @Query() sportQuery: Record<string,unknown>={},
  ) {
    requireSanctionSportSeries(sportQuery);
    return this.disqualificationsService.getResultDisqualifications(
      resultId,
    );
  }

  @Get(':id')
  findOne(
    @Param('id')
    id: string,
    @Query() sportQuery: Record<string,unknown>={},
  ) {
    requireSanctionSportSeries(sportQuery);
    return this.disqualificationsService.findOne(id);
  }

  @Roles('ADMIN')
  @Post()
  create(
    @Req() request: AuthenticatedRequest,
    @Body() body: CreateDisqualificationDto,
    @Query() sportQuery: Record<string,unknown>={},
  ) {
    requireSanctionSportSeries(sportQuery);
    return this.disqualificationsService.create({ ...body, issuedByUserId: request.user.sub });
  }

  @Roles('ADMIN')
  @Patch(':id/revoke')
  revoke(
    @Param('id')
    id: string,

    @Req() request: AuthenticatedRequest,

    @Body() body: RevokeDisqualificationDto,
    @Query() sportQuery: Record<string,unknown>={},
  ) {
    requireSanctionSportSeries(sportQuery);
    return this.disqualificationsService.revoke(id, {
      ...body,
      revokedByUserId: request.user.sub,
    });
  }
}