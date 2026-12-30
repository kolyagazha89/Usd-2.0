import {
  BadRequestException,
  ConflictException,
  GoneException,
  Injectable,
  Logger,
  NotFoundException,
  HttpException,
  OnModuleDestroy,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { russianStageWhere, russianRegistrationWhere } from '../common/sporting-scope';
import {lockSiteSettings} from '../site-settings/catalog-concurrency';
import {siteFeatureEnabled} from '../site-settings/feature-controls';
import {loadPushTemplates,pushTemplateRevision,renderPushTemplate,validatePushTemplates,type PushTemplateKey} from './push-templates';
import { AuditService } from '../common/audit/audit.service';
import { PushTransport } from './push.transport';
import {sportAccountPath,sportEventPrefix,sportPushEvents} from './sport-push-events';
import { safePushPath } from './push-endpoint';
import {studioAdminCategory,studioDecisionCategory,studioBacklog,studioRequestPrefix,studioAdminPath,studioAcceptedPath,studioDeclinedPath,
 validStudioId,newStudioRequests,newStudioDecisions,decisionEvent,studioStillCurrent} from './studio-push-events';
import {wikiDecisionCategory,wikiDecisionPath,wikiDecisionEventKey,parseWikiDecisionKey,newWikiDecisions,wikiDecisionStillCurrent} from './wiki-push-events';
import { configurationStillPending, pendingEquipmentClassProjection } from '../registrations/pending-configuration';
import type {
  PushAnnouncementDto,
  PushPreferencesDto,
  PushSubscribeDto,
} from './push.dto';

const adminCategories = ['profileLinks', 'catalogRequests', 'externalAchievements',studioAdminCategory] as const;
type Category = 'registrationOpen' | 'reminders' | 'announcements' | typeof studioDecisionCategory | typeof wikiDecisionCategory | typeof adminCategories[number];
const adminCategory = (category: Category): category is typeof adminCategories[number] => adminCategories.some(value => value === category);
const preferenceCategory=(category:Category)=>adminCategory(category)||category===studioDecisionCategory||category===wikiDecisionCategory?'announcements':category;
const achievementBacklog = 'external-achievement-backlog:v1';
const achievementPrefix = 'external-achievement-request:';
const achievementPath = '/admin/external-achievements';
function calendarDaysUntil(date: Date, now: Date) {
  const day = (value: Date) =>
    Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate());
  return Math.round((day(date) - day(now)) / 86400000);
}
const publicSubscription = {
  id: true,
  registrationOpen: true,
  reminders: true,
  announcements: true,
  consentAt: true,
  consentVersion: true,
  createdAt: true,
} as const;
@Injectable()
export class PushService implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>;
  private running = false;
  private readonly logger = new Logger(PushService.name);
  constructor(
    private readonly db: PrismaService,
    private readonly transport: PushTransport,
    private readonly audit: AuditService,
  ) {}
  onModuleInit() {
    if (!this.transport.configured() || process.env.USD_VENUE_LAN_MODE==='true') return;
    this.timer = setInterval(() => void this.tick(), 60000);
    this.timer.unref();
    void this.tick();
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }
  private async tick() {
    if (this.running) return;
    this.running = true;
    try {
      await this.schedule();
      await this.scheduleProfileLinks();
      await this.scheduleCatalogRequests();
      await this.scheduleExternalAchievements().catch(() => this.logger.error('Achievement PUSH preparation failed'));
      await this.scheduleStudioApplications().catch(()=>this.logger.error('Studio PUSH preparation failed'));
      await this.scheduleWikiDecisions().catch(()=>this.logger.error('Wiki PUSH preparation failed'));
      await this.scheduleSports().catch(()=>this.logger.error('Sports PUSH preparation failed'));
      await this.processQueue();
      await this.pruneHistory();
    } catch {
      this.logger.error(
        'Push worker failed; details omitted to protect subscription credentials',
      );
    } finally {
      this.running = false;
    }
  }
  /** History for subscriptions still owned by the requesting account.
   * Provider acceptance is not evidence that a phone displayed a message. */
  async history(userId:string,isAdmin:boolean){
    const categories=['registrationOpen','reminders','announcements',studioDecisionCategory,wikiDecisionCategory,...(isAdmin?adminCategories:[])];
    const rows=await this.db.pushMessage.findMany({
      where:{category:{in:categories},deliveries:{some:{subscription:{userId}}}},
      orderBy:[{createdAt:'desc'},{id:'asc'}],take:50,
      select:{id:true,title:true,body:true,path:true,category:true,createdAt:true,deliveries:{where:{subscription:{userId}},select:{status:true,acceptedAt:true}}}
    });
    return rows.map(({deliveries,...message})=>({...message,statuses:[...new Set(deliveries.map(row=>row.status))]}));
  }
  async list(userId: string) {
    return {
      enabled: this.transport.configured(),
      publicKey: this.transport.publicKey(),
      consentVersion: 'web-push-v1',
      subscriptions: await this.db.pushSubscription.findMany({
        where: { userId },
        select: publicSubscription,
        orderBy: { createdAt: 'desc' },
      }),
    };
  }
  private preferencesData(input: PushPreferencesDto) {
    for (const key of [
      'registrationOpen',
      'reminders',
      'announcements',
    ] as const)
      if (typeof input?.[key] !== 'boolean')
        throw new BadRequestException('Укажите предпочтения уведомлений');
    return {
      registrationOpen: input.registrationOpen,
      reminders: input.reminders,
      announcements: input.announcements,
    };
  }
  async subscribe(userId: string, input: PushSubscribeDto) {
    if (!this.transport.configured())
      throw new ServiceUnavailableException('Push-уведомления пока недоступны');
    if (input?.consent !== true || input.consentVersion !== 'web-push-v1')
      throw new BadRequestException('Нужно явное согласие на push-уведомления');
    const preferences = this.preferencesData(input);
    const user = await this.db.user.findFirst({
      where: { id: userId, isActive: true, emailVerifiedAt: { not: null } },
      select: { id: true },
    });
    if (!user)
      throw new BadRequestException('Сначала подтвердите email аккаунта');
    const checked = await this.transport.validate(input);
    return this.db
      .$transaction(
        async (tx) => {
          const existing = await tx.pushSubscription.findUnique({
            where: { endpoint: checked.endpoint },
          });
          if (existing && existing.userId !== userId)
            throw new ConflictException(
              'Этот браузер подключён к другому аккаунту. Отключите уведомления в том аккаунте или в настройках браузера',
            );
          if (
            !existing &&
            (await tx.pushSubscription.count({ where: { userId } })) >= 10
          )
            throw new BadRequestException(
              'Можно подключить до 10 браузеров. Сначала удалите старую подписку',
            );
          try {
            const saved = await tx.pushSubscription.upsert({
              where: { endpoint: checked.endpoint },
              create: {
                userId,
                endpoint: checked.endpoint,
                p256dh: checked.keys.p256dh,
                auth: checked.keys.auth,
                consentVersion: input.consentVersion,
                ...preferences,
              },
              update: {
                p256dh: checked.keys.p256dh,
                auth: checked.keys.auth,
                consentAt: new Date(),
                consentVersion: input.consentVersion,
                ...preferences,
              },
              select: publicSubscription,
            });
            await tx.auditLog.create({
              data: {
                userId,
                action: 'PUSH_CONSENT_GRANTED',
                entity: 'PushSubscription',
                entityId: saved.id,
                metadata: {
                  version: 'web-push-v1',
                  source: 'participant-settings',
                  ...preferences,
                },
              },
            });
            return saved;
          } catch (error) {
            if ((error as { code?: string })?.code === 'P2002')
              throw new ConflictException(
                'Подписка уже подключена. Обновите страницу',
              );
            throw error;
          }
        },
        { isolationLevel: 'Serializable' },
      )
      .catch((error) => {
        if (error instanceof HttpException) throw error;
        if ((error as { code?: string })?.code === 'P2034')
          throw new ConflictException(
            'Настройки изменились. Повторите подключение',
          );
        throw new ServiceUnavailableException(
          'Не удалось сохранить подписку. Повторите позже',
        );
      });
  }
  async preferences(userId: string, id: string, input: PushPreferencesDto) {
    const result = await this.db.pushSubscription.updateMany({
      where: { id, userId },
      data: this.preferencesData(input),
    });
    if (result.count !== 1) throw new NotFoundException('Подписка не найдена');
    await this.audit.log({
      userId,
      action: 'PUSH_PREFERENCES_UPDATED',
      entity: 'PushSubscription',
      entityId: id,
      metadata: this.preferencesData(input),
    });
    return { success: true };
  }
  async remove(userId: string, id: string) {
    const result = await this.db.pushSubscription.deleteMany({
      where: { id, userId },
    });
    if (result.count !== 1) throw new NotFoundException('Подписка не найдена');
    await this.audit.log({
      userId,
      action: 'PUSH_CONSENT_REVOKED',
      entity: 'PushSubscription',
      entityId: id,
      metadata: { source: 'participant-settings' },
    });
    return { success: true };
  }
  /**
   * An actual Web Push network test, never a broadcast. The request is bound
   * to the current authenticated ADMIN's own consented browser subscription.
   * This bypasses the announcement queue intentionally: it must not touch
   * subscribers or their topic preferences and is never auto-retried.
   */
  private readonly recentDeviceTests = new Map<string, number>();
  async testCurrentDevice(userId: string, endpoint: string) {
    if (!this.transport.configured())
      throw new ServiceUnavailableException('Серверная отправка PUSH пока не настроена');
    if (typeof endpoint !== 'string' || endpoint.length > 2048 || !endpoint.startsWith('https://'))
      throw new BadRequestException('Некорректный адрес браузерной подписки');
    const subscription = await this.db.pushSubscription.findFirst({
      where: {
        userId,
        endpoint,
        user: { isActive: true, emailVerifiedAt: { not: null } },
      },
      select: { id: true, endpoint: true, p256dh: true, auth: true },
    });
    if (!subscription)
      throw new BadRequestException('Этот браузер не подключён к PUSH вашего аккаунта USD. Сначала включите уведомления в личном кабинете.');
    const now = Date.now();
    const last = this.recentDeviceTests.get(userId) ?? 0;
    if (now - last < 30000)
      throw new HttpException('Повторить тест доставки можно через 30 секунд', 429);
    // Set before asynchronous sending: overlapping clicks cannot fan out.
    this.recentDeviceTests.set(userId, now);
    if (this.recentDeviceTests.size > 1000) {
      for (const [id, timestamp] of this.recentDeviceTests) {
        if (now - timestamp > 60000) this.recentDeviceTests.delete(id);
      }
    }
    try {
      const status = await this.transport.send(
        {
          endpoint: subscription.endpoint,
          keys: { p256dh: subscription.p256dh, auth: subscription.auth },
        },
        {
          title: 'USD · Проверка PUSH',
          body: 'Сервер USD отправил тест только на это устройство.',
          path: '/',
          tag: 'usd-admin-device-test',
        },
      );
      // Provider acceptance is not a guarantee of device display.
      void this.audit.log({
        userId,
        action: 'PUSH_DEVICE_TEST_ACCEPTED',
        entity: 'PushSubscription',
        entityId: subscription.id,
        metadata: { providerStatus: status },
      }).catch(() => this.logger.warn('Push device test audit unavailable'));
      return {
        success: true,
        providerAccepted: true,
        deliveryConfirmed: false,
        message: 'PUSH-сервис принял запрос. Проверьте уведомление на этом устройстве; показ не гарантирован.',
      };
    } catch (error) {
      const code = (error as { statusCode?: unknown })?.statusCode;
      if (code === 404 || code === 410) {
        await this.db.pushSubscription.deleteMany({
          where: { id: subscription.id, userId },
        });
        throw new GoneException('Подписка браузера устарела. Подключите PUSH снова в личном кабинете.');
      }
      this.logger.warn('Push test provider rejected request; details suppressed');
      throw new ServiceUnavailableException('Не удалось доставить тест в PUSH-сервис. Проверьте сеть сервера и настройки VAPID.');
    }
  }

  /** ADMIN-only editor; templates live in existing site settings (no DB migration). */
  async listTemplates(){
    const row=await this.db.siteSettings?.findUnique({where:{id:'default'},select:{registration:true}});
    const templates=loadPushTemplates(row?.registration);
    return {templates,revision:pushTemplateRevision(templates)};
  }
  async updateTemplates(userId:string,input:{revision:string;templates:unknown}){
    if(!input||typeof input.revision!=='string'||!/^[a-f0-9]{64}$/.test(input.revision))
      throw new BadRequestException('Обновите страницу редактора PUSH перед сохранением.');
    const templates=validatePushTemplates(input.templates);
    return this.db.$transaction(async tx=>{
      await lockSiteSettings(tx);
      const row=await tx.siteSettings.findUnique({where:{id:'default'},select:{registration:true}});
      if(!row)throw new ServiceUnavailableException('Настройки USD ещё не созданы.');
      const current=loadPushTemplates(row.registration);
      if(input.revision!==pushTemplateRevision(current))
        throw new ConflictException('Шаблоны PUSH изменил другой администратор. Обновите редактор.');
      const registration=(row.registration&&typeof row.registration==='object'&&!Array.isArray(row.registration))
        ? row.registration as Record<string,unknown>:{};
      const stored=templates.map(({key,enabled,title,body})=>({key,enabled,title,body}));
      await tx.siteSettings.update({where:{id:'default'},data:{registration:{...registration,pushTemplates:stored}}});
      const changes=templates.filter(t=>{
        const old=current.find(x=>x.key===t.key)!;
        return t.enabled!==old.enabled||t.title!==old.title||t.body!==old.body;
      }).map(t=>t.key);
      await tx.auditLog.create({data:{
        userId,action:'PUSH_TEMPLATES_UPDATED',entity:'SiteSettings',entityId:'default',
        metadata:{changedKeys:changes},
      }});
      return {templates,revision:pushTemplateRevision(templates)};
    });
  }
  private async enqueueAutomatic(
    key:PushTemplateKey,
    input:{eventKey:string;category:Category;path:string;stageId?:string;userIds?:string[]},
    vars:{stageName?:string}={},
  ){
    const templates=(await this.listTemplates()).templates;
    const rendered=renderPushTemplate(templates,key,vars);
    if(!rendered)return;
    return this.enqueue({...input,...rendered});
  }
  private async enqueue(input: {
    eventKey: string;
    category: Category;
    title: string;
    body: string;
    path: string;
    stageId?: string;
    createdByUserId?: string;
    userIds?: string[];
  }) {
    if(input.category===wikiDecisionCategory&&(input.path!==wikiDecisionPath||input.userIds?.length!==1||!input.userIds[0]||!parseWikiDecisionKey(input.eventKey)))
      throw new BadRequestException('Некорректное уведомление редакции');
    // Only internal administrative events may use these exact destinations.
    // User-authored announcements still pass the existing public allowlist.
    const path = ((input.category === 'profileLinks' && ['/admin/profile-links', '/admin/participants'].includes(input.path))
      || (input.category === 'catalogRequests' && input.path === '/admin/inbox')
      || (input.category === 'externalAchievements' && input.path === achievementPath)
      || (input.category === studioAdminCategory && input.path === studioAdminPath)
      || (input.category === studioDecisionCategory && [studioAcceptedPath,studioDeclinedPath].includes(input.path)))
      ? input.path : safePushPath(input.path);
    return this.db
      .$transaction(async (tx) => {
        const existing = await tx.pushMessage.findUnique({
          where: { eventKey: input.eventKey },
        });
        if (existing) return existing;
        const subscriptions = await tx.pushSubscription.findMany({
          where: {
            [preferenceCategory(input.category)]: true,
            user: {
              isActive: true, emailVerifiedAt: { not: null },
              ...(adminCategory(input.category) ? { role: 'ADMIN' as const } : {}),
            },
            ...(input.userIds ? { userId: { in: input.userIds } } : {}),
          },
          select: { id: true },
        });
        // Do not consume a moderation event or decision while no eligible device can receive it.
        if (['externalAchievements',studioAdminCategory,studioDecisionCategory,wikiDecisionCategory].includes(input.category) && !subscriptions.length) return null;
        return tx.pushMessage.create({
          data: {
            eventKey: input.eventKey,
            category: input.category,
            title: input.title,
            body: input.body,
            path,
            stageId: input.stageId,
            createdByUserId: input.createdByUserId,
            deliveries: {
              create: subscriptions.map((s) => ({ subscriptionId: s.id })),
            },
          },
        });
      })
      .catch(async (error) => {
        if ((error as { code?: string })?.code === 'P2002')
          return this.db.pushMessage.findUniqueOrThrow({
            where: { eventKey: input.eventKey },
          });
        throw error;
      });
  }
  async announce(userId: string, input: PushAnnouncementDto) {
    if (!this.transport.configured())
      throw new ServiceUnavailableException('Push-уведомления пока недоступны');
    if (input.confirmed !== true)
      throw new BadRequestException('Подтвердите отправку уведомления');
    if (
      !/^[0-9a-f-]{36}$/i.test(input.requestKey) ||
      !input.title?.trim() ||
      input.title.length > 80 ||
      !input.body?.trim() ||
      input.body.length > 240
    )
      throw new BadRequestException('Проверьте текст уведомления');
    let userIds: string[] | undefined;
    if (input.stageId) {
      const stage = await this.db.stage.findFirst({
        where: {
          id: input.stageId,
          ...russianStageWhere(),
          isDeleted: false,
          status: { in: ['PUBLISHED', 'COMPLETED'] },
        },
      });
      if (!stage) throw new NotFoundException('Опубликованный этап не найден');
      userIds = await this.stageUserIds(input.stageId);
    }
    const message = await this.enqueue({
      eventKey: 'announcement:' + userId + ':' + input.requestKey,
      category: 'announcements',
      title: input.title.trim(),
      body: input.body.trim(),
      path: input.path,
      stageId: input.stageId,
      createdByUserId: userId,
      userIds,
    });
    if (!message) throw new ServiceUnavailableException('Не удалось создать уведомление');
    await this.audit.log({
      userId,
      action: 'PUSH_ANNOUNCEMENT_QUEUED',
      entity: 'PushMessage',
      entityId: message.id,
      metadata: { stageId: input.stageId ?? null },
    });
    return { id: message.id, status: 'QUEUED' };
  }
  private async stageUserIds(stageId: string) {
    const users = await this.db.user.findMany({
      where: {
        isActive: true,
        participant: { registrations: { some: { stageId, ...russianRegistrationWhere(), status: 'ACTIVE' } } },
      },
      select: { id: true },
    });
    return users.map((u) => u.id);
  }
  async registrationOpened(stageId: string) {
    if (!this.transport.configured()) return;
    const stage = await this.db.stage.findFirst({
      where: {
        id: stageId,
        ...russianStageWhere(),
        isDeleted: false,
        status: 'PUBLISHED',
        registrationOpen: true,
        date: { gte: new Date() },
      },
    });
    if (!stage) return;
    const now = Date.now();
    if (
      (stage.registrationStartsAt &&
        stage.registrationStartsAt.getTime() > now) ||
      (stage.registrationEndsAt && stage.registrationEndsAt.getTime() < now)
    )
      return;
    await this.enqueueAutomatic('registrationOpen',{
      eventKey:'registration-open:'+stage.id,category:'registrationOpen',
      path:'/stages/'+encodeURIComponent(stage.id),stageId:stage.id,
    },{stageName:stage.name});
  }
  /** Reminder is opt-in through the existing 'reminders' subscription switch.
   * One notification per registration on days +1, +7 and +14, with idempotent
   * event keys. No email or public exposure of equipment details.
   */
  private async schedulePendingConfigurations(now: Date) {
    const stages = await this.db.stage.findMany({
      where: {
        ...russianStageWhere(),
        isDeleted: false,
        status: { in: ['PUBLISHED', 'COMPLETED'] },
        date: { gte: new Date(now.getTime() - 15 * 86400000), lt: now },
      },
      select: { id: true, name: true, date: true },
    });
    for (const stage of stages) {
      const days = -calendarDaysUntil(stage.date, now);
      if (![1, 7, 14].includes(days)) continue;
      const unfinished = await this.db.registration.findMany({
        where: {
          stageId: stage.id,
          ...russianRegistrationWhere(),
          status: 'ACTIVE',
          source: 'ON_SITE',
          configurationSnapshot: { path: ['configurationPending'], equals: true },
          participant: { user: { isActive: true, emailVerifiedAt: { not: null } } },
        },
        select: {
          id: true, carId: true, configurationSnapshot: true, classes:pendingEquipmentClassProjection,
          participant: { select: { user: { select: { id: true } } } },
        },
      });
      for (const registration of unfinished) {
        if (!configurationStillPending(registration.configurationSnapshot,registration.classes)) continue;
        const userId = registration.participant.user?.id;
        if (!userId) continue; // Unlinked gate profiles cannot receive push.
        await this.enqueueAutomatic('configurationPending',{
          eventKey:'configuration-pending:'+registration.id+':'+days,category:'reminders',
          path:'/participant?tab=registrations',stageId:stage.id,userIds:[userId],
        },{stageName:stage.name});
      }
    }
  }

  /** Only pending requests generate ADMIN PUSH; successful linking is email-only.
   * Old profile-linked queue entries are explicitly skipped in processQueue.
   */
  async scheduleProfileLinks(now=new Date()){
    if(!this.transport.configured())return;
    const requests=await this.db.profileLinkRequest.findMany({
      where:{status:'PENDING',createdAt:{gte:new Date(now.getTime()-86400000)}},
      select:{id:true},
    });
    for(const request of requests){
      await this.enqueueAutomatic('profileLinkRequest',{
        eventKey:'profile-link-request:'+request.id,category:'profileLinks',
        path:'/admin/profile-links',
      });
    }
  }

  /** A single durable message covers the first non-empty queue, regardless of age.
   * PostgreSQL's createdAt marks the cutover. Further submissions use the same
   * 24-hour recovery window as profile requests; changing visibility is not a resubmission.
   */
  async scheduleExternalAchievements(now = new Date()) {
    if (!this.transport.configured() || process.env.USD_VENUE_LAN_MODE === 'true') return;
    const digest = await this.db.pushMessage.findUnique({
      where: { eventKey: achievementBacklog }, select: { createdAt: true },
    });
    const category = 'externalAchievements';
    if (!digest) {
      const pending = await this.db.externalAchievement.findFirst({
        where: { status: 'PENDING' }, select: { id: true },
      });
      if (pending) await this.enqueueAutomatic('externalAchievementRequest', {
        eventKey: achievementBacklog, category, path: achievementPath,
      });
      return;
    }
    const requests = await this.db.externalAchievement.findMany({
      where: { status: 'PENDING', submittedAt: { gt: digest.createdAt, gte: new Date(+now - 86400000) } },
      select: { id: true, submittedAt: true },
    });
    if (!requests.length) return;
    const keys = requests.map(row => achievementPrefix + row.id + ':' + row.submittedAt.getTime());
    const queued = await this.db.pushMessage.findMany({
      where: { eventKey: { in: keys } }, select: { eventKey: true },
    });
    const known = new Set(queued.map(row => row.eventKey));
    const rendered = renderPushTemplate((await this.listTemplates()).templates, 'externalAchievementRequest');
    if (!rendered) return;
    for (const eventKey of keys) {
      if (!known.has(eventKey)) await this.enqueue({ eventKey, category, path: achievementPath, ...rendered });
    }
  }

  private async achievementStillPending(message: { eventKey: string; createdAt: Date; path: string }) {
    if (message.path !== achievementPath ||
        !renderPushTemplate((await this.listTemplates()).templates, 'externalAchievementRequest')) return false;
    const digest = message.eventKey === achievementBacklog;
    const match = /^external-achievement-request:([a-f0-9-]{36}):(\d{13})$/i.exec(message.eventKey);
    if (!digest && !match) return false;
    const current = await this.db.externalAchievement.findFirst({
      where: {
        status: 'PENDING',
        ...(match ? { id: match[1], submittedAt: new Date(Number(match[2])) }
          : { submittedAt: { lte: message.createdAt } }),
      },
      select: { id: true },
    });
    return Boolean(current);
  }

  /** The source rows are committed atomically by StudioApplicationsService. Scan
   * them using the existing durable, uniquely keyed push outbox. First backlog
   * notice is generic; never replay years of old decisions or pending requests. */
  async scheduleStudioApplications(now=new Date()){
    if(!this.transport.configured()||process.env.USD_VENUE_LAN_MODE==='true')return;
    const templates=(await this.listTemplates()).templates;
    const request=renderPushTemplate(templates,'studioApplicationRequest');
    if(request){
      const digest=await this.db.pushMessage.findUnique({where:{eventKey:studioBacklog},select:{createdAt:true}});
      if(!digest){
        if(await this.db.studioApplication.findFirst({where:{state:'PENDING'},select:{id:true}}))
          await this.enqueue({eventKey:studioBacklog,category:studioAdminCategory,path:studioAdminPath,...request});
      }else{
        const pending=await newStudioRequests(this.db,digest.createdAt,now);
        for(const row of pending)if(validStudioId(row.id))
          await this.enqueue({eventKey:studioRequestPrefix+row.id,category:studioAdminCategory,path:studioAdminPath,...request});
      }
    }
    const accepted=renderPushTemplate(templates,'studioApplicationAccepted'),declined=renderPushTemplate(templates,'studioApplicationDeclined');
    const decisions=await newStudioDecisions(this.db,now,!!accepted,!!declined);
    for(const row of decisions)if(validStudioId(row.id)){
      const {template,...event}=decisionEvent(row);
      const message=renderPushTemplate(templates,template);
      if(message)await this.enqueue({...event,category:studioDecisionCategory,...message});
    }
  }

  async scheduleWikiDecisions(now=new Date()){
    if(!this.transport.configured()||process.env.USD_VENUE_LAN_MODE==='true')return;
    const message=renderPushTemplate((await this.listTemplates()).templates,'wikiArticleDecision');
    if(!message)return;
    for(const row of await newWikiDecisions(this.db,now))
      await this.enqueue({eventKey:wikiDecisionEventKey(row.id,row.revision),category:wikiDecisionCategory,path:wikiDecisionPath,userIds:[row.userId],...message});
  }

  async scheduleCatalogRequests(now=new Date()) {
    if(!this.transport.configured())return;
    const since=new Date(now.getTime()-86400000);
    // Exclude queued and resolved/missing sources before LIMIT, not after it.
    // This advances a bounded batch and avoids 500 per-source lookups per tick.
    const notices=await this.db.$queryRaw<{eventKey:string;sourceId:string}[]>`
      SELECT n."eventKey",n."sourceId" FROM "AdminNotification" n
      JOIN "ComponentCatalogRequest" r ON r.id=n."sourceId" AND r.status='PENDING'
      WHERE n.kind='CATALOG_REQUEST' AND n."completedAt" IS NULL AND n."createdAt">=${since}
        AND n."eventKey"='catalog-request:'||r.id
        AND NOT EXISTS(SELECT 1 FROM "PushMessage" m WHERE m."eventKey"=n."eventKey")
      ORDER BY n."createdAt",n.id LIMIT 500`;
    for(const notice of notices){
      await this.enqueueAutomatic('catalogRequest',{
        eventKey:notice.eventKey,category:'catalogRequests',path:'/admin/inbox',
      });
    }
  }

  async schedule(now = new Date()) {
    if (!this.transport.configured()) return;
    const stages = await this.db.stage.findMany({
      where: {
        ...russianStageWhere(),
        isDeleted: false,
        status: 'PUBLISHED',
        date: { gte: new Date(now.getTime() - 86400000) },
      },
    });
    for (const stage of stages) {
      if (stage.registrationOpen) await this.registrationOpened(stage.id);
      const date = stage.date;
      const days = calendarDaysUntil(date, now);
      if (days !== 1 && days !== 3) continue;
      await this.enqueueAutomatic(days===1?'stageReminder1d':'stageReminder3d',{
        eventKey:'reminder:'+stage.id+':'+date.toISOString().slice(0,10)+':'+days,
        category:'reminders',path:'/stages/'+encodeURIComponent(stage.id),stageId:stage.id,
        userIds:await this.stageUserIds(stage.id),
      },{stageName:stage.name});
    }
    await this.schedulePendingConfigurations(now);
  }
  private async enabledSportsTemplates() {
    const {templates}=await this.listTemplates();
    return templates.filter(template=>template.enabled&&template.key.startsWith('sport'));
  }

  async scheduleSports(now=new Date()) {
    if (!this.transport.configured() || process.env.USD_VENUE_LAN_MODE==='true') return;
    const templates=await this.enabledSportsTemplates();
    const events=await sportPushEvents(this.db,now,{enabledTemplates:templates.map(template=>template.key)});
    for(const {eventKey,userId,template} of events){
      const message=renderPushTemplate(templates,template);
      if(message)await this.enqueue({eventKey,category:'announcements',path:sportAccountPath,userIds:[userId],...message});
    }
  }

  private async sportRecipients(now:Date,queuedKeys:string[]) {
    try {
      const templates=await this.enabledSportsTemplates();
      const events=await sportPushEvents(this.db,now,{queuedKeys,enabledTemplates:templates.map(template=>template.key)});
      return new Map(events.map(event=>[event.eventKey,event.userId]));
    } catch {
      this.logger.error('Sports PUSH eligibility check failed');
      return null;
    }
  }

  private async studioDecisionDeliveryAllowed(){
    // A settings read failure must not block unrelated pushes or make a private
    // notification lead to a globally paused/unknown cabinet.
    try{return await siteFeatureEnabled(this.db,'usdPro');}catch{return false;}
  }

  private async pruneHistory(now=new Date()){
    const expired={createdAt:{lt:new Date(+now-90*86400000)}};
    // Keep idempotency markers, not old receipts for these permanent keys.
    const retainKeys = [{eventKey:{startsWith:sportEventPrefix}},{eventKey:achievementBacklog},{eventKey:studioBacklog}];
    await this.db.pushDelivery.deleteMany({where:{message:{...expired,OR:retainKeys}}});
    // A studio decision queued while (or before) the global catalogue is paused
    // must not be deleted with completed history. Only outstanding deliveries
    // with an existing subscription retain the source-bound event.
    const retainedStudio={category:studioDecisionCategory,deliveries:{some:{subscriptionId:{not:null},status:{in:['PENDING','RETRY','SENDING']}}}};
    await this.db.pushMessage.deleteMany({where:{...expired,NOT:{OR:[...retainKeys,retainedStudio]}}});
  }

  async processQueue() {
    if (!this.transport.configured()) return;
    const now = new Date();
    const studioAvailable=await this.studioDecisionDeliveryAllowed();
    const selectDue=(excludeSport=false)=>this.db.pushDelivery.findMany({
      where: {
        // Paused studio decisions don't occupy the shared batch or consume an attempt.
        ...(!studioAvailable||excludeSport?{message:{
          ...(!studioAvailable?{category:{not:studioDecisionCategory}}:{}),
          ...(excludeSport?{eventKey:{not:{startsWith:sportEventPrefix}}}:{}),
        }}:{}),
        OR: [
          { status: { in: ['PENDING', 'RETRY'] }, nextAttemptAt: { lte: now } },
          { status: 'SENDING', leaseUntil: { lt: now } },
        ],
      },
      orderBy: [{ createdAt: 'asc' },{id:'asc'}],
      take: 50,
      include: { message: true },
    });
    let rows=await selectDue();
    const sportsKeys=[...new Set(rows.map(row=>row.message.eventKey).filter(key=>key.startsWith(sportEventPrefix)))];
    const sportRecipients=sportsKeys.length?await this.sportRecipients(now,sportsKeys):null;
    // A sports eligibility outage must not starve other categories behind
    // the same oldest 50 sport rows. Keep sport deliveries unclaimed and
    // process a normal-size independent batch; safety checks remain intact.
    if(sportsKeys.length&&!sportRecipients)rows=await selectDue(true);
    for (const row of rows) {
      const sport=row.message.eventKey.startsWith(sportEventPrefix);
      if(sport&&!sportRecipients)continue;
      const studioDecision=row.message.category===studioDecisionCategory;
      if(studioDecision&&!await this.studioDecisionDeliveryAllowed())continue;
      const leaseUntil=new Date(Date.now()+120000);
      const claim = await this.db.pushDelivery.updateMany({
        where: {
          id: row.id,
          status: row.status,
          attempts: row.attempts,
          ...(row.status === 'SENDING'
            ? { leaseUntil: { equals: row.leaseUntil, lt: now } }
            : { nextAttemptAt: { lte: now } }),
        },
        data: {
          status: 'SENDING',
          leaseUntil,
          attempts: { increment: 1 },
        },
      });
      if (claim.count !== 1) continue;
      // The claimed attempt and lease together fence every state transition.
      // A late worker cannot overwrite another worker's resumed delivery.
      const owned={id:row.id,status:'SENDING' as const,leaseUntil,attempts:row.attempts+1};
      if (row.attempts >= 5) {
        await this.db.pushDelivery.updateMany({
          where: owned,
          data: { status: 'FAILED', leaseUntil: null },
        });
        continue;
      }
      const subscription = row.subscriptionId
        ? await this.db.pushSubscription.findUnique({
            where: { id: row.subscriptionId },
            include: {
              user: { select: { isActive: true, emailVerifiedAt: true, role: true } },
            },
          })
        : null;
      const category = row.message.category as Category;
      // Do not send any profile-linked PUSH, including those queued by older releases.
      let skip =
        row.message.eventKey.startsWith('profile-linked:') ||
        !subscription ||
        (sport&&sportRecipients?.get(row.message.eventKey)!==subscription.userId) ||
        !subscription.user.isActive ||
        !subscription.user.emailVerifiedAt ||
        !subscription[preferenceCategory(category)] ||
        (adminCategory(category) && subscription.user.role !== 'ADMIN') ||
        // New decisions are age-bounded when enqueued, not while awaiting
        // an explicit catalogue reopening. Recheck source/state on release.
        (!studioDecision&&row.message.createdAt.getTime()<Date.now()-86400000);
      if (!skip && category === 'profileLinks' && row.message.eventKey.startsWith('profile-link-request:')) {
        const request = await this.db.profileLinkRequest.findUnique({
          where: { id: row.message.eventKey.slice('profile-link-request:'.length) },
          select: { status: true },
        });
        if (request?.status !== 'PENDING') skip = true;
      }
      if (!skip && category === 'externalAchievements') skip = !(await this.achievementStillPending(row.message));
      if(!skip&&(category===studioAdminCategory||category===studioDecisionCategory)){
        try {
          const templates=(await this.listTemplates()).templates;
          skip=!(await studioStillCurrent(this.db,row.message,subscription!.userId,key=>Boolean(renderPushTemplate(templates,key))));
        }catch{
          // A temporary source/settings read failure is not a permanent skip or permission to send.
          await this.db.pushDelivery.updateMany({where:owned,data:{status:'RETRY',leaseUntil:null,nextAttemptAt:new Date(Date.now()+60000)}});
          continue;
        }
      }
      if(!skip&&category===wikiDecisionCategory){
        try{
          const enabled=Boolean(renderPushTemplate((await this.listTemplates()).templates,'wikiArticleDecision'));
          skip=!enabled||!(await wikiDecisionStillCurrent(this.db,row.message,subscription!.userId));
        }catch{
          await this.db.pushDelivery.updateMany({where:owned,data:{status:'RETRY',leaseUntil:null,nextAttemptAt:new Date(Date.now()+60000)}});
          continue;
        }
      }
      if(!skip&&category==='catalogRequests'){
        const requestId=row.message.eventKey.startsWith('catalog-request:')?row.message.eventKey.slice('catalog-request:'.length):'';
        const [request,notice]=await Promise.all([
          this.db.componentCatalogRequest.findUnique({where:{id:requestId},select:{status:true}}),
          this.db.adminNotification.findUnique({where:{eventKey:row.message.eventKey},select:{completedAt:true}}),
        ]);
        if(request?.status!=='PENDING'||!notice||notice.completedAt)skip=true;
      }
      if (!skip && row.message.stageId) {
        const stage = await this.db.stage.findFirst({
          where: {
            id: row.message.stageId,
            ...russianStageWhere(),
            isDeleted: false,
            status: { in: ['PUBLISHED', 'COMPLETED'] },
          },
        });
        const reminderDays = stage ? calendarDaysUntil(stage.date, now) : null;
        const currentReminder =
          stage?.status === 'PUBLISHED' &&
          (reminderDays === 1 || reminderDays === 3) &&
          row.message.eventKey ===
            `reminder:${stage.id}:${stage.date.toISOString().slice(0, 10)}:${reminderDays}`;
        const pendingKey = /^configuration-pending:([0-9a-f-]{36}):(1|7|14)$/.exec(row.message.eventKey);
        // Re-check at send time: a participant may have completed equipment
        // after enqueue but before the worker could reach the browser.
        let currentPendingReminder = false;
        if (pendingKey && stage && subscription) {
          const registration = await this.db.registration.findFirst({
            where: {
              id: pendingKey[1], stageId: stage.id, ...russianRegistrationWhere(), status: 'ACTIVE',
              participant: { user: { id: subscription.userId } },
            },
            select: { configurationSnapshot: true, classes:pendingEquipmentClassProjection },
          });
          currentPendingReminder = reminderDays !== null && Number(pendingKey[2]) === -reminderDays &&
            configurationStillPending(registration?.configurationSnapshot,registration?.classes);
        }
        if (
          !stage ||
          (category === 'reminders' && !(pendingKey ? currentPendingReminder : currentReminder)) ||
          (category === 'registrationOpen' &&
            (stage.status !== 'PUBLISHED' ||
              !stage.registrationOpen ||
              stage.date < now ||
              Boolean(
                stage.registrationStartsAt && stage.registrationStartsAt > now,
              ) ||
              Boolean(
                stage.registrationEndsAt && stage.registrationEndsAt < now,
              ))) ||
          (category !== 'registrationOpen' &&
            !(await this.db.registration.findFirst({
              where: {
                stageId: stage.id,
                ...russianRegistrationWhere(),
                status: 'ACTIVE',
                participant: { user: { id: subscription!.userId } },
              },
            })))
        )
          skip = true;
      }
      if (skip || !subscription) {
        await this.db.pushDelivery.updateMany({
          where: owned,
          data: { status: 'SKIPPED', leaseUntil: null },
        });
        continue;
      }
      if(studioDecision&&!await this.studioDecisionDeliveryAllowed()){
        // OFF may race with the first read/claim. Nothing was sent: keep the
        // durable event, give the attempt back, and don't overwrite a newer lease.
        await this.db.pushDelivery.updateMany({where:owned,
          data:{status:'RETRY',leaseUntil:null,nextAttemptAt:new Date(),attempts:{decrement:1}}});
        continue;
      }
      // Eligibility checks can be slow. Refresh our fenced lease immediately
      // before contacting the provider, and don't send if another replica
      // took ownership during those checks.
      const renewedLease=new Date(Date.now()+120000);
      const renewed=await this.db.pushDelivery.updateMany({where:owned,data:{leaseUntil:renewedLease}});
      if(renewed.count!==1)continue;
      owned.leaseUntil=renewedLease;
      let providerStatus:number;
      try {
        providerStatus = await this.transport.send(
          {
            endpoint: subscription.endpoint,
            keys: { p256dh: subscription.p256dh, auth: subscription.auth },
          },
          {
            title: row.message.title,
            body: row.message.body,
            path: row.message.path,
            tag: row.message.id,
          },
        );
      } catch (error) {
        const raw = (error as { statusCode?: number }).statusCode;
        const code = Number.isInteger(raw) ? raw! : null;
        const expired = code === 404 || code === 410;
        const retry = !code || code === 429 || code >= 500;
        const attempts = owned.attempts;
        const failedData={
          status: expired
            ? 'EXPIRED' as const
            : retry && attempts < 5
              ? 'RETRY' as const
              : 'FAILED' as const,
          lastStatusCode: code,
          leaseUntil: null,
          nextAttemptAt: new Date(
            Date.now() + Math.min(60, 2 ** (attempts - 1)) * 60000,
          ),
        };
        if(expired){
          // Revoke only the subscription version that actually failed and
          // only if our delivery outcome was accepted. A refreshed endpoint
          // or another replica's completed delivery must remain intact.
          await this.db.$transaction(async tx=>{
            // Lock the subscription BEFORE any delivery row. Its FK
            // ON DELETE SET NULL can touch every delivery for this device;
            // two simultaneous expirations must take these locks in order.
            const locked=await tx.$queryRaw<{id:string}[]>`
              SELECT id FROM "PushSubscription" WHERE id=${subscription.id} FOR UPDATE`;
            const completed=await tx.pushDelivery.updateMany({where:owned,data:failedData});
            if(completed.count===1&&locked.length===1)await tx.pushSubscription.deleteMany({
              where:{id:subscription.id,userId:subscription.userId,endpoint:subscription.endpoint,
                p256dh:subscription.p256dh,auth:subscription.auth,updatedAt:subscription.updatedAt},
            });
          });
        }else await this.db.pushDelivery.updateMany({where:owned,data:failedData});
        continue;
      }
      // A DB write error after provider acceptance is not a provider error;
      // don't turn an ambiguous successful send into an immediate retry.
      await this.db.pushDelivery.updateMany({
        where:owned,
        data:{
          status:'PROVIDER_ACCEPTED',
          acceptedAt:new Date(),
          leaseUntil:null,
          lastStatusCode:providerStatus,
        },
      });
    }
  }
  async summary() {
    const messages = await this.db.pushMessage.findMany({
      orderBy: { createdAt: 'desc' },
      take: 30,
      select: {
        id: true,
        title: true,
        body: true,
        path: true,
        category: true,
        createdAt: true,
        _count: { select: { deliveries: true } },
      },
    });
    const stats = await this.db.pushDelivery.groupBy({
      by: ['messageId', 'status'],
      where: { messageId: { in: messages.map((m) => m.id) } },
      _count: true,
    });
    return {
      enabled: this.transport.configured(),
      subscribers: await this.db.pushSubscription.count({
        where: { user: { isActive: true } },
      }),
      messages: messages.map((m) => ({
        ...m,
        statuses: stats
          .filter((s) => s.messageId === m.id)
          .map((s) => ({ status: s.status, count: s._count })),
      })),
    };
  }
}
