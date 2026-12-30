import {sportScopeFromQuery} from '../common/sporting-scope';
import { Body, Controller, Get, Header, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { Roles } from '../auth/roles.decorator';
import { Public } from '../auth/public.decorator';
import { HistoricalResultsService } from './historical-results.service';
import { CreateHistoricalResultDto, UpdateHistoricalResultDto } from './dto/historical-result.dto';
import type { AuthenticatedRequest } from '../auth/authenticated-request';

@Controller('historical-results')
export class HistoricalResultsController {
  constructor(private readonly service: HistoricalResultsService) {}

  @Public()
  @Header('Cache-Control','no-store')
  @Get('public')
  findPublic(@Query() query:Record<string,unknown>={}) {
    return this.service.findPublic(undefined,sportScopeFromQuery(query));
  }

  @Public()
  @Header('Cache-Control','no-store')
  @Get('public/stage/:stageId')
  findPublicByStage(@Param('stageId') stageId: string,@Query() query:Record<string,unknown>={}) {
    return this.service.findPublic(stageId,sportScopeFromQuery(query));
  }

  @Public()
  @Header('Cache-Control','no-store')
  @Get('public/:id')
  findPublicOne(@Param('id') id: string,@Query() query:Record<string,unknown>={}) {
    return this.service.findPublicOne(id,sportScopeFromQuery(query));
  }

  @Roles('ADMIN')
  @Get('pending')
  findPending(@Query('season') season?:string,@Query('page') page?:string,@Query('limit') limit?:string,@Query() query:Record<string,unknown>={}) {
    return this.service.findPending({season,page,limit,scope:sportScopeFromQuery(query)});
  }

  @Roles('ADMIN')
  @Get()
  findAll(@Query('season') season?:string,@Query('page') page?:string,@Query('limit') limit?:string,@Query('status') status?:string,@Query() query:Record<string,unknown>={}) {
    return this.service.findAllAdmin({season,page,limit,status,scope:sportScopeFromQuery(query)});
  }

  @Roles('ADMIN')
  @Get(':id')
  findOne(@Param('id') id: string,@Query() query:Record<string,unknown>={}) {
    return this.service.findOneAdmin(id,sportScopeFromQuery(query));
  }

  @Roles('ADMIN')
  @Post('verify-all')
  verifyAll(@Req() req: AuthenticatedRequest, @Query('season') season?: string,@Query() query:Record<string,unknown>={}) {
    return this.service.verifyAll(req, season,sportScopeFromQuery(query));
  }

  @Roles('ADMIN')
  @Post()
  create(@Body() body: CreateHistoricalResultDto, @Req() req: AuthenticatedRequest,@Query() query:Record<string,unknown>={}) {
    return this.service.create(body, req,sportScopeFromQuery(query));
  }

  @Roles('ADMIN')
  @Post(':id/verify')
  verify(@Param('id') id: string, @Req() req: AuthenticatedRequest,@Query() query:Record<string,unknown>={}) {
    return this.service.verify(id, req,sportScopeFromQuery(query));
  }

  @Roles('ADMIN')
  @Patch(':id')
  update(@Param('id') id: string, @Body() body: UpdateHistoricalResultDto, @Req() req: AuthenticatedRequest,@Query() query:Record<string,unknown>={}) {
    return this.service.update(id, body, req,sportScopeFromQuery(query));
  }
}
