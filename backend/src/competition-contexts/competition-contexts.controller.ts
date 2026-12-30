import { Controller, Get, Header } from '@nestjs/common';
import { Public } from '../auth/public.decorator';
import { CompetitionContextsService } from './competition-contexts.service';

@Controller('competition-contexts')
export class CompetitionContextsController {
  constructor(private readonly contexts: CompetitionContextsService) {}

  @Public()
  @Header('Cache-Control', 'no-store')
  @Get('public')
  publicCatalog() {
    return this.contexts.publicCatalog();
  }
}
