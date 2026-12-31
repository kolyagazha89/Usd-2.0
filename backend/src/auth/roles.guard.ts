import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ROLES_KEY } from './roles.decorator';
import type { Request } from 'express';
import type { AuthenticatedRequest } from './authenticated-request';
import { PrismaService } from '../prisma/prisma.service';
import {isVenueApiAllowed} from './venue-route-policy';
import {deskRoute} from '../market/market-desk-policy';

type PermissionAction = 'view' | 'create' | 'update' | 'delete';
type PermissionMap = Record<string, unknown>;

// Match Express's default case-insensitive, non-strict route semantics before
// deciding whether a request belongs to a privileged or personal-account path.
const permissionPath = (request: Request): string =>
  request.path.toLowerCase().replace(/\/+$/, '') || '/';

const CONTROLLER_MODULES: Record<string, string> = {
  PushAdminController: 'notifications',
  StagesController: 'stages',
  SeasonsController: 'seasons',
  RegistrationsController: 'registrations',
  InspectionsController: 'inspections',
  ResultsController: 'results',
  RecordsController: 'records',
  ParticipantsController: 'participants',
  TeamsController: 'teams',
  CarsController: 'cars',
  ClassesController: 'classes',
  ImportsController: 'imports',
  DataQualityController: 'imports',
  NormalizationDryRunController: 'imports',
  DisqualificationsController: 'disqualifications',
  ConfigurationsController: 'configurations',
  MediaController: 'media',
  SiteSettingsController: 'siteSettings',
  HistoricalResultsController: 'historicalResults',
  StatisticsController: 'statistics',
  GoogleController: 'integrations',
  AuthController: 'users',
  ComponentCatalogRequestsController: 'componentCatalogRequests',
};

function actionFor(request: Request): PermissionAction {
  const method = request.method.toUpperCase();
  if (permissionPath(request).startsWith('/media/upload')) return 'create';
  if (method === 'GET' || method === 'HEAD') return 'view';
  if (method === 'DELETE') return 'delete';
  if (method === 'PUT' || method === 'PATCH') return 'update';
  const path = permissionPath(request);
  // Merging brands rewrites existing catalog entries and removes the source.
  if (method === 'POST' && path === '/site-settings/component-brands/merge') return 'update';
  if (/(publish|unpublish|close|open|cancel|restore|activate|deactivate|status|verify|resolve|revoke|approve|reject|toggle|commit|rollback)/.test(path)) return 'update';
  return 'create';
}

function controllerModule(context: ExecutionContext): string {
  const name = context.getClass().name;
  if (CONTROLLER_MODULES[name]) return CONTROLLER_MODULES[name];
  return name.replace(/Controller$/, '').replace(/([a-z0-9])([A-Z])/g, '$1$2').toLowerCase();
}

function hasPermission(permissions: PermissionMap, module: string, action: PermissionAction): boolean {
  const modulePermissions = permissions[module];
  if (Array.isArray(modulePermissions)) return modulePermissions.includes(action) || modulePermissions.includes('*');
  if (modulePermissions && typeof modulePermissions === 'object') {
    const value = (modulePermissions as Record<string, unknown>)[action];
    return value === true || value === '*';
  }
  return false;
}

/**
 * Personal-account routes are accessible to any logged-in USD team member.
 * This exception does not cover administrative paths and never gives permission
 * to edit another participant. Services still verify resource ownership.
 */
