import {GarageLabService} from './garage-lab.service';
import {CommunityFollowService} from './community-follow.service';
import {Module} from '@nestjs/common';
import {GarageDiscussionController} from './garage-discussion.controller';
import {GarageDiscussionService} from './garage-discussion.service';
import {GarageJournalController} from './garage-journal.controller';
import {GarageProjectService} from './garage-project.service';
import {GarageJournalService} from './garage-journal.service';

@Module({controllers:[GarageJournalController,GarageDiscussionController],providers:[GarageLabService,CommunityFollowService,GarageJournalService,GarageProjectService,GarageDiscussionService]})
export class GarageJournalModule {}
