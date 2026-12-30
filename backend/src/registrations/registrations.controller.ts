import { requireRussianSportScope, sportScopeFromQuery } from '../common/sporting-scope';
import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Header,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';

import type { AuthenticatedRequest } from '../auth/authenticated-request';
import { Roles } from '../auth/roles.decorator';
import { RegistrationsService } from './registrations.service';
import { OnSiteVoiceDto } from './dto/on-site-voice.dto';
import { prepareOnSiteVoice, transcribeOnSiteVoice } from './on-site-voice';
import { AvailableOnSiteCarsDto, CreateRegistrationDto, RegistrationFeeQuoteDto, CreateOnSiteProfileDto, CreateOnSiteCarDto, ConfirmOnSiteConfigurationDto } from './dto/create-registration.dto';

@Controller('registrations')
export class RegistrationsController {
  constructor(
    private readonly registrationsService: RegistrationsService,
  ) {}

  @Roles('ADMIN')
  @Get()
  findAll(
    @Query('stageId') stageId?: string,
    @Query('status') status?: 'ACTIVE' | 'CANCELLED',
    @Query() sportQuery: Record<string, unknown> = {},
  ) {
    requireRussianSportScope(sportScopeFromQuery(sportQuery));
    return this.registrationsService.findAll(stageId, status);
  }

  @Roles('PARTICIPANT')
  @Get('me')
  async findMyRegistrations(
    @Req() request: AuthenticatedRequest,
    @Query('status') status?: 'ACTIVE' | 'CANCELLED',
    @Query() sportQuery: Record<string, unknown> = {},
  ) {
    requireRussianSportScope(sportScopeFromQuery(sportQuery));
    if (!request.user.participantId) {
      throw new ForbiddenException('Профиль участника ещё не создан');
    }

    return this.registrationsService.findByParticipant(
      request.user.participantId,
      status,
    );
  }

  // Personal registration works for PARTICIPANT, ADMIN and custom staff roles.
  // Passing a participant-scoped request ensures staff cannot use their broad
  // operational permissions to register or cancel on behalf of someone else.
  private asParticipant(request: AuthenticatedRequest): AuthenticatedRequest {
    return Object.assign(Object.create(request), {
      user: { ...request.user, role: 'PARTICIPANT', customRoleId: undefined },
    }) as AuthenticatedRequest;
  }

  @Roles('ADMIN','PARTICIPANT')
  @HttpCode(200)
  @Header('Cache-Control','private, no-store')
  @Post('me/fee-quote')
  quoteMyRegistration(@Req() request:AuthenticatedRequest,@Body() body:RegistrationFeeQuoteDto,
    @Query() sportQuery:Record<string,unknown>={}){
    requireRussianSportScope(sportScopeFromQuery(sportQuery),sportScopeFromQuery({...body}));
    if(!request.user.participantId)throw new ForbiddenException('Сначала создайте профиль участника');
    if(body.participantId&&body.participantId!==request.user.participantId)throw new ForbiddenException('Нет доступа к профилю участника');
    return this.registrationsService.quoteFee(this.asParticipant(request),{...body,participantId:request.user.participantId,source:'PRE_REGISTRATION'});
  }

  @Roles('ADMIN')
  @HttpCode(200)
  @Header('Cache-Control','private, no-store')
  @Post('on-site/fee-quote')
  quoteOnSiteRegistration(@Req() request:AuthenticatedRequest,@Body() body:RegistrationFeeQuoteDto,
    @Query() sportQuery:Record<string,unknown>={}){
    requireRussianSportScope(sportScopeFromQuery(sportQuery),sportScopeFromQuery({...body}));
    return this.registrationsService.quoteFee(request,{...body,source:'ON_SITE'});
  }

  @Roles('ADMIN', 'PARTICIPANT')
  @Post('me')
  async createMyRegistration(
    @Req() request: AuthenticatedRequest,
    @Body() body: CreateRegistrationDto,
    @Query() sportQuery: Record<string, unknown> = {},
  ) {
    requireRussianSportScope(sportScopeFromQuery(sportQuery),sportScopeFromQuery({...body}));
    if (!request.user.participantId) {
      throw new ForbiddenException('Сначала создайте профиль участника');
    }
    return this.registrationsService.create(this.asParticipant(request), {
      ...body, participantId: request.user.participantId, source: 'PRE_REGISTRATION',
    });
  }

  @Roles('ADMIN', 'PARTICIPANT')
  @Delete('me/:id')
  async cancelMyRegistration(
    @Req() request: AuthenticatedRequest,
    @Param('id') id: string,
    @Query() sportQuery: Record<string, unknown> = {},
  ) {
    requireRussianSportScope(sportScopeFromQuery(sportQuery));
    if (!request.user.participantId) {
      throw new ForbiddenException('Профиль участника ещё не создан');
    }
    const registration = await this.registrationsService.findOne(id);
    if (registration.participantId !== request.user.participantId) {
      throw new ForbiddenException('Нет доступа к этой регистрации');
    }
    return this.registrationsService.cancel(id, this.asParticipant(request));
  }

