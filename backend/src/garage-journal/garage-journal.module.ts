import {Module} from '@nestjs/common';
import {GarageJournalController} from './garage-journal.controller';
import {GarageProjectService} from './garage-project.service';
import {GarageJournalService} from './garage-journal.service';

@Module({controllers:[GarageJournalController],providers:[GarageJournalService,GarageProjectService]})
export class GarageJournalModule {}
