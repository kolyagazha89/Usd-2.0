import {SiteSettingsModule} from '../site-settings/site-settings.module';
import {Module} from '@nestjs/common';
import {WikiForumController} from './wiki-forum.controller';
import {WikiForumService} from './wiki-forum.service';
@Module({imports:[SiteSettingsModule],controllers:[WikiForumController],providers:[WikiForumService],exports:[WikiForumService]})
export class WikiForumModule{}
