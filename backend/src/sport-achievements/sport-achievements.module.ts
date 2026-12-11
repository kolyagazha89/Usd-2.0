import { Module } from '@nestjs/common';
import { SportAchievementsController } from './sport-achievements.controller';
import { SportAchievementsService } from './sport-achievements.service';

@Module({
  controllers: [SportAchievementsController],
  providers: [SportAchievementsService],
})
export class SportAchievementsModule {}
