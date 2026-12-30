import { RegionalJudgeMeasurementController } from './regional-judge-measurement.controller';
import { NationalIntakeReadinessController } from './national-intake-readiness.controller';
import {PartnerEventDraftReviewController} from './partner-event-draft-review.controller';
import {PartnerEventDraftController} from './partner-event-draft.controller';
import { Module } from '@nestjs/common';
import {NationalMeasurementReviewController} from './national-measurement-review.controller';
import { CompetitionContextsController } from './competition-contexts.controller';
import { CompetitionContextsService } from './competition-contexts.service';
import { ScopedPublicReadPreviewController } from './scoped-public-read-preview.controller';
import { RegionalJudgeInspectionController } from './regional-judge-inspection.controller';
import { RegionalStaffActiveReadController } from './regional-staff-active-read.controller';
import { RegionalStaffActivationHoldController } from './regional-staff-activation-hold.controller';
import { RegionalDraftReadinessController } from './regional-draft-readiness.controller';
import { ScopedStageDraftEditController } from './scoped-stage-draft-edit.controller';
import { RegionalPublicPerformancePreviewController } from './regional-public-performance-preview';
import { PublicRegionalPerformanceReadController } from './public-regional-performance-read';
import { PublicCalendarV1Controller } from './public-calendar-v1.controller';

@Module({
  controllers: [NationalMeasurementReviewController, RegionalJudgeMeasurementController, NationalIntakeReadinessController, PartnerEventDraftReviewController, PartnerEventDraftController, RegionalJudgeInspectionController, RegionalStaffActiveReadController, RegionalStaffActivationHoldController, CompetitionContextsController, ScopedPublicReadPreviewController, RegionalDraftReadinessController, ScopedStageDraftEditController, RegionalPublicPerformancePreviewController, PublicRegionalPerformanceReadController, PublicCalendarV1Controller],
  providers: [CompetitionContextsService],
})
export class CompetitionContextsModule {}
