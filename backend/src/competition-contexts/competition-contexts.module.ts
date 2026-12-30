import { Module } from '@nestjs/common';
import { CompetitionContextsController } from './competition-contexts.controller';
import { CompetitionContextsService } from './competition-contexts.service';
import { ScopedPublicReadPreviewController } from './scoped-public-read-preview.controller';
import { RegionalDraftReadinessController } from './regional-draft-readiness.controller';
import { RegionalPublicPerformancePreviewController } from './regional-public-performance-preview';

@Module({
  controllers: [CompetitionContextsController, ScopedPublicReadPreviewController, RegionalDraftReadinessController, RegionalPublicPerformancePreviewController],
  providers: [CompetitionContextsService],
})
export class CompetitionContextsModule {}
