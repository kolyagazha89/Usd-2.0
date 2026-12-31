import {WikiForumModule} from './wiki-forum/wiki-forum.module';
import { MarketModule } from './market/market.module';
import {MarketPaidCancellationModule} from './market/market-paid-cancellation.controller';
import { AudioToolsModule } from './audio-tools/audio-tools.module';
import { PublicEquipmentModule } from './equipment/public-equipment.module';
import { GarageJournalModule } from './garage-journal/garage-journal.module';
import {SystemHealthModule} from './system-health/system-health.module';
import { SeoModule } from './seo/seo.module';
import {AdminNotificationsModule} from './admin-notifications/admin-notifications.module';
import { PushModule } from './push/push.module';
import {AdminDeletionModule} from './admin-deletion/admin-deletion.module';
import { Module } from '@nestjs/common';

import { AppController } from './app.controller';
import { AppService } from './app.service';

import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './auth/auth.module';
import { MailModule } from './mail/mail.module';

import { StagesModule } from './stages/stages.module';
import { ClassesModule } from './classes/classes.module';
import { ParticipantsModule } from './participants/participants.module';
import { RegistrationsModule } from './registrations/registrations.module';
import { InspectionsModule } from './inspections/inspections.module';
import { ResultsModule } from './results/results.module';
import { RecordsModule } from './records/records.module';
import { HistoryModule } from './history/history.module';
import { NameNormalizerModule } from './common/names/name-normalizer.module';
import { ImportsModule } from './imports/imports.module';
import { DisqualificationsModule } from './disqualifications/disqualifications.module';
import { ConfigurationsModule } from './configurations/configurations.module';
import { MediaModule } from './media/media.module';
import { AuditModule } from './common/audit/audit.module';
import { SeasonsModule } from './seasons/seasons.module';
import { RegionalPartnerSeasonsModule } from './seasons/regional-partner-seasons.module';
import { CompetitionContextsModule } from './competition-contexts/competition-contexts.module';
import { EntryFeeAdminModule } from './entry-fees/entry-fee-admin.module';
import { EntryFeeReceiptModule } from './entry-fees/entry-fee-receipt.module';
import { HistoricalResultsModule } from './historical-results/historical-results.module';
import { StatisticsModule } from './statistics/statistics.module';
import { TrafficModule } from './traffic/traffic.module';
import { GoogleModule } from './google/google.module';
import { SiteSettingsModule } from './site-settings/site-settings.module';
import { NormalizationDryRunModule } from './data-quality/normalization-dry-run.module';
import { ComponentCatalogRequestsModule } from './component-catalog-requests/component-catalog-requests.module';
import { TeamsModule } from './teams/teams.module';
import { SportAchievementsModule } from './sport-achievements/sport-achievements.module';
import { ExternalAchievementsModule } from './external-achievements/external-achievements.module';

@Module({
  imports: [
    PrismaModule,
    WikiForumModule,
    SystemHealthModule,
    SeoModule,
    AdminNotificationsModule,
    AdminDeletionModule,
    AuthModule,
    MailModule,
    StagesModule,
    ClassesModule,
    ParticipantsModule,
    GarageJournalModule,
    PublicEquipmentModule,
    AudioToolsModule,
    MarketModule,
    MarketPaidCancellationModule,
    RegistrationsModule,
    InspectionsModule,
    ResultsModule,
    RecordsModule,
    HistoryModule,
    NameNormalizerModule,
    ImportsModule,
    DisqualificationsModule,
    ConfigurationsModule,
    MediaModule,
    AuditModule,
    SeasonsModule,
    RegionalPartnerSeasonsModule,
    CompetitionContextsModule,
    EntryFeeAdminModule,
    EntryFeeReceiptModule,
    HistoricalResultsModule,
    StatisticsModule,
    TrafficModule,
    GoogleModule,
    SiteSettingsModule,
    NormalizationDryRunModule,
    ComponentCatalogRequestsModule,
    TeamsModule,
    SportAchievementsModule,
    ExternalAchievementsModule,
    PushModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
