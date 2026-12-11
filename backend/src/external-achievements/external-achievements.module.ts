import { Module } from '@nestjs/common';
import { ExternalAchievementsController } from './external-achievements.controller';
import { ExternalAchievementsService } from './external-achievements.service';

@Module({
  controllers: [ExternalAchievementsController],
  providers: [ExternalAchievementsService],
})
export class ExternalAchievementsModule {}
