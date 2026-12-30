import { BadRequestException, ForbiddenException, Body, Controller, Delete, Get, Header, Headers, Param, Patch, Post, Query, Req, StreamableFile } from '@nestjs/common';
import { requireRussianSportScope, sportScopeFromQuery } from '../common/sporting-scope';
import { Roles } from '../auth/roles.decorator';
import { Public } from '../auth/public.decorator';
import {VenueAutoSyncService} from './venue-auto-sync.service';
import {VenueReturnReviewService} from './venue-return-review.service';
import { StagesService } from './stages.service';
import { VenueStageService } from './venue-stage.service';
import { VenueCertificateService } from './venue-certificate.service';
import { CreateStageDto, UpdateStageDto } from './dto/stage.dto';
import type { AuthenticatedRequest } from '../auth/authenticated-request';

@Controller('stages')
export class StagesController {
  constructor(private readonly stagesService: StagesService,
 private readonly venueStageService: VenueStageService,
 private readonly venueAutoSyncService: VenueAutoSyncService,
 private readonly venueReturnReviewService: VenueReturnReviewService,
 private readonly venueCertificateService: VenueCertificateService) {}

  @Roles('ADMIN')
  @Get()
  findAll(@Query() query: Record<string, unknown> = {}) {
    return this.stagesService.findAll(sportScopeFromQuery(query));
  }

