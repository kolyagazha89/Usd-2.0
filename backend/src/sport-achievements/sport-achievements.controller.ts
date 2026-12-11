import { Controller, Get, Header, Param, Query } from '@nestjs/common';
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
  filters() {
    return this.achievements.filters();
  }

  @Public()
  @Header('Cache-Control', 'no-store')
  @Get('athlete/:id')
  athlete(@Param('id') id: string, @Query() query: Record<string, unknown>) {
    return this.achievements.forAthlete(id, query);
  }
}
