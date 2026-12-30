import { Body, Controller, Get, Header, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { Roles } from '../auth/roles.decorator';
import { Public } from '../auth/public.decorator';
import { SeasonsService } from './seasons.service';
import { CreateSeasonDto, UpdateSeasonDto } from '../stages/dto/season.dto';
import { sportScopeFromQuery } from '../common/sporting-scope';
import type { AuthenticatedRequest } from '../auth/authenticated-request';

@Controller('seasons')
export class SeasonsController {
  constructor(private readonly seasonsService: SeasonsService) {}

  @Public()
  @Get()
  @Header('Cache-Control','no-store')
  findAll(@Query() query: Record<string, unknown> = {}) {
    return this.seasonsService.findAll(sportScopeFromQuery(query));
  }

  @Public()
  @Get(':id')
  @Header('Cache-Control','no-store')
  findOne(@Param('id') id: string, @Query() query: Record<string, unknown> = {}) {
    return this.seasonsService.findOne(id, sportScopeFromQuery(query));
  }

  @Roles('ADMIN')
  @Post()
  create(@Body() dto: CreateSeasonDto, @Req() request: AuthenticatedRequest, @Query() query: Record<string, unknown> = {}) {
    return this.seasonsService.create(dto, request, sportScopeFromQuery(query));
  }

  @Roles('ADMIN')
  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() dto: UpdateSeasonDto,
    @Req() request: AuthenticatedRequest,
    @Query() query: Record<string, unknown> = {},
  ) {
    return this.seasonsService.update(id, dto, request, sportScopeFromQuery(query));
  }
}
