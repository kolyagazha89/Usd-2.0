import {Module} from '@nestjs/common';
import {GarageJournalController} from './garage-journal.controller';
import {GarageJournalService} from './garage-journal.service';

@Module({controllers:[GarageJournalController],providers:[GarageJournalService]})
export class GarageJournalModule {}
