import { Module } from '@nestjs/common';

import { AdminSearchController } from './admin-search.controller';
import { ParticipantsController } from './participants.controller';
import { ParticipantsService } from './participants.service';

@Module({
  controllers: [
    ParticipantsController,
    AdminSearchController,
  ],
  providers: [
    ParticipantsService,
  ],
})
export class ParticipantsModule {}