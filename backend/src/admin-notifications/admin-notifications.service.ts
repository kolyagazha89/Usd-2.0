import {BadRequestException,ForbiddenException,Injectable,Logger,NotFoundException,OnModuleDestroy,OnModuleInit} from '@nestjs/common';
import {PrismaService} from '../prisma/prisma.service';
import {Prisma} from '../generated/prisma/client';
import {adminNotificationDestination,catalogRequestNotification} from './admin-notification-event';

type InboxStatus='all'|'unread'|'read'|'done';
@Injectable()
export class AdminNotificationsService implements OnModuleInit,OnModuleDestroy {
 private readonly logger=new Logger(AdminNotificationsService.name);
 private timer?:ReturnType<typeof setInterval>;
 private syncing?:Promise<void>;
 private lastSyncedAt=0;
 constructor(private readonly db:PrismaService){}
 onModuleInit(){
  const sync=()=>void this.syncSources().catch(()=>this.logger.warn('Administrative inbox sync unavailable; no source details logged'));
  this.timer=setInterval(sync,60000);this.timer.unref();sync();
 }
 onModuleDestroy(){if(this.timer)clearInterval(this.timer)}
 private async requireAdmin(userId:string){
  const actor=await this.db.user.findUnique({where:{id:userId},select:{role:true,isActive:true,emailVerifiedAt:true}});
  if(actor?.role!=='ADMIN'||!actor.isActive||!actor.emailVerifiedAt)throw new ForbiddenException('Уведомления доступны только активному ADMIN');
 }
 /** Recover committed events after restart without email, PII or duplicate tasks.
  * Existing source rows remain the source of truth; no changes to identities.
  */
 async syncSources():Promise<void>{
  if(this.syncing)return this.syncing;
  this.syncing=this.recoverSources().then(()=>{this.lastSyncedAt=Date.now()}).finally(()=>{this.syncing=undefined});
  return this.syncing;
 }
 private async syncRecentSources(){
  if(this.syncing)return this.syncing;
  if(Date.now()-this.lastSyncedAt>=2000)return this.syncSources();
 }
 private async recoverSources(){
  const since=new Date(Date.now()-86400000);
  const [catalog,claims,links,studios,reports]=await Promise.all([
   // Limit *missing* recovery records rather than repeatedly selecting the
   // same materialized page. Oldest first advances every batch within the
   // existing 24-hour recovery window, even while new sources arrive.
   this.db.$queryRaw<{id:string;createdAt:Date}[]>`
    SELECT s.id,s."createdAt" FROM "ComponentCatalogRequest" s
    WHERE s.status='PENDING' AND s."createdAt">=${since}
      AND NOT EXISTS(SELECT 1 FROM "AdminNotification" n WHERE n."eventKey"='catalog-request:'||s.id)
    ORDER BY s."createdAt",s.id LIMIT 500`,
   this.db.$queryRaw<{id:string;createdAt:Date}[]>`
    SELECT s.id,s."createdAt" FROM "ProfileLinkRequest" s
    WHERE s.status='PENDING' AND s."createdAt">=${since}
      AND NOT EXISTS(SELECT 1 FROM "AdminNotification" n WHERE n."eventKey"='profile-link-request:'||s.id)
    ORDER BY s."createdAt",s.id LIMIT 500`,
   this.db.$queryRaw<{id:string;createdAt:Date}[]>`
    SELECT s.id,s."createdAt" FROM "AuditLog" s
    WHERE s.action IN ('PARTICIPANT_PROFILE_LINKED','PROFILE_LINK_APPROVED') AND s."createdAt">=${since}
      AND NOT EXISTS(SELECT 1 FROM "AdminNotification" n WHERE n."eventKey"='profile-linked:'||s.id)
    ORDER BY s."createdAt",s.id LIMIT 500`,
   this.db.$queryRaw<{id:string;createdAt:Date}[]>`
    SELECT s.id,s."createdAt" FROM "StudioApplication" s
    WHERE s.state='PENDING'
      AND NOT EXISTS(SELECT 1 FROM "AdminNotification" n WHERE n."eventKey"='studio-application:'||s.id)
    ORDER BY s."createdAt",s.id LIMIT 500`,
   this.db.$queryRaw<{id:string;createdAt:Date}[]>`
    SELECT s.id,s."createdAt" FROM "WikiForumReport" s
    WHERE s.status='OPEN'
      AND NOT EXISTS(SELECT 1 FROM "AdminNotification" n WHERE n."eventKey"='wiki-forum-report:'||s.id)
    ORDER BY s."createdAt",s.id LIMIT 500`,
  ]);
  const data=[...catalog.map(catalogRequestNotification),
   ...claims.map(row=>({eventKey:'profile-link-request:'+row.id,kind:'PROFILE_LINK_REQUEST',sourceId:row.id,createdAt:row.createdAt,
    title:'Заявка на привязку профиля',body:'Проверьте принадлежность исторического профиля участнику.',path:'/admin/profile-links'})),
   ...links.map(row=>({eventKey:'profile-linked:'+row.id,kind:'PROFILE_LINKED',sourceId:row.id,createdAt:row.createdAt,
    title:'Профиль присоединён',body:'Существующий профиль участника успешно привязан к аккаунту USD.',path:'/admin/participants'})),
   ...studios.map(row=>({eventKey:'studio-application:'+row.id,kind:'STUDIO_APPLICATION',sourceId:row.id,createdAt:row.createdAt,
    title:'Новая заявка студии автозвука',body:'Проверьте заявку студии и её профиль.',path:'/admin/partners?section=usd-pro'})),
   ...reports.map(row=>({eventKey:'wiki-forum-report:'+row.id,kind:'WIKI_FORUM_REPORT',sourceId:row.id,createdAt:row.createdAt,
    title:'Жалоба на форуме',body:'Проверьте поступившую жалобу в разделе модерации форума.',path:adminNotificationDestination('WIKI_FORUM_REPORT')!.path})),
  ];
  if(data.length)await this.db.adminNotification.createMany({data,skipDuplicates:true});
  // Completion reflects a real review decision, never the open of an inbox.
  // Legacy completed notifications remain untouched. Only exact event keys
  // with an authoritative resolution date participate; informational profile
  // links and independent wiki/car workflow events are not reclassified.
  await this.db.$executeRaw`
   UPDATE "AdminNotification" n
   SET "completedAt"=resolved.at,"completedByUserId"=resolved.actor
   FROM (
    SELECT n0.id,s."resolvedAt" AS at,s."resolvedByUserId" AS actor
    FROM "AdminNotification" n0 JOIN "ComponentCatalogRequest" s ON n0."sourceId"=s.id
    WHERE n0.kind='CATALOG_REQUEST' AND n0."eventKey"='catalog-request:'||s.id AND n0."completedAt" IS NULL AND s.status<>'PENDING' AND s."resolvedAt" IS NOT NULL
    UNION ALL SELECT n0.id,s."reviewedAt",s."reviewedByUserId"
    FROM "AdminNotification" n0 JOIN "ProfileLinkRequest" s ON n0."sourceId"=s.id
    WHERE n0.kind='PROFILE_LINK_REQUEST' AND n0."eventKey"='profile-link-request:'||s.id AND n0."completedAt" IS NULL AND s.status<>'PENDING' AND s."reviewedAt" IS NOT NULL
    UNION ALL SELECT n0.id,s."resolvedAt",NULL
    FROM "AdminNotification" n0 JOIN "StudioApplication" s ON n0."sourceId"=s.id
    WHERE n0.kind='STUDIO_APPLICATION' AND n0."eventKey"='studio-application:'||s.id AND n0."completedAt" IS NULL AND s.state<>'PENDING' AND s."resolvedAt" IS NOT NULL
    UNION ALL SELECT n0.id,s."resolvedAt",s."resolverUserId"
    FROM "AdminNotification" n0 JOIN "WikiForumReport" s ON n0."sourceId"=s.id
    WHERE n0.kind='WIKI_FORUM_REPORT' AND n0."eventKey"='wiki-forum-report:'||s.id AND n0."completedAt" IS NULL AND s.status<>'OPEN' AND s."resolvedAt" IS NOT NULL
   ) resolved WHERE n.id=resolved.id AND n."completedAt" IS NULL
  `;
 }
 private filter(userId:string,status:InboxStatus):Prisma.AdminNotificationWhereInput{
  if(status==='done')return {completedAt:{not:null}};
  if(status==='read')return {completedAt:null,reads:{some:{userId}}};
  if(status==='unread')return {completedAt:null,reads:{none:{userId}}};
  return {};
 }
 async list(userId:string,status:InboxStatus='all',cursor?:string){
  await this.requireAdmin(userId);
  if(!['all','unread','read','done'].includes(status))throw new BadRequestException('Неизвестный статус');
  await this.syncRecentSources();
  return this.db.$transaction(async tx=>{
   const [rows,unread,read,done]=await Promise.all([
    tx.adminNotification.findMany({where:this.filter(userId,status),orderBy:[{createdAt:'desc'},{id:'desc'}],take:31,
     ...(cursor?{cursor:{id:cursor},skip:1}:{}),include:{reads:{where:{userId},select:{readAt:true}}}}),
    tx.adminNotification.count({where:this.filter(userId,'unread')}),
    tx.adminNotification.count({where:this.filter(userId,'read')}),
    tx.adminNotification.count({where:this.filter(userId,'done')}),
   ]);
   const items=rows.slice(0,30).map(({reads,completedByUserId:_completedBy,...row})=>({...row,
    // Existing pre-workspace clients only admit the historical Wiki review
    // link. Keep this one wire alias; current clients map by exact kind to
    // the canonical moderation tab. All grouping keys and new events stay canonical.
    path:row.kind==='WIKI_REVIEW'?'/admin/news?section=wiki':adminNotificationDestination(row.kind)?.path??null,section:adminNotificationDestination(row.kind)?.section??null,
    status:row.completedAt?'DONE':reads.length?'READ':'UNREAD',readAt:reads[0]?.readAt??null}));
   return {items,counts:{unread,read,done,total:unread+read+done},nextCursor:rows.length>30?items.at(-1)?.id??null:null};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
 async summary(userId:string){
  await this.requireAdmin(userId);await this.syncRecentSources();
  const groups=await this.db.adminNotification.groupBy({by:['kind'],where:this.filter(userId,'unread'),_count:{_all:true}});
  const bySection:Record<string,number>={};let unread=0;
  for(const group of groups){
   const count=group._count._all;unread+=count;
   const section=adminNotificationDestination(group.kind)?.section;
   if(section)bySection[section]=(bySection[section]??0)+count;
  }
  return {unread,bySection};
 }
 /** Only these explicitly loaded ids are read, never the full inbox. A
  * duplicate or concurrently completed notification does not reopen it. */
 async readMany(userId:string,ids:string[]){
  await this.requireAdmin(userId);
  if(!Array.isArray(ids)||ids.length===0||ids.length>30||ids.some(id=>typeof id!=='string'||!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id))||new Set(ids).size!==ids.length)throw new BadRequestException('Недопустимый список уведомлений');
  return this.db.$transaction(async tx=>{
   const rows=await tx.adminNotification.findMany({where:{id:{in:ids}},select:{id:true}});
   const readIds=rows.map(row=>row.id);
   if(readIds.length)await tx.adminNotificationRead.createMany({data:readIds.map(notificationId=>({notificationId,userId})),skipDuplicates:true});
   // A single statement reads one MVCC snapshot after these inserts;
   // three Read Committed counts could straddle another admin's decision.
   const [counts]=await tx.$queryRaw<{unread:bigint;read:bigint;done:bigint;total:bigint}[]>`
    SELECT
     COUNT(*) FILTER(WHERE n."completedAt" IS NULL AND r.id IS NULL) AS unread,
     COUNT(*) FILTER(WHERE n."completedAt" IS NULL AND r.id IS NOT NULL) AS read,
     COUNT(*) FILTER(WHERE n."completedAt" IS NOT NULL) AS done,
     COUNT(*) AS total
    FROM "AdminNotification" n
    LEFT JOIN "AdminNotificationRead" r ON r."notificationId"=n.id AND r."userId"=${userId}
   `;
   return {readIds,counts:{unread:Number(counts.unread),read:Number(counts.read),done:Number(counts.done),total:Number(counts.total)}};
  });
 }
 async update(userId:string,id:string,status:'READ'|'DONE'){
  await this.requireAdmin(userId);
  if(!['READ','DONE'].includes(status))throw new BadRequestException('Неизвестный статус');
  return this.db.$transaction(async tx=>{
   const notice=await tx.adminNotification.findUnique({where:{id},select:{id:true,completedAt:true}});
   if(!notice)throw new NotFoundException('Уведомление не найдено');
   await tx.adminNotificationRead.upsert({where:{notificationId_userId:{notificationId:id,userId}},create:{notificationId:id,userId},update:{}});
   if(status==='DONE'){
    const changed=await tx.adminNotification.updateMany({where:{id,completedAt:null},data:{completedAt:new Date(),completedByUserId:userId}});
    if(changed.count)await tx.auditLog.create({data:{userId,action:'ADMIN_NOTIFICATION_COMPLETED',entity:'AdminNotification',entityId:id}});
   }
   return {success:true};
  });
 }
}
