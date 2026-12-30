import { Module } from '@nestjs/common';
import { CompetitionContextsController } from './competition-contexts.controller';
import { CompetitionContextsService } from './competition-contexts.service';

@Module({
  controllers: [CompetitionContextsController],
  providers: [CompetitionContextsService],
})
export class CompetitionContextsModule {}
