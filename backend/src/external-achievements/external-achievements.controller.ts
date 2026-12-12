import { Body, Controller, Get, Header, Param, Patch, Post, Query, Req } from '@nestjs/common';
import type { AuthenticatedRequest } from '../auth/authenticated-request';
import { Public } from '../auth/public.decorator';
import { Roles } from '../auth/roles.decorator';
import { ExternalAchievementsService } from './external-achievements.service';

@Controller()
export class ExternalAchievementsController {
  constructor(private readonly achievements: ExternalAchievementsService) {}

  @Public()
  @Header('Cache-Control', 'no-store')
  @Get('external-achievements/athlete/:participantId')
  public(@Param('participantId') id: string, @Query('cursor') cursor?: string) {
    return this.achievements.listPublic(id, cursor);
  }

  @Roles('PARTICIPANT')
  @Header('Cache-Control', 'no-store')
  @Get('external-achievements/me')
  list(@Req() req: AuthenticatedRequest, @Query('cursor') cursor?: string) {
    return this.achievements.listOwn(req.user, cursor);
  }

  @Roles('PARTICIPANT')
  @Post('external-achievements/me')
  submit(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.achievements.submit(req.user, body);
  }

  @Roles('PARTICIPANT')
  @Patch('external-achievements/me/:id')
  resubmit(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.achievements.resubmit(req.user, id, body);
  }

  @Roles('PARTICIPANT')
  @Patch('external-achievements/me/:id/visibility')
  visibility(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.achievements.changeVisibility(req.user, id, body);
  }

  @Roles('ADMIN')
  @Header('Cache-Control', 'no-store')
  @Get('admin/external-achievements')
  listAdmin(@Req() req: AuthenticatedRequest, @Query('status') status?: string, @Query('cursor') cursor?: string, @Query('q') search?: string) {
    return this.achievements.listAdmin(req.user, status, cursor, search);
  }

  @Roles('ADMIN')
  @Header('Cache-Control', 'no-store')
  @Get('admin/external-achievements/:id/history')
  history(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Query('cursor') cursor?: string) {
    return this.achievements.history(req.user, id, cursor);
  }

  @Roles('ADMIN')
  @Patch('admin/external-achievements/:id/review')
  review(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.achievements.review(req.user, id, body);
  }
}
