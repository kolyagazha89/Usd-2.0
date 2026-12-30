import { Body, Controller, Header, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { Roles } from '../auth/roles.decorator';
import { Public } from '../auth/public.decorator';
import { HistoricalResultsService } from './historical-results.service';
import { CreateHistoricalResultDto, UpdateHistoricalResultDto } from './dto/historical-result.dto';
import type { AuthenticatedRequest } from '../auth/authenticated-request';

@Controller('historical-results')
export class HistoricalResultsController {
  constructor(private readonly service: HistoricalResultsService) {}

  @Public()
  @Header('Cache-Control', 'no-store')
  @Get('public')
  findPublic() {
    return this.service.findPublic();
  }

  @Public()
  @Header('Cache-Control', 'no-store')
  @Get('public/stage/:stageId')
  findPublicByStage(@Param('stageId') stageId: string) {
    return this.service.findPublic(stageId);
  }

  @Public()
  @Header('Cache-Control', 'no-store')
  @Get('public/:id')
  findPublicOne(@Param('id') id: string) {
    return this.service.findPublicOne(id);
  }

  @Roles('ADMIN')
  @Get('pending')
  findPending(@Query('season') season?:string,@Query('page') page?:string,@Query('limit') limit?:string) {
    return this.service.findPending({season,page,limit});
  }

  @Roles('ADMIN')
  @Get()
  findAll(@Query('season') season?:string,@Query('page') page?:string,@Query('limit') limit?:string,@Query('status') status?:string) {
    return this.service.findAllAdmin({season,page,limit,status});
  }

  @Roles('ADMIN')
  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.service.findOneAdmin(id);
  }

  @Roles('ADMIN')
  @Post('verify-all')
  verifyAll(@Req() req: AuthenticatedRequest, @Query('season') season?: string) {
    return this.service.verifyAll(req, season);
  }

  @Roles('ADMIN')
  @Post()
  create(@Body() body: CreateHistoricalResultDto, @Req() req: AuthenticatedRequest) {
    return this.service.create(body, req);
  }

  @Roles('ADMIN')
  @Post(':id/verify')
  verify(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    return this.service.verify(id, req);
  }

  @Roles('ADMIN')
  @Patch(':id')
  update(@Param('id') id: string, @Body() body: UpdateHistoricalResultDto, @Req() req: AuthenticatedRequest) {
    return this.service.update(id, body, req);
  }
}