  // Explicit staff preflight: load the local model without transmitting audio.
  @Roles('ADMIN')
  @Header('Cache-Control', 'no-store')
  @Post('on-site/voice/prepare')
  prepareVoice(
    @Query() sportQuery: Record<string, unknown> = {},
    @Body() body: Record<string,unknown> = {},
  ) {
    requireRussianSportScope(sportScopeFromQuery(sportQuery),sportScopeFromQuery(body));
    return prepareOnSiteVoice();
  }

  // Same staff permission and LAN route boundary as on-site profile creation.
  // Read-only recognition: never creates an identity or writes the venue journal.
  @Roles('ADMIN')
  @Header('Cache-Control', 'no-store')
  @Post('on-site/voice')
  recognizeVoice(@Body() body: OnSiteVoiceDto,
    @Query() sportQuery: Record<string, unknown> = {},
  ) {
    requireRussianSportScope(sportScopeFromQuery(sportQuery),sportScopeFromQuery({...body}));
    return transcribeOnSiteVoice(body.pcm, body.consent, body.mode);
  }

  // A read scoped to the existing staff intake capability, not a public
  // garage lookup. POST passes the same registrations.create permission gate.
  @Roles('ADMIN')
  @Header('Cache-Control', 'private, no-store')
  @HttpCode(200)
  @Post('on-site/available-cars')
  availableOnSiteCars(@Req() request: AuthenticatedRequest, @Body() body: AvailableOnSiteCarsDto,
    @Query() sportQuery: Record<string, unknown> = {},
  ) {
    requireRussianSportScope(sportScopeFromQuery(sportQuery),sportScopeFromQuery({...body}));
    return this.registrationsService.availableOnSiteCars(request, body);
  }

  // Dedicated gate-only identity intake, authorized by registrations.create.
  // It never links an existing historical profile or grants an account.
  @Roles('ADMIN')
  @Post('on-site/profile')
  createOnSiteProfile(
    @Req() request: AuthenticatedRequest,
    @Body() body: CreateOnSiteProfileDto,
    @Query() sportQuery: Record<string, unknown> = {},
  ) {
    requireRussianSportScope(sportScopeFromQuery(sportQuery),sportScopeFromQuery({...body}));
    return this.registrationsService.createOnSiteProfile(request, body);
  }

  @Roles('ADMIN', 'PARTICIPANT')
  @Patch(':id/configuration')
  confirmOnSiteConfiguration(
    @Req() request: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: ConfirmOnSiteConfigurationDto,
    @Query() sportQuery: Record<string, unknown> = {},
  ) {
    requireRussianSportScope(sportScopeFromQuery(sportQuery),sportScopeFromQuery({...body}));
    return this.registrationsService.confirmOnSiteConfiguration(request, id, body.configurationVersionId);
  }

  @Roles('ADMIN')
  @Post('on-site/car')
  createOnSiteCar(
    @Req() request: AuthenticatedRequest,
    @Body() body: CreateOnSiteCarDto,
    @Query() sportQuery: Record<string, unknown> = {},
  ) {
    requireRussianSportScope(sportScopeFromQuery(sportQuery),sportScopeFromQuery({...body}));
    return this.registrationsService.createOnSiteCar(request, body);
  }


  // Authenticated registration review only — never shows participant identities.
  @Roles('ADMIN', 'PARTICIPANT')
  @Get('stage/:stageId/preview')
  previewStageRegistration(@Param('stageId') stageId: string,
    @Query() sportQuery: Record<string, unknown> = {},
  ) {
    requireRussianSportScope(sportScopeFromQuery(sportQuery));
    return this.registrationsService.previewStageRegistration(stageId);
  }

  @Get(':id')
  async findOne(
    @Req() request: AuthenticatedRequest,
    @Param('id') id: string,
    @Query() sportQuery: Record<string, unknown> = {},
  ) {
    requireRussianSportScope(sportScopeFromQuery(sportQuery));
    const registration =
      await this.registrationsService.findOne(id);

    if (
      request.user.role === 'PARTICIPANT' &&
      registration.participantId !== request.user.participantId
    ) {
      throw new ForbiddenException(
        'Нет доступа к этой регистрации',
      );
    }

    return registration;
  }

  @Roles('ADMIN', 'PARTICIPANT')
  @Post()
  create(
    @Req() request: AuthenticatedRequest,
    @Body() body: CreateRegistrationDto,
    @Query() sportQuery: Record<string, unknown> = {},
  ) {
    requireRussianSportScope(sportScopeFromQuery(sportQuery),sportScopeFromQuery({...body}));
    if(body.source==='IMPORT') {
      throw new ForbiddenException('Исторический импорт выполняется только через защищённый инструмент импорта — создать новую заявку без согласия нельзя');
    }
    return this.registrationsService.create(
      request,
      body,
    );
  }

  @Roles('ADMIN', 'PARTICIPANT')
  @Delete(':id')
  async cancel(
    @Req() request: AuthenticatedRequest,
    @Param('id') id: string,
    @Query() sportQuery: Record<string, unknown> = {},
  ) {
    requireRussianSportScope(sportScopeFromQuery(sportQuery));
    const registration =
      await this.registrationsService.findOne(id);

    if (
      request.user.role === 'PARTICIPANT' &&
      registration.participantId !== request.user.participantId
    ) {
      throw new ForbiddenException(
        'Нет доступа к этой регистрации',
      );
    }

    return this.registrationsService.cancel(id, request);
  }
}
