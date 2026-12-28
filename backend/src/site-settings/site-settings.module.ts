import {WikiContributionController} from '../wiki-contributions/wiki-contributions.controller';
import {WikiContributionService} from '../wiki-contributions/wiki-contributions.service';
import {StudioSocialController} from './studio-social.controller';
import {StudioSocialService} from './studio-social.service';
import {StudioCatalogController} from './studio-catalog.controller';
import {StudioCatalogService} from './studio-catalog.service';
import {StudioDiscussionController} from './studio-discussion.controller';
import {StudioDiscussionService} from './studio-discussion.service';
import {StudioGalleryService} from './studio-gallery.service';
import {StudioApplicationsController} from './studio-applications.controller';
import {StudioApplicationsService} from './studio-applications.service';
import {Module} from '@nestjs/common';
import {SiteSettingsController} from './site-settings.controller';
import {SiteSettingsService} from './site-settings.service';
import { MediaModule } from '../media/media.module';

@Module({imports:[MediaModule],controllers:[WikiContributionController,StudioSocialController,StudioCatalogController,StudioDiscussionController,SiteSettingsController,StudioApplicationsController],providers:[WikiContributionService,StudioSocialService,StudioCatalogService,StudioDiscussionService,SiteSettingsService,StudioApplicationsService,StudioGalleryService],exports:[SiteSettingsService,WikiContributionService]})
export class SiteSettingsModule{}
