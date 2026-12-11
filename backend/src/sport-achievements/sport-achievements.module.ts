import { Module } from '@nestjs/common';
import { SportAchievementsController } from './sport-achievements.controller';
import { SportAchievementsService } from './sport-achievements.service';

import { SeasonClassificationsController } from './season-classifications.controller';
import { SeasonClassificationsService } from './season-classifications.service';

@Module({
  controllers: [SportAchievementsController, SeasonClassificationsController],
  providers: [SportAchievementsService, SeasonClassificationsService],
})
export class SportAchievementsModule {}
