import { NationalIntakeV2Controller,NationalIntakeSelfV2Controller } from './national-intake-v2.controller';
import { CountryOfficialProtocolReadinessController } from './country-official-protocol-readiness.controller';
import {CountryJudgeOperationsV2Controller} from "./country-judge-operations-v2.controller";
import { RegionalJudgeMeasurementController } from './regional-judge-measurement.controller';
import { NationalIntakeReadinessController } from './national-intake-readiness.controller';
import {CountryJudgeAssignmentV2Controller} from './country-judge-assignment-v2.controller';
import {CountryPartnerCalendarWithdrawalController} from './country-partner-calendar-withdrawal.controller';
import {CountryPartnerCalendarPublicationController} from './country-partner-calendar-publication.controller';
import {CountryPartnerStagesController} from './country-partner-stages.controller';
import {PartnerEventDraftReviewController} from './partner-event-draft-review.controller';
import {PartnerEventDraftController} from './partner-event-draft.controller';
import { Module } from '@nestjs/common';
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
  controllers: [NationalIntakeV2Controller, NationalIntakeSelfV2Controller, CountryOfficialProtocolReadinessController, CountryJudgeOperationsV2Controller, CountryPartnerCalendarWithdrawalController, CountryPartnerCalendarPublicationController, CountryJudgeAssignmentV2Controller, CountryPartnerStagesController, RegionalJudgeMeasurementController, NationalIntakeReadinessController, PartnerEventDraftReviewController, PartnerEventDraftController, RegionalJudgeInspectionController, RegionalStaffActiveReadController, RegionalStaffActivationHoldController, CompetitionContextsController, ScopedPublicReadPreviewController, RegionalDraftReadinessController, ScopedStageDraftEditController, RegionalPublicPerformancePreviewController, PublicRegionalPerformanceReadController, PublicCalendarV1Controller],
  providers: [CompetitionContextsService],
})
export class CompetitionContextsModule {}
