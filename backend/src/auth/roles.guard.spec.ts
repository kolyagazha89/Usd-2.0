import { jest } from '@jest/globals';
import { ForbiddenException } from '@nestjs/common';
import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RolesGuard } from './roles.guard';

describe('RolesGuard', () => {
  const reflector = { getAllAndOverride: jest.fn() } as unknown as Reflector;
  const prisma: any = { role: { findUnique: jest.fn() } };
  let guard: RolesGuard;

  const context = (request: any, controllerName = 'StagesController') => ({
    getHandler: () => ({}),
    getClass: () => ({ name: controllerName }),
    switchToHttp: () => ({ getRequest: () => request }),
  }) as unknown as ExecutionContext;

  beforeEach(() => {
    jest.clearAllMocks();
    guard = new RolesGuard(reflector, prisma);
    (reflector.getAllAndOverride as jest.Mock).mockReturnValue(['ADMIN']);
    prisma.role.findUnique.mockResolvedValue({ permissions: { stages: ['view'] } });
  });

  it('voice intake requires registrations.create, including on the LAN',async()=>{
    const actor={sub:'operator',role:'PARTICIPANT',customRoleId:'role-1'};
    for(const path of ['/registrations/on-site/voice','/registrations/on-site/voice/prepare']){
    const ctx=context({method:'POST',path,user:actor},'RegistrationsController');
    prisma.role.findUnique.mockResolvedValue({permissions:{registrations:['view']}});
    await expect(guard.canActivate(ctx)).rejects.toBeInstanceOf(ForbiddenException);
    prisma.role.findUnique.mockResolvedValue({permissions:{registrations:['create']}});
    const old=process.env.USD_VENUE_LAN_MODE;
    try{process.env.USD_VENUE_LAN_MODE='true';await expect(guard.canActivate(ctx)).resolves.toBe(true)}
    finally{if(old===undefined)delete process.env.USD_VENUE_LAN_MODE;else process.env.USD_VENUE_LAN_MODE=old}
    await expect(guard.canActivate(context({method:'POST',path,user:{sub:'guest',role:'PARTICIPANT'}},'RegistrationsController'))).rejects.toBeInstanceOf(ForbiddenException);
    }
  });

  it('always grants the permanent ADMIN role access', async () => {
    const ctx = context({ method: 'DELETE', path: '/results/1', user: { sub: 'admin', role: 'ADMIN' } }, 'ResultsController');
    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(prisma.role.findUnique).not.toHaveBeenCalled();
  });

  it('never promotes a SCOPED actor through a stale global role, including ADMIN',async()=>{
    for(const role of ['ADMIN','PARTICIPANT']){
      const actor={sub:'regional',role,sportAuthorityMode:'SCOPED',customRoleId:'global'};
      await expect(guard.canActivate(context({method:'GET',path:'/stages',user:actor}))).rejects.toBeInstanceOf(ForbiddenException);
      expect(prisma.role.findUnique).not.toHaveBeenCalled();
    }
  });

  it('keeps commercial buyers including staff in their own checkout and USD ID, never grants operator privileges', async()=>{
    const user={sub:'buyer-fixture',role:'PARTICIPANT',customRoleId:'role-1'};
    const check=(method:string,path:string,name:string)=>guard.canActivate(context({method,path,user},name));
    const base='/market/commercial';
    for(const [method,path,name] of [
      ['GET',base+'/orders/me','MarketCommercialCheckoutController'],['GET',base+'/orders/me/order-1','MarketCommercialCheckoutController'],
      ['GET',base+'/orders/recovery/request-1','MarketCommercialCheckoutController'],['POST',base+'/orders','MarketCommercialCheckoutController'],['POST',base+'/orders/order-1/payment','MarketCommercialCheckoutController'],
      ['POST',base+'/orders/order-1/payment/reconcile','MarketCommercialCheckoutController'],['POST',base+'/orders/order-1/cancel','MarketCommercialCheckoutController'],
      ['POST',base+'/delivery/drafts','MarketCommercialCheckoutController'],['GET',base+'/delivery/drafts/draft-1','MarketCommercialCheckoutController'],
      ['GET',base+'/delivery/drafts/draft-1/cities','MarketCommercialCheckoutController'],['GET',base+'/delivery/drafts/draft-1/points','MarketCommercialCheckoutController'],
      ['POST',base+'/delivery/drafts/draft-1/quote','MarketCommercialCheckoutController'],['POST',base+'/delivery/accept','MarketCommercialCheckoutController'],
      ['POST',base+'/receiving-options','MarketCommercialCatalogController'],['GET',base+'/pickup-proof/status','MarketCommercialPickupController'],
      ['POST',base+'/pickup-proof','MarketCommercialPickupController'],
    ])await expect(check(method,path,name)).resolves.toBe(true);
    expect(prisma.role.findUnique).not.toHaveBeenCalled();
    for(const [method,path,name] of [
      ['GET',base+'/orders/foreign','MarketCommercialCheckoutController'],['POST',base+'/orders/me/foreign','MarketCommercialCheckoutController'],
      ['DELETE',base+'/pickup-proof','MarketCommercialPickupController'],['POST',base+'/pickup-proof/stolen','MarketCommercialPickupController'],
      ['GET',base+'/orders/me','StagesController'],
    ]){
      prisma.role.findUnique.mockResolvedValue({permissions:{}});
      await expect(check(method,path,name)).rejects.toBeInstanceOf(ForbiddenException);
    }
    prisma.role.findUnique.mockResolvedValue({permissions:{marketCommercialOperator:['*'],marketcommercialoperator:['*']}});
    await expect(check('POST','/market/admin/commercial/orders','MarketCommercialOperatorController')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(check('GET','/MARKET/ADMIN/COMMERCIAL/ORDERS/order-1/','MarketCommercialOperatorController')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('keeps Wiki author revert self-service and moderation permanent ADMIN only',async()=>{
    const user={sub:'author',role:'PARTICIPANT',customRoleId:'role-1'};
    prisma.role.findUnique.mockResolvedValue({permissions:{wikicontribution:['*'],wikiforum:['*']}});
    await expect(guard.canActivate(context({method:'POST',path:'/wiki/me/article/revert',user},'WikiContributionController'))).resolves.toBe(true);
    expect(prisma.role.findUnique).not.toHaveBeenCalled();
    for(const path of ['/wiki/admin/article/published','/WIKI/ADMIN/article/published/photos/photo/','/wiki/forum/admin/threads/article'])
      await expect(guard.canActivate(context({method:'GET',path,user},path.includes('forum')?'WikiForumController':'WikiContributionController'))).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('uses the custom role permission matrix for protected modules', async () => {
    const ctx = context({ method: 'GET', path: '/stages', user: { sub: 'custom', role: 'PARTICIPANT', customRoleId: 'role-1' } });
    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(prisma.role.findUnique).toHaveBeenCalledWith({
      where: { id: 'role-1' },
      select: { permissions: true },
    });
  });

  it.each(['/site-settings/component-brands/merge','/SITE-SETTINGS/COMPONENT-BRANDS/MERGE/'])(
    'requires siteSettings.update, not create, for brand merge at %s', async path => {
      const actor={sub:'staff',role:'PARTICIPANT',customRoleId:'role-1'};
      const ctx=context({method:'POST',path,user:actor},'SiteSettingsController');
      prisma.role.findUnique.mockResolvedValue({permissions:{siteSettings:['view','create']}});
      await expect(guard.canActivate(ctx)).rejects.toBeInstanceOf(ForbiddenException);
      prisma.role.findUnique.mockResolvedValue({permissions:{siteSettings:['update']}});
      await expect(guard.canActivate(ctx)).resolves.toBe(true);
    });

  it('allows a custom role with imports view access to read the data-quality report', async () => {
    prisma.role.findUnique.mockResolvedValue({ permissions: { imports: ['view'] } });
    const ctx = context({ method: 'GET', path: '/data-quality/report', user: { sub: 'custom', role: 'PARTICIPANT', customRoleId: 'role-1' } }, 'DataQualityController');
    await expect(guard.canActivate(ctx)).resolves.toBe(true);
  });

  it('allows a custom role with imports view access to run the read-only normalization dry-run', async () => {
    prisma.role.findUnique.mockResolvedValue({ permissions: { imports: ['view'] } });
    const ctx = context({ method: 'GET', path: '/admin/data-quality/normalization/dry-run', user: { sub: 'custom', role: 'PARTICIPANT', customRoleId: 'role-1' } }, 'NormalizationDryRunController');
    await expect(guard.canActivate(ctx)).resolves.toBe(true);
  });

  it('treats media upload as a create action for custom roles', async () => {
    prisma.role.findUnique.mockResolvedValue({ permissions: { media: ['create'] } });
    const ctx = context({ method: 'PUT', path: '/media/upload', user: { sub: 'custom', role: 'PARTICIPANT', customRoleId: 'role-1' } }, 'MediaController');
    await expect(guard.canActivate(ctx)).resolves.toBe(true);
  });

  it('denies a custom role when the requested action is not granted', async () => {
    prisma.role.findUnique.mockResolvedValue({ permissions: { stages: ['view'] } });
    const ctx = context({ method: 'DELETE', path: '/stages/1', user: { sub: 'custom', role: 'PARTICIPANT', customRoleId: 'role-1' } });
    await expect(guard.canActivate(ctx)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('allows a custom judge role to enter results when create is granted', async () => {
    prisma.role.findUnique.mockResolvedValue({ permissions: { results: ['view', 'create'] } });
    const ctx = context({ method: 'POST', path: '/results', user: { sub: 'judge', role: 'PARTICIPANT', customRoleId: 'role-1' } }, 'ResultsController');
    await expect(guard.canActivate(ctx)).resolves.toBe(true);
  });

  it('keeps result corrections ADMIN-only even when a custom role is granted update/delete', async () => {
    prisma.role.findUnique.mockResolvedValue({ permissions: { results: ['view', 'create', 'update', 'delete'] } });
    const ctx = context({ method: 'PATCH', path: '/results/1', user: { sub: 'judge', role: 'PARTICIPANT', customRoleId: 'role-1' } }, 'ResultsController');
    await expect(guard.canActivate(ctx)).rejects.toThrow('Изменение и удаление результатов доступно только ADMIN');
    expect(prisma.role.findUnique).not.toHaveBeenCalled();
  });

  it('allows only personal threaded discussion actions for a custom judge without discussion permissions', async () => {
    (reflector.getAllAndOverride as jest.Mock).mockReturnValue(['PARTICIPANT']);
    const user = { sub: 'judge', role: 'PARTICIPANT', customRoleId: 'role-1' };
    const comment = '/garage-journal/cars/car-1/articles/article-1/comments/comment-1';
    const discussion = (method: string, path: string) => context({ method, path, user }, 'GarageDiscussionController');
    for (const method of ['PUT', 'DELETE']) {
      await expect(guard.canActivate(discussion(method, comment + '/reaction'))).resolves.toBe(true);
    }
    await expect(guard.canActivate(discussion('GET', comment + '/replies/me'))).resolves.toBe(true);
    expect(prisma.role.findUnique).not.toHaveBeenCalled();

    for (const [method, path] of [
      ['GET', comment + '/reaction'],
      ['POST', comment + '/reaction'],
      ['PATCH', comment + '/replies/me'],
      ['GET', comment + '/replies/me/other'],
    ]) {
      await expect(guard.canActivate(discussion(method, path))).rejects.toBeInstanceOf(ForbiddenException);
    }
    (reflector.getAllAndOverride as jest.Mock).mockReturnValue(['ADMIN']);
    await expect(guard.canActivate(discussion('GET', '/garage-journal/admin/reports'))).rejects.toBeInstanceOf(ForbiddenException);
    await expect(guard.canActivate(discussion('PATCH', '/garage-journal/admin/reports/reply-fixture'))).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('allows custom staff to use only explicit personal studio and work PATCH routes', async () => {
    (reflector.getAllAndOverride as jest.Mock).mockReturnValue(['PARTICIPANT']);
    const user = { sub: 'studio-owner', role: 'PARTICIPANT', customRoleId: 'role-1' };
    const studio = '/studio-applications/me/cabinet/studio-fixture/works/work-fixture';
    const action = (method: string, path: string, name = 'StudioApplicationsController') =>
      guard.canActivate(context({ method, path, user }, name));
    await expect(action('PATCH', studio + '/document')).resolves.toBe(true);
    await expect(action('PATCH', studio.toUpperCase() + '/VISIBILITY/')).resolves.toBe(true);
    const ownerVisibility=studio.replace(/\/works\/work-fixture$/,'/visibility');
    await expect(action('PATCH',ownerVisibility)).resolves.toBe(true);
    const logo=studio.replace(/\/works\/work-fixture$/,'/logo');
    await expect(action('POST',logo)).resolves.toBe(true);
    await expect(action('PATCH',logo)).resolves.toBe(true);
    const order=studio.replace(/work-fixture$/,'order');
    await expect(action('PATCH',order)).resolves.toBe(true);
    const portfolio=studio.replace(/\/works\/work-fixture$/,'/portfolio');
    await expect(action('GET',portfolio)).resolves.toBe(true);
    await expect(action('GET',portfolio+'/work-fixture')).resolves.toBe(true);
    await expect(action('PATCH',portfolio+'/work-fixture/document')).resolves.toBe(true);
    await expect(action('PATCH',portfolio+'/work-fixture/visibility')).resolves.toBe(true);
    await expect(action('PATCH',portfolio+'/order')).resolves.toBe(true);
    expect(prisma.role.findUnique).not.toHaveBeenCalled();

    for (const [method, path] of [
      ['POST', portfolio], ['GET', portfolio+'/work-fixture/document'], ['PATCH',portfolio+'/work-fixture'],
      ['DELETE',portfolio+'/work-fixture'], ['PATCH',portfolio+'/work-fixture/order'],
      ['PATCH',portfolio.replace('/me/','/admin/')+'/order'],
      ['GET', order], ['POST', order], ['PATCH', order+'/extra'],
      ['GET',logo],['DELETE',logo],['POST',logo+'/extra'],['PATCH',logo.replace('/me/','/admin/')],
      ['GET',ownerVisibility], ['POST',ownerVisibility], ['PATCH',ownerVisibility+'/extra'],
      ['GET', studio + '/document'], ['POST', studio + '/document'],
      ['PUT', studio + '/visibility'], ['DELETE', studio + '/visibility'],
      ['PATCH', studio + '/document/history'], ['PATCH', studio + '/moderation'],
      ['PATCH', studio.replace('/me/', '/admin/') + '/document'],
    ]) {
      await expect(action(method, path)).rejects.toBeInstanceOf(ForbiddenException);
    }
    await expect(action('PATCH', studio + '/document', 'StagesController')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('keeps built-in role restrictions when no custom role is assigned', async () => {
    (reflector.getAllAndOverride as jest.Mock).mockReturnValue(['ADMIN']);
    const ctx = context({ method: 'GET', path: '/stages', user: { sub: 'judge', role: 'PARTICIPANT' } });
    await expect(guard.canActivate(ctx)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('reserves admin user and role management endpoints to ADMIN', async () => {
    const ctx = context({ method: 'POST', path: '/auth/admin/roles', user: { sub: 'custom', role: 'PARTICIPANT', customRoleId: 'role-1' } }, 'AuthController');
    await expect(guard.canActivate(ctx)).rejects.toThrow('Управление пользователями и ролями доступно только ADMIN');
    expect(prisma.role.findUnique).not.toHaveBeenCalled();
  });
  it.each(['/AUTH/admin/users/custom/role', '/Auth/ADMIN/roles/'])(
    'keeps the ADMIN boundary for the Express route variant %s',
    async (path) => {
      const ctx = context({ method: 'PATCH', path, user: { sub: 'custom', role: 'PARTICIPANT', customRoleId: 'role-1' } }, 'AuthController');
      await expect(guard.canActivate(ctx)).rejects.toBeInstanceOf(ForbiddenException);
      expect(prisma.role.findUnique).not.toHaveBeenCalled();
    },
  );
  it('allows staff self-service without granting unrelated admin permissions', async () => {
    prisma.role.findUnique.mockResolvedValue({permissions:{inspections:['view']}});
    for (const [name,path,method] of [
      ['ParticipantsController','/participants/me','GET'],
      ['ParticipantsController','/participants/me','POST'],
      ['ParticipantsController','/participants/me/cars','POST'],
      ['ParticipantsController','/cars/my-car','PATCH'],
      ['RegistrationsController','/registrations/me','GET'],
      ['RegistrationsController','/registrations/me','POST'],
      ['RegistrationsController','/registrations/me/fee-quote','POST'],
      ['RegistrationsController','/registrations/me/reg-1','DELETE'],
      ['RegistrationsController','/registrations/reg-1/configuration','PATCH'],
      ['AuthController','/auth/legal-consent','PATCH'],
      ['MediaController','/media/prepare','POST'],
    ] as const) {
      const request:any={method,path,body:path==='/media/prepare'?{targetType:'CAR_PHOTO'}:{},user:{sub:'judge',role:'PARTICIPANT',customRoleId:'role-1'}};
      await expect(guard.canActivate(context(request,name))).resolves.toBe(true);
    }
  });

  it.each([
    ['GET', '/participants/me/publication-consent'],
    ['PATCH', '/participants/me/publication-consent'],
    ['GET', '/PARTICIPANTS/ME/PUBLICATION-CONSENT/'],
    ['PATCH', '/PARTICIPANTS/ME/PUBLICATION-CONSENT/'],
    ['GET', '/participants/me/represented-country'],
    ['PATCH', '/participants/me/represented-country'],
  ])('allows custom staff to %s their own publication consent at %s', async (method, path) => {
    prisma.role.findUnique.mockResolvedValue({ permissions: { inspections: ['view'] } });
    const request = { method, path, user: { sub: 'judge', role: 'PARTICIPANT', customRoleId: 'role-1' } };
    await expect(guard.canActivate(context(request, 'ParticipantsController'))).resolves.toBe(true);
    expect(prisma.role.findUnique).not.toHaveBeenCalled();
  });

  it.each([
    ['DELETE', '/participants/me/publication-consent'],
    ['POST', '/participants/me/publication-consent'],
    ['PATCH', '/participants/other/publication-consent'],
    ['GET', '/participants/me/publication-consent/history'],
    ['DELETE', '/participants/me/represented-country'],
    ['PATCH', '/participants/other/represented-country'],
  ])('does not broaden custom staff rights to %s %s', async (method, path) => {
    prisma.role.findUnique.mockResolvedValue({ permissions: { inspections: ['view'] } });
    const request = { method, path, user: { sub: 'judge', role: 'PARTICIPANT', customRoleId: 'role-1' } };
    await expect(guard.canActivate(context(request, 'ParticipantsController'))).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('does not mistake an equipment completion URL for blanket registration update access', async () => {
    prisma.role.findUnique.mockResolvedValue({permissions:{inspections:['view']}});
    const actor={sub:'judge',role:'PARTICIPANT',customRoleId:'role-1'};
    await expect(guard.canActivate(context({
      method:'PATCH',path:'/registrations/reg-1/configuration',user:actor,
    },'RegistrationsController'))).resolves.toBe(true);
    await expect(guard.canActivate(context({
      method:'PATCH',path:'/registrations/reg-1',user:actor,
    },'RegistrationsController'))).rejects.toBeInstanceOf(ForbiddenException);
    await expect(guard.canActivate(context({
      method:'POST',path:'/registrations/on-site/profile',user:actor,
    },'RegistrationsController'))).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('checks owner-only configuration access when staff has no configurations permission', async () => {
    prisma.role.findUnique.mockResolvedValue({ permissions:{results:['view','create']} });
    const request:any={method:'GET',path:'/cars/private/configurations',user:{sub:'judge',role:'PARTICIPANT',customRoleId:'role-1'}};
    await expect(guard.canActivate(context(request,'ConfigurationsController'))).resolves.toBe(true);
    expect(request.personalAccountAccess).toBe(true);
  });

  it('does not grant custom staff blanket access to the media library or site assets', async () => {
    prisma.role.findUnique.mockResolvedValue({permissions:{inspections:['view']}});
    for(const request of [
      {method:'POST',path:'/media/prepare',body:{targetType:'SITE_ASSET'}},
      {method:'DELETE',path:'/media/library/SITE_ASSET/test'},
      {method:'PATCH',path:'/stages/other-stage'},
    ]) {
      await expect(guard.canActivate(context({...request,user:{sub:'judge',role:'PARTICIPANT',customRoleId:'role-1'}},request.path.startsWith('/media')?'MediaController':'StagesController'))).rejects.toBeInstanceOf(ForbiddenException);
    }
  });

  it.each([
    '/media/view/PARTICIPANT_PHOTO/person-1',
    '/media/view/CAR_PHOTO/car-1',
    '/media/private-file/SITE_ASSET/team-post-post-1',
    '/MeDiA/ViEw/PARTICIPANT_PHOTO/person-1/',
    '/MeDiA/ViEw/CAR_PHOTO/car-1/',
    '/MeDiA/PrIvAtE-FiLe/SITE_ASSET/team-post-post-1/',
  ])('allows custom staff personal media access through %s', async (path) => {
    prisma.role.findUnique.mockResolvedValue({ permissions: { inspections: ['view'] } });
    const ctx = context({ method: 'GET', path, user: { sub: 'judge', role: 'PARTICIPANT', customRoleId: 'role-1' } }, 'MediaController');
    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(prisma.role.findUnique).not.toHaveBeenCalled();
  });

  it.each([
    '/media/view/SITE_ASSET/other-asset',
    '/media/private-file/SITE_ASSET/other-asset',
  ])('keeps unrelated private site media permission-protected at %s', async (path) => {
    prisma.role.findUnique.mockResolvedValue({ permissions: { inspections: ['view'] } });
    const ctx = context({ method: 'GET', path, user: { sub: 'judge', role: 'PARTICIPANT', customRoleId: 'role-1' } }, 'MediaController');
    await expect(guard.canActivate(ctx)).rejects.toBeInstanceOf(ForbiddenException);
  });


  it('permits only personal disqualification lookup for custom judges without admin disclosure', async () => {
    const user = { sub: 'judge', role: 'PARTICIPANT', customRoleId: 'role-1', participantId: 'participant-1' };
    const personal = context({ method: 'GET', path: '/disqualifications/me', user }, 'DisqualificationsController');
    await expect(guard.canActivate(personal)).resolves.toBe(true);
    expect(prisma.role.findUnique).not.toHaveBeenCalled();

    const adminList = context({ method: 'GET', path: '/disqualifications', user }, 'DisqualificationsController');
    await expect(guard.canActivate(adminList)).rejects.toBeInstanceOf(ForbiddenException);
    const byOtherProfile = context({ method: 'GET', path: '/disqualifications/participant/other/stage/one', user }, 'DisqualificationsController');
    await expect(guard.canActivate(byOtherProfile)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it.each(['/results/admin/bassrace/preview', '/RESULTS/ADMIN/BASSRACE/PREVIEW/', '/results/admin/bassrace/commit', '/results/result-1/delete'])(
    'reserves administrative result operations to ADMIN at %s',
    async (path) => {
      prisma.role.findUnique.mockResolvedValue({ permissions: { results: ['view', 'create', 'update', 'delete'] } });
      const ctx = context({ method: 'POST', path, user: { sub: 'judge', role: 'PARTICIPANT', customRoleId: 'role-1' } }, 'ResultsController');
      await expect(guard.canActivate(ctx)).rejects.toBeInstanceOf(ForbiddenException);
    },
  );

});