  @Public()
  @Get('public')
  @Header('Cache-Control','no-store')
  findPublished(@Query() query: Record<string, unknown> & {view?: string; scope?:unknown; seasonId?:unknown; season?:unknown; status?: string; q?: string; cursor?: string; ids?: string; day?: string} = {}) {
    const scope=sportScopeFromQuery(query);
    const calendarKeys=['view','seasonId','season','cursor'];
    if(Object.keys(query).some(key=>calendarKeys.some(field=>key!==field &&
      [key.toLowerCase(),key.toLowerCase().split(/[.\[]/,1)[0]].includes(field.toLowerCase()))))
      throw new BadRequestException('Некорректный параметр календаря');
    if(query.view!==undefined&&typeof query.view!=='string')throw new BadRequestException('Укажите вид календаря только один раз');
    if(query.view==='calendar')return this.stagesService.findPublishedCalendar({...query,scope});
    if(query.seasonId!==undefined)throw new BadRequestException('Идентификатор сезона поддерживается только в календаре');
    return this.stagesService.findPublished(scope);
  }

  @Public()
  @Get('public/:id')
  @Header('Cache-Control','no-store')
  findPublishedOne(@Param('id') id: string, @Query() query: Record<string, unknown> = {}) {
    return this.stagesService.findPublishedOne(id, sportScopeFromQuery(query));
  }


  @Public()
  @Post('venue/sync')
  @Header('Cache-Control','no-store')
  venueSync(@Headers('authorization') token:string|undefined,@Body() body:unknown){
   return this.venueAutoSyncService.accept(token,body);
  }

  /** A central-only ADMIN queue. No encrypted journal or laptop credentials
   * are exposed by these read endpoints. */
  @Roles('ADMIN')
  @Get('venue/returns')
  @Header('Cache-Control','private, no-store')
  venueReturnReviews(@Req() request:AuthenticatedRequest,@Query('page') page?:string){
    return this.venueReturnReviewService.list(request,page);
  }

  @Roles('ADMIN')
  @Get('venue/returns/:id')
  @Header('Cache-Control','private, no-store')
  venueReturnReview(@Param('id') id:string,@Req() request:AuthenticatedRequest){
    return this.venueReturnReviewService.one(id,request);
  }

  @Roles('ADMIN')
  @Post('venue/returns/:id/decisions')
  @Header('Cache-Control','private, no-store')
  venueReturnDecide(@Param('id') id:string,@Body() body:unknown,@Req() request:AuthenticatedRequest){
    return this.venueReturnReviewService.decide(id,body as any,request);
  }

  @Roles('ADMIN')
  @Get('venue/setup')
  @Header('Cache-Control', 'private, no-store, max-age=0')
  @Header('Pragma', 'no-cache')
  venueSetup(@Req() request:AuthenticatedRequest){
    return this.venueStageService.getSetup(request);
  }

  /** Online ADMIN publishes ONLY the public Caddy CA exported by the offline laptop. */
  @Roles('ADMIN')
  @Get('venue/certificate')
  @Header('Cache-Control','private, no-store, max-age=0')
  certificateMetadata(@Req() request:AuthenticatedRequest){
    return this.venueCertificateService.metadata(request);
  }

  @Roles('ADMIN')
  @Post('venue/certificate')
  @Header('Cache-Control','private, no-store, max-age=0')
  publishVenueCertificate(@Body() body:unknown,@Req() request:AuthenticatedRequest){
    return this.venueCertificateService.publish(body,request);
  }

  /** The public root is not sensitive. Phone downloads must work without logging in. */
  @Public()
  @Get('venue/certificate/install')
  @Header('Content-Type','text/html; charset=utf-8')
  @Header('Cache-Control','no-store, max-age=0')
  @Header('X-Robots-Tag','noindex, nofollow')
  @Header('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'")
  installVenueCertificate(@Query('sha256') sha256?:string){
    return this.venueCertificateService.installationPage(sha256);
  }

  @Public()
  @Get('venue/certificate/download/:format')
  @Header('Cache-Control','no-store, max-age=0')
  @Header('X-Content-Type-Options','nosniff')
  async downloadVenueCertificate(@Param('format') format:string,@Query('sha256') sha256?:string){
    if(format!=='cer'&&format!=='crt')throw new BadRequestException('Допустимы только cer и crt');
    const cert=await this.venueCertificateService.download(format,sha256);
    return new StreamableFile(cert.data,{type:cert.contentType,
     disposition:'attachment; filename="'+cert.filename+'"'});
  }

  /**
   * A centrally signed, stage-only preparation snapshot for the venue laptop.
   * Includes first/last names, car plates and configuration snapshots;
   * therefore never cache it or expose it to judges/public API users.
   * This is NOT a central sync or an import into the venue DB.
   */
  @Roles('ADMIN')
  @Post('venue/:id/staff-export')
  @Header('Cache-Control', 'private, no-store, max-age=0')
  @Header('Pragma', 'no-cache')
  exportVenueStageWithStaff(@Param('id') id:string,@Req() request:AuthenticatedRequest,
    @Body() options?:{includeCancelled?:boolean;includeVenueUsdIds?:boolean}){
    return this.venueStageService.exportStage(id,request,true,options?.includeCancelled===true,options?.includeVenueUsdIds===true);
  }

  @Roles('ADMIN')
  @Get('venue/:id/export')
  @Header('Cache-Control', 'private, no-store, max-age=0')
  @Header('Pragma', 'no-cache')
  exportVenueStage(@Param('id') id:string,@Req() request:AuthenticatedRequest){
    return this.venueStageService.exportStage(id,request);
  }

  @Roles('ADMIN','PARTICIPANT')
  @Get(':id')
  @Header('Cache-Control','private, no-store')
  async findOne(@Param('id') id: string,@Req() request:AuthenticatedRequest, @Query() query: Record<string, unknown> = {}) {
    const scope=sportScopeFromQuery(query);
    requireRussianSportScope(scope);
    if(request.user.sportAuthorityMode==='SCOPED')return this.stagesService.findScopedOne(id,request.user.sub,scope);
    // Legacy operating roles have already passed RolesGuard for stages.view.
    // The widened decorator must not expose administrative stage details to
    // an ordinary participant (public published-stage endpoint is separate).
    if(request.user.role!=='ADMIN'&&!request.user.customRoleId)throw new ForbiddenException('Недостаточно спортивных полномочий');
    return this.stagesService.findOne(id,scope);
  }

  @Roles('ADMIN')
  @Post()
  create(@Body() body: CreateStageDto, @Req() request: AuthenticatedRequest, @Query() query: Record<string, unknown> = {}) {
    return this.stagesService.create(body, request, sportScopeFromQuery(query));
  }

  /** Manual service notice is never sent merely because a stage was saved. */
  @Roles('ADMIN')
  @Get(':id/critical-notice')
  @Header('Cache-Control', 'private, no-store, max-age=0')
  criticalNoticeStatus(@Param('id') id: string, @Query() query: Record<string, unknown> = {}) {
    return this.stagesService.criticalNoticeStatus(id, sportScopeFromQuery(query));
  }

  @Roles('ADMIN')
  @Post(':id/critical-notice')
  @Header('Cache-Control', 'private, no-store, max-age=0')
  criticalNoticeSend(
    @Param('id') id: string,
    @Body() body: { revision?: number; confirmed?: boolean; scope?: unknown },
    @Req() request: AuthenticatedRequest,
    @Query() query: Record<string, unknown> = {},
  ) {
    const scope=requireRussianSportScope(sportScopeFromQuery(query),sportScopeFromQuery(body??{}));
    return this.stagesService.sendCriticalNotice(id, body?.revision as number, body?.confirmed === true, request, scope);
  }

  @Roles('ADMIN')
  @Post(':id/results-publication')
  setResultsPublication(
    @Param('id') id: string,
    @Body() body: { published?: boolean; confirmed?: boolean; programmeRevision?: string; scope?: unknown },
    @Req() request: AuthenticatedRequest,
    @Query() query: Record<string, unknown> = {},
  ) {
    const scope=requireRussianSportScope(sportScopeFromQuery(query),sportScopeFromQuery(body??{}));
    // A previous API rejects this command because it intentionally omits
    // "published". A stale browser must never re-publish a withdrawn result.
    if (body?.programmeRevision !== undefined) {
      if (body.published !== undefined || body.confirmed !== true ||
          typeof body.programmeRevision !== 'string' || !/^[a-f0-9]{64}$/.test(body.programmeRevision))
        throw new BadRequestException('Подтвердите проверенный состав классов BassRace');
      return this.stagesService.confirmFinalProgramme(id, body.programmeRevision, request, scope);
    }
    if (typeof body?.published !== 'boolean') {
      throw new BadRequestException('Поле published должно быть true или false');
    }
    return this.stagesService.setResultsPublication(
      id,
      body.published,
      body.confirmed === true,
      request,
      scope,
    );
  }

  @Roles('ADMIN')
  @Patch(':id')
  update(@Param('id') id: string, @Body() body: UpdateStageDto, @Req() request: AuthenticatedRequest, @Query() query: Record<string, unknown> = {}) {
    return this.stagesService.update(id, body, request, sportScopeFromQuery(query));
  }

  @Roles('ADMIN')
  @Delete(':id')
  remove(@Param('id') id: string, @Req() request: AuthenticatedRequest, @Query() query: Record<string, unknown> = {}) {
    return this.stagesService.remove(id, request, sportScopeFromQuery(query));
  }
}
