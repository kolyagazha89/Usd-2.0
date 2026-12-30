import { Module } from '@nestjs/common';
import { CompetitionContextsController } from './competition-contexts.controller';
import { CompetitionContextsService } from './competition-contexts.service';
import { ScopedPublicReadPreviewController } from './scoped-public-read-preview.controller';
import { RegionalStaffActiveReadController } from './regional-staff-active-read.controller';
import { RegionalStaffActivationHoldController } from './regional-staff-activation-hold.controller';
import { RegionalDraftReadinessController } from './regional-draft-readiness.controller';
import { ScopedStageDraftEditController } from './scoped-stage-draft-edit.controller';
import { RegionalPublicPerformancePreviewController } from './regional-public-performance-preview';
import { PublicRegionalPerformanceReadController } from './public-regional-performance-read';
import { PublicCalendarV1Controller } from './public-calendar-v1.controller';

@Module({
  controllers: [RegionalStaffActiveReadController, RegionalStaffActivationHoldController, CompetitionContextsController, ScopedPublicReadPreviewController, RegionalDraftReadinessController, ScopedStageDraftEditController, RegionalPublicPerformancePreviewController, PublicRegionalPerformanceReadController, PublicCalendarV1Controller],
  providers: [CompetitionContextsService],
})
export class CompetitionContextsModule {}
