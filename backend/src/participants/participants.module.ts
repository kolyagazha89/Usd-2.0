import { Module } from '@nestjs/common';
import { CarMergeController } from './car-merge.controller';
import { CarMergeService } from './car-merge.service';

import { AdminSearchController } from './admin-search.controller';
import { ParticipantsController } from './participants.controller';
import { ParticipantsService } from './participants.service';

@Module({
  controllers: [
    ParticipantsController,
    CarMergeController,
    AdminSearchController,
  ],
  providers: [
    ParticipantsService,
    CarMergeService,
  ],
})
export class ParticipantsModule {}