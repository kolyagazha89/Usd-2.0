import { Body, Controller, Get, Header, Param, Post, Query, Req } from '@nestjs/common';
import type { AuthenticatedRequest } from '../auth/authenticated-request';
import { Roles } from '../auth/roles.decorator';
import { Public } from '../auth/public.decorator';
import { SportAchievementsService } from './sport-achievements.service';

@Controller('sport-achievements')
export class SportAchievementsController {
  constructor(private readonly achievements: SportAchievementsService) {}

  @Public()
  @Header('Cache-Control', 'no-store')
  @Get()
  list(@Query() query: Record<string, unknown>) {
    return this.achievements.list(query);
  }

  @Public()
  @Header('Cache-Control', 'no-store')
  @Get('filters')
  filters(@Query() query: Record<string, unknown> = {}) {
    return this.achievements.filters(query);
  }

  @Public()
  @Header('Cache-Control', 'no-store')
  @Get('highlights')
  highlights(@Query() query: Record<string, unknown>) {
    return this.achievements.highlights(query);
  }

  @Public()
  @Header('Cache-Control', 'no-store')
  @Get('totals')
  totals(@Query() query: Record<string, unknown>) {
    return this.achievements.totals(query);
  }

  @Roles('PARTICIPANT')
  @Header('Cache-Control', 'no-store')
  @Get('me')
  own(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    return this.achievements.forOwner(req.user, query);
  }

  @Roles('ADMIN')
  @Post('admin/recheck')
  recheck(@Req() req: AuthenticatedRequest, @Body() query: Record<string, unknown>) {
    return this.achievements.recheck(req.user, query);
  }

  @Public()
  @Header('Cache-Control', 'no-store')
  @Get('athlete/:id')
  athlete(@Param('id') id: string, @Query() query: Record<string, unknown>) {
    return this.achievements.forAthlete(id, query);
  }
}
