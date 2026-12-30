import { sportScopeFromQuery } from '../common/sporting-scope';
import { Body, Controller, Get, Header, Param, Post, Query, Req } from '@nestjs/common';
import type { AuthenticatedRequest } from '../auth/authenticated-request';
import { Public } from '../auth/public.decorator';
import { Roles } from '../auth/roles.decorator';
import { SeasonClassificationsService } from './season-classifications.service';

@Controller('sport-achievements/classifications')
export class SeasonClassificationsController {
  constructor(private readonly service: SeasonClassificationsService) {}

  @Get()
  @Public()
  @Header('Cache-Control', 'no-store')
  publicList(@Query() query: Record<string, unknown>) {
    return this.service.publicList(query);
  }

  @Get('me')
  @Roles('PARTICIPANT')
  @Header('Cache-Control', 'no-store')
  own(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    return this.service.publicList(query, req.user);
  }

  @Get('editions')
  @Roles('ADMIN')
  @Header('Cache-Control', 'no-store')
  editions(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    return this.service.editions(req.user, query);
  }

  @Get(':id/history')
  @Roles('ADMIN')
  @Header('Cache-Control', 'no-store')
  history(@Req() req: AuthenticatedRequest, @Param('id') id: string,
    @Query() sportQuery: Record<string, unknown> = {},
  ) {
    return this.service.history(req.user, id,sportScopeFromQuery(sportQuery));
  }

  @Post('preview')
  @Roles('ADMIN')
  preview(@Req() req: AuthenticatedRequest, @Body() body: Record<string, unknown>, @Query() sportQuery: Record<string, unknown> = {}) {
    return this.service.preview(req.user, body,sportScopeFromQuery(sportQuery));
  }

  @Post(':id/publish')
  @Roles('ADMIN')
  publish(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: Record<string, unknown>, @Query() sportQuery: Record<string, unknown> = {}) {
    return this.service.publish(req.user, id, body,sportScopeFromQuery(sportQuery));
  }

  @Post(':id/withdraw')
  @Roles('ADMIN')
  withdraw(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: Record<string, unknown>, @Query() sportQuery: Record<string, unknown> = {}) {
    return this.service.withdraw(req.user, id, body,sportScopeFromQuery(sportQuery));
  }
}
