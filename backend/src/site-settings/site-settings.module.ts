import {StudioGalleryService} from './studio-gallery.service';
import {StudioApplicationsController} from './studio-applications.controller';
import {StudioApplicationsService} from './studio-applications.service';
import {Module} from '@nestjs/common';
import {SiteSettingsController} from './site-settings.controller';
import {SiteSettingsService} from './site-settings.service';
import { MediaModule } from '../media/media.module';

@Module({imports:[MediaModule],controllers:[SiteSettingsController,StudioApplicationsController],providers:[SiteSettingsService,StudioApplicationsService,StudioGalleryService],exports:[SiteSettingsService]})
export class SiteSettingsModule{}
