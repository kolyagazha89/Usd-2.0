import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Query,
  Header,
  Headers,
  NotFoundException,
  Patch,
  Post,
  Req,
} from '@nestjs/common';
import type { AuthenticatedRequest } from '../auth/authenticated-request';
import { Roles } from '../auth/roles.decorator';
import { InspectionsService } from './inspections.service';
import { CreateInspectionDto, SyncOfflineInspectionDto, UpdateInspectionDto } from './dto/inspection.dto';

@Controller('inspections')
@Roles('ADMIN')
export class InspectionsController {
  constructor(private readonly inspectionsService: InspectionsService) {}

  /** Read locally; ordinary proxy access logs must never contain a scanned permanent locator. */
  @Get('venue-pass')
  @Header('Cache-Control', 'no-store')
  localSportsPass(@Headers('x-usd-sport-locator') token: string, @Query('stageId') stageId?: string) {
    if (process.env.USD_VENUE_LAN_MODE !== 'true' || typeof token !== 'string')
      throw new NotFoundException('Пропуск не найден на активном этапе');
    return this.inspectionsService.resolveUsdId(token,stageId);
  }

  @Get('usd-id/:token')
  @Header('Cache-Control', 'no-store')
  resolveUsdId(@Param('token') token: string, @Query('stageId') stageId?: string) {
    return this.inspectionsService.resolveUsdId(token, stageId);
  }

  @Get('registration/:registrationId')
  findByRegistration(@Param('registrationId') registrationId: string) {
    return this.inspectionsService.findByRegistration(registrationId);
  }

  @Get('class/:registrationClassId')
  findByRegistrationClass(@Param('registrationClassId') registrationClassId: string) {
    return this.inspectionsService.findByRegistrationClass(registrationClassId);
  }

  // Offline operations are replayed only after fresh authentication and
  // the normal inspections.create RBAC check. No public write endpoint.
  @Post('offline/sync')
  syncOfflineInspection(
    @Req() request: AuthenticatedRequest,
    @Body() body: SyncOfflineInspectionDto,
  ) {
    return this.inspectionsService.syncOfflineInspection(body, {
      userId: request.user.sub,
      role: request.user.role,
      customRoleId: request.user.customRoleId,
      ipAddress: request.ip,
    });
  }

  @Post('class')
  createClassInspection(
    @Req() request: AuthenticatedRequest,
    @Body() body: { registrationClassId: string; status: 'PASSED' | 'FAILED'; notes?: string },
  ) {
    return this.inspectionsService.createClassInspection(body, {
      userId: request.user.sub,
      role: request.user.role,
      customRoleId: request.user.customRoleId,
      ipAddress: request.ip,
    });
  }

  @Patch('class/:id')
  updateClassInspection(
    @Param('id') id: string,
    @Req() request: AuthenticatedRequest,
    @Body() body: UpdateInspectionDto,
  ) {
    return this.inspectionsService.updateClassInspection(id, body, {
      userId: request.user.sub,
      role: request.user.role,
      customRoleId: request.user.customRoleId,
      ipAddress: request.ip,
    });
  }

  @Roles('ADMIN')
  @Delete('class/:id')
  removeClassInspection(@Param('id') id: string, @Req() request: AuthenticatedRequest) {
    return this.inspectionsService.removeClassInspection(id, {
      userId: request.user.sub,
      role: request.user.role,
      customRoleId: request.user.customRoleId,
      ipAddress: request.ip,
    });
  }

  @Patch('registration/:registrationId/classes')
  updateRegistrationClasses(
    @Param('registrationId') registrationId: string,
    @Req() request: AuthenticatedRequest,
    @Body() body: { classIds: string[] },
  ) {
    return this.inspectionsService.updateRegistrationClasses(registrationId, body.classIds, {
      userId: request.user.sub,
      role: request.user.role,
      customRoleId: request.user.customRoleId,
      ipAddress: request.ip,
    });
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.inspectionsService.findOne(id);
  }

  @Post('stage/:stageId/pass-pending')
  passPending(
    @Param('stageId') stageId: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.inspectionsService.passPending(stageId, {
      userId: request.user.sub,
      role: request.user.role,
      customRoleId: request.user.customRoleId,
      ipAddress: request.ip,
    });
  }

  @Post('stage/:stageId/fail-pending')
  failPending(
    @Param('stageId') stageId: string,
    @Req() request: AuthenticatedRequest,
    @Body() body: { notes?: string },
  ) {
    return this.inspectionsService.failPending(stageId, body.notes, {
      userId: request.user.sub,
      role: request.user.role,
      customRoleId: request.user.customRoleId,
      ipAddress: request.ip,
    });
  }

  @Post()
  create(
    @Req() request: AuthenticatedRequest,
    @Body() body: CreateInspectionDto,
  ) {
    return this.inspectionsService.create(body, {
      userId: request.user.sub,
      role: request.user.role,
      customRoleId: request.user.customRoleId,
      ipAddress: request.ip,
    });
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Req() request: AuthenticatedRequest,
    @Body() body: UpdateInspectionDto,
  ) {
    return this.inspectionsService.update(id, body, {
      userId: request.user.sub,
      role: request.user.role,
      customRoleId: request.user.customRoleId,
      ipAddress: request.ip,
    });
  }

  @Roles('ADMIN')
  @Delete(':id')
  remove(@Param('id') id: string, @Req() request: AuthenticatedRequest) {
    return this.inspectionsService.remove(id, {
      userId: request.user.sub,
      role: request.user.role,
      customRoleId: request.user.customRoleId,
      ipAddress: request.ip,
    });
  }
}