function isSelfServiceAction(request: AuthenticatedRequest, context: ExecutionContext): boolean {
 const path=permissionPath(request);
 const method=request.method.toUpperCase();
 const name=context.getClass().name;
 if(name==='PushController')return (path==='/push/history'&&method==='GET')||(path==='/push/subscriptions'&&['GET','PUT'].includes(method))||(/^\/push\/subscriptions\/[^/]+$/.test(path)&&['PATCH','DELETE'].includes(method));
 if(name==='SportAchievementsController')return path==='/sport-achievements/me'&&method==='GET';
 if(name==='SeasonClassificationsController')return path==='/sport-achievements/classifications/me'&&method==='GET';
 if(name==='ExternalAchievementsController')return (path==='/external-achievements/me'&&['GET','POST'].includes(method))||(/^\/external-achievements\/me\/[^/]+(?:\/visibility)?$/.test(path)&&method==='PATCH');
 // Commercial shoppers have personal orders even if they are also staff. Do
 // not infer authority from a broad Market permission or from a scanned USD ID.
 if(name==='MarketCommercialPickupController')return (method==='GET'&&path==='/market/commercial/pickup-proof/status')||(method==='POST'&&path==='/market/commercial/pickup-proof');
 if(name==='MarketCommercialCatalogController')return method==='POST'&&path==='/market/commercial/receiving-options';
 if(name==='MarketCommercialCheckoutController')return (method==='GET'&&((/^\/market\/commercial\/orders\/me(?:\/[^/]+)?$/.test(path)||/^\/market\/commercial\/orders\/recovery\/[^/]+$/.test(path))||/^\/market\/commercial\/delivery\/drafts\/[^/]+(?:\/(?:cities|points))?$/.test(path)))
  ||(method==='POST'&&(path==='/market/commercial/orders'||path==='/market/commercial/delivery/drafts'||path==='/market/commercial/delivery/accept'
   ||/^\/market\/commercial\/orders\/[^/]+\/(?:payment(?:\/reconcile)?|cancel)$/.test(path)||/^\/market\/commercial\/delivery\/drafts\/[^/]+\/quote$/.test(path)));
 if(name==='MarketController')return (path==='/market/sandbox/preorders'&&method==='POST')
  ||(path==='/market/sandbox/preorders/me'&&method==='GET')
  ||(/^\/market\/sandbox\/preorders\/me\/[^/]+\/cancel$/.test(path)&&method==='PATCH')
  ||deskRoute(method,path)||(method==='POST'&&path==='/market/sandbox/pickup-proof')||(method==='GET'&&path==='/market/sandbox/pickup-proof/status')||(path==='/market/orders'&&method==='POST')
  ||(/^\/market\/orders\/me(?:\/[^/]+)?$/.test(path)&&method==='GET')
  ||(/^\/market\/orders\/me\/[^/]+\/cancel$/.test(path)&&method==='PATCH')
  ||(/^\/market\/sandbox\/orders\/[^/]+(?:\/(?:issue|returns|shipment|offline-claim))?$/.test(path)&&method==='GET')
  ||(/^\/market\/sandbox\/orders\/[^/]+\/(?:plan|simulate|issue-code|returns)$/.test(path)&&method==='POST');
 if(name==='StudioApplicationsController')return (path==='/studio-applications/me'&&['GET','POST'].includes(method))
  ||(path==='/studio-applications/me/cabinet'&&method==='GET')
  ||(/^\/studio-applications\/me\/cabinet\/[^/]+$/.test(path)&&method==='PATCH')
  ||(method==='PATCH'&&/^\/studio-applications\/me\/cabinet\/[^/]+\/works\/[^/]+\/(?:document|visibility)$/.test(path))
  ||(method==='PATCH'&&/^\/studio-applications\/me\/cabinet\/[^/]+\/visibility$/.test(path))
  ||(method==='PATCH'&&/^\/studio-applications\/me\/cabinet\/[^/]+\/works\/order$/.test(path))
  ||(method==='GET'&&/^\/studio-applications\/me\/cabinet\/[^/]+\/portfolio(?:\/[^/]+)?$/.test(path))
  ||(method==='PATCH'&&/^\/studio-applications\/me\/cabinet\/[^/]+\/portfolio\/[^/]+\/(?:document|visibility)$/.test(path))
  ||(method==='PATCH'&&/^\/studio-applications\/me\/cabinet\/[^/]+\/portfolio\/order$/.test(path))
  ||(/^\/studio-applications\/me\/cabinet\/[^/]+\/logo$/.test(path)&&['POST','PATCH'].includes(method))
  ||(/^\/studio-applications\/me\/cabinet\/[^/]+\/photos$/.test(path)&&method==='POST')
  ||(/^\/studio-applications\/me\/cabinet\/[^/]+\/photos\/[^/]+$/.test(path)&&method==='GET');
 if(name==='PublicEquipmentController')return (/^\/equipment\/[^/]+\/reviews\/me$/.test(path)&&['GET','PUT','DELETE'].includes(method));
 if(name==='AudioToolsController')return (/^\/audio-tools\/cars\/[^/]+\/saved$/.test(path)&&['GET','POST'].includes(method))
  ||(/^\/audio-tools\/cars\/[^/]+\/saved\/[^/]+$/.test(path)&&method==='DELETE');
 if(name==='WikiContributionController')return (path==='/wiki/me'&&['GET','POST'].includes(method))
  ||(/^\/wiki\/me\/[^/]+$/.test(path)&&['GET','PATCH'].includes(method))
  ||(/^\/wiki\/me\/[^/]+\/(?:submit|discard|revert|photos)$/.test(path)&&method==='POST')
  ||(/^\/wiki\/me\/[^/]+\/photos\/[^/]+$/.test(path)&&method==='GET');
 if(name==='WikiForumController')return (path==='/wiki/forum/me'&&method==='GET')
  ||(path==='/wiki/forum/me/notifications'&&method==='GET')||(/^\/wiki\/forum\/me\/notifications\/[^/]+$/.test(path)&&method==='PUT')
  ||(path==='/wiki/forum/me/subscriptions'&&method==='GET')
  ||(path==='/wiki/forum/threads'&&method==='POST')
  ||(/^\/wiki\/forum\/threads\/[^/]+\/me$/.test(path)&&method==='GET')
  ||(/^\/wiki\/forum\/threads\/[^/]+$/.test(path)&&method==='PATCH')
  ||(/^\/wiki\/forum\/threads\/[^/]+\/(?:posts|reports)$/.test(path)&&method==='POST')
  ||(/^\/wiki\/forum\/threads\/[^/]+\/posts\/[^/]+$/.test(path)&&method==='PATCH')
  ||(/^\/wiki\/forum\/threads\/[^/]+\/best$/.test(path)&&method==='PUT')
  ||(/^\/wiki\/forum\/threads\/[^/]+\/subscription$/.test(path)&&['PUT','DELETE'].includes(method));
 if(name==='GarageDiscussionController')return (/^\/garage-journal\/cars\/[^/]+\/articles\/[^/]+\/discussion\/me$/.test(path)&&method==='GET')
  ||(/^\/garage-journal\/cars\/[^/]+\/articles\/[^/]+\/reaction$/.test(path)&&['PUT','DELETE'].includes(method))
  ||(/^\/garage-journal\/cars\/[^/]+\/articles\/[^/]+\/comments\/[^/]+\/reaction$/.test(path)&&['PUT','DELETE'].includes(method))
  ||(/^\/garage-journal\/cars\/[^/]+\/articles\/[^/]+\/comments\/[^/]+\/replies\/me$/.test(path)&&method==='GET')
  ||(/^\/garage-journal\/cars\/[^/]+\/articles\/[^/]+\/(?:comments|reports)$/.test(path)&&method==='POST')
  ||(/^\/garage-journal\/cars\/[^/]+\/articles\/[^/]+\/comments\/[^/]+$/.test(path)&&method==='PATCH');
 if(name==='StudioDiscussionController')return (/^\/studio-discussions\/studios\/[^/]+\/works\/[^/]+\/discussion\/me$/.test(path)&&method==='GET')
  ||(/^\/studio-discussions\/studios\/[^/]+\/works\/[^/]+\/reaction$/.test(path)&&['PUT','DELETE'].includes(method))
  ||(/^\/studio-discussions\/studios\/[^/]+\/works\/[^/]+\/comments\/[^/]+\/reaction$/.test(path)&&['PUT','DELETE'].includes(method))
  ||(/^\/studio-discussions\/studios\/[^/]+\/works\/[^/]+\/comments\/[^/]+\/replies\/me$/.test(path)&&method==='GET')
  ||(/^\/studio-discussions\/studios\/[^/]+\/works\/[^/]+\/(?:comments|reports)$/.test(path)&&method==='POST')
  ||(/^\/studio-discussions\/studios\/[^/]+\/works\/[^/]+\/comments\/[^/]+$/.test(path)&&method==='PATCH');
 if(name==='GarageJournalController')return (/^\/garage-journal\/feed\/following(?:\/(?:cars|teams))?$/.test(path)&&method==='GET')
  ||(/^\/garage-journal\/community\/(?:athletes|teams)\/[^/]+\/follow$/.test(path)&&['GET','PUT','DELETE'].includes(method))
  ||(/^\/garage-journal\/cars\/[^/]+\/follow$/.test(path)&&['GET','PUT','DELETE'].includes(method))
  ||(/^\/garage-journal\/cars\/[^/]+\/mine$/.test(path)&&method==='GET')
  ||(/^\/garage-journal\/cars\/[^/]+\/project$/.test(path)&&['GET','POST'].includes(method))
  ||(/^\/garage-journal\/cars\/[^/]+\/project\/versions$/.test(path)&&method==='GET')
  ||(/^\/garage-journal\/cars\/[^/]+\/project\/[^/]+\/lab$/.test(path)&&['GET','POST'].includes(method))
  ||(/^\/garage-journal\/cars\/[^/]+\/project\/[^/]+$/.test(path)&&method==='PATCH')
  ||(/^\/garage-journal\/cars\/[^/]+\/entries$/.test(path)&&method==='POST')
  ||(/^\/garage-journal\/cars\/[^/]+\/entries\/[^/]+$/.test(path)&&method==='PATCH');
 if(name==='AuthController')return !path.startsWith('/auth/admin/');
 if(name==='DisqualificationsController')return path==='/disqualifications/me'&&method==='GET';
 if(name==='TeamsController') {
  if(path==='/teams/me')return method==='GET';
  if(path==='/teams/me/leave')return method==='POST';
  if(/^\/teams\/[^/]+\/join$/.test(path))return method==='POST';
  if(/^\/teams\/[^/]+$/.test(path)&&!['/teams/admin','/teams/public'].includes(path))return method==='PATCH';
  if(/^\/teams\/[^/]+\/memberships\/[^/]+$/.test(path))return method==='PATCH';
  if(/^\/teams\/[^/]+\/posts$/.test(path))return method==='POST';
  if(/^\/teams\/[^/]+\/posts\/[^/]+$/.test(path))return method==='PATCH';
  return false;
 }
 if(name==='CarMergeController')return path==='/participants/me/car-merge-requests'&&['GET','POST'].includes(method);
 if(name==='ParticipantsController') {
  if(path==='/participants/teams')return method==='GET';
  if(path==='/participants/me')return ['GET','POST','PATCH'].includes(method);
  if(path==='/participants/me/publication-consent')return ['GET','PATCH'].includes(method);
  if(path==='/participants/me/represented-country')return ['GET','PATCH'].includes(method);
  if(path==='/participants/me/usd-id')return method==='GET';
  if(path==='/participants/me/usd-id/rotate')return method==='POST';
  if(path==='/participants/me/cars')return ['GET','POST'].includes(method);
  if(/^\/cars\/[^/]+$/.test(path))return ['PATCH','DELETE'].includes(method);
  return false;
 }
 if(name==='RegistrationsController') {
  if(path==='/registrations/me')return method==='GET'||method==='POST';
  if(path==='/registrations/me/fee-quote')return method==='POST';
  if(/^\/registrations\/me\/[^/]+$/.test(path))return method==='DELETE';
  // Custom-role judges also participate: server verifies actual ownership.
  if(/^\/registrations\/[^/]+\/configuration$/.test(path))return method==='PATCH';
  if(/^\/registrations\/[^/]+$/.test(path))return method==='GET';
  return false;
 }
 if(name==='MediaController') {
  if(path==='/media/prepare'&&method==='POST')return ['PARTICIPANT_PHOTO','CAR_PHOTO','EXTERNAL_ACHIEVEMENT_PROOF'].includes(String(request.body?.targetType??'')) ||
    (request.body?.targetType==='SITE_ASSET'&&/^(?:team-post-|garage-journal-)/.test(String(request.body?.targetId??'')));

  if(path==='/media/complete'&&method==='POST')return true;
  if(path==='/media/upload'&&method==='PUT')return true;
  if(/^\/media\/view\/(participant_photo|car_photo)\/[^/]+$/.test(path)&&method==='GET')return true;
  if(/^\/media\/private-file\/external_achievement_proof\/[^/]+$/.test(path)&&method==='GET')return true;
  if(/^\/media\/private-file\/site_asset\/(?:team-post-|garage-journal-)[^/]+$/.test(path)&&method==='GET')return true;
  return false;
 }
 return false;
}

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const roles = this.reflector.getAllAndOverride<
      Array<'ADMIN' | 'PARTICIPANT'>
    >(ROLES_KEY, [context.getHandler(), context.getClass()]);
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    // Enforce the LAN-only contract BEFORE the ADMIN superuser shortcut.
    // Hiding controls in React is never a substitute for API authorization.
    if (process.env.USD_VENUE_LAN_MODE === 'true'
      && !isVenueApiAllowed(context.getClass().name,request.method,request.path)) {
      throw new ForbiddenException('В офлайн-режиме разрешена только работа на этапе');
    }

    // Public handlers are already allowed by JwtAuthGuard. Keep them public.
    if (!request.user) {
      if (!roles) return true;
      throw new ForbiddenException('Недостаточно прав для выполнения операции');
    }

    // JwtAuthGuard already derives this from the fresh DB row. Explicit scoped
    // mode must never enter a global ADMIN/custom-role path, even if a stale
    // internal principal happens to retain a former role. Internal test/support
    // actors without this field retain existing semantics; production protected
    // requests always receive the mode from JwtAuthGuard.
    if(request.user.sportAuthorityMode!==undefined&&request.user.sportAuthorityMode!=='LEGACY_RU'){
      request.user={...request.user,role:'PARTICIPANT',customRoleId:undefined,customRole:null};
    }
    // ADMIN is a permanent system superuser, independent of custom-role settings.
    if (request.user.role === 'ADMIN') return true;

    // Knowledge moderation is permanent ADMIN authority, not a custom module grant.
    if (/^\/wiki\/(?:admin|forum\/admin)(?:\/|$)/.test(permissionPath(request))) {
      throw new ForbiddenException('Редакция базы знаний доступна только ADMIN');
    }

    // Commercial fulfillment, payment recovery and fiscal/refund actions are
    // permanent ADMIN custody. Even a malformed/custom role grant cannot open them.
    if (/^\/market\/admin\/commercial(?:\/|$)/.test(permissionPath(request))) {
      throw new ForbiddenException('Коммерческие операции доступны только ADMIN');
    }

    if (request.user.customRoleId) {
      // User/role administration stays reserved to the permanent ADMIN role.
      // A custom permission matrix must never grant the ability to assign ADMIN
      // or manage the role system itself.
      if (context.getClass().name === 'AuthController' && permissionPath(request).startsWith('/auth/admin/')) {
        throw new ForbiddenException('Управление пользователями и ролями доступно только ADMIN');
      }
      if(isSelfServiceAction(request,context))return true;
      if (context.getClass().name === 'ResultsController' &&
          (/^\/results\/admin\/bassrace(?:\/|$)/.test(permissionPath(request)) ||
           /^\/results\/[^/]+\/delete$/.test(permissionPath(request)))) {
        throw new ForbiddenException('Импорт BassRace и удаление результатов доступны только ADMIN');
      }
      const module = controllerModule(context);
      const action = actionFor(request);
      // Result entry is delegated work; corrections and deletion remain ADMIN-only
      // even if a custom role's editable permission matrix is misconfigured.
      if (module === 'results' && (action === 'update' || action === 'delete')) {
        throw new ForbiddenException('Изменение и удаление результатов доступно только ADMIN');
      }
      const role = await this.prisma.role.findUnique({
        where: { id: request.user.customRoleId },
        select: { permissions: true },
      });
      if (!role || !hasPermission(role.permissions as PermissionMap, module, action)) {
        if(role&&context.getClass().name==='ConfigurationsController'){
          request.personalAccountAccess=true;
          return true;
        }
        throw new ForbiddenException('Недостаточно прав для выполнения операции');
      }
      return true;
    }

    if (!roles) return true;
    if (!roles.includes(request.user.role)) {
      throw new ForbiddenException('Недостаточно прав для выполнения операции');
    }
    return true;
  }
}
