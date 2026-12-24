import {randomUUID} from 'node:crypto';
import {fromStudioApplication,studioOwnerVisibilityVersion} from './studio-placement';
import {reorderStudioWorks} from './studio-work-order';
import {archivedStudioWorkId,writeStudioDocument,moveStudioDocument} from './studio-work-document';
import {asStudioObject,readStudioLogoUploads,readStudioWorkUploads} from './studio-photo-registry';
import {BadRequestException,ConflictException,ForbiddenException,Injectable,NotFoundException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Prisma} from '../generated/prisma/client';
import {PrismaService} from '../prisma/prisma.service';
import {lockSiteSettings,catalogRevision} from './catalog-concurrency';
import {normalizeStudioApplication,studioApplicationIdentity} from './studio-applications-policy';
import type {StudioApplyDto,StudioCabinetDto,StudioDecisionDto,StudioOwnerVisibilityDto,StudioLogoDto,StudioWorkDocumentDto,StudioWorkOrderDto,StudioWorkVisibilityDto} from './studio-applications.dto';
import {readStudioProfile,readStudioWorks} from './studio-profile';
import {cabinetWorkId,retainStoredStudioWorks} from './studio-owner-reader-floor';
import {featureEnabled,featureControlsFromNavigation,siteFeatureEnabled} from './feature-controls';

type Actor=AuthenticatedRequest['user'];
const select={id:true,name:true,profile:true,description:true,state:true,partnerId:true,decisionReason:true,createdAt:true,resolvedAt:true} as const;
function stripPrivateUploads<T extends {profile:unknown}>(app:T){
 const {studioWorkUploads:_,studioLogoUploads:_logos,studioWorkArchive:_archive,...profile}=asStudioObject(app.profile);
 return {...app,profile};
}
const limit=12;
// Reader protection stays on during writer rollout, freeze and rollback.
const canManageStudioVisibility=()=>process.env.USD_STUDIO_OWNER_VISIBILITY_ENABLED==='true';
function requireAvailable(){if(process.env.USD_VENUE_LAN_MODE==='true')throw new NotFoundException('Каталог студий недоступен в офлайн-режиме этапа');}
function admin(actor:Actor){requireAvailable();if(actor.role!=='ADMIN')throw new ForbiddenException();}
function at(value?:string){
 if(value!==undefined&&!/^(0|[1-9]\d?)$/.test(value))throw new BadRequestException('Некорректная страница заявок.');
 return Number(value??0);
}

function rowsOf(value:unknown){
 return Array.isArray(value)?value:[];
}
function cabinetRow(value:unknown){
 if(!value||typeof value!=='object'||Array.isArray(value))return null;
 const row=value as Record<string,unknown>;
 if(row.tier!=='STUDIO'||typeof row.id!=='string'||typeof row.name!=='string')return null;
 const profile=readStudioProfile(row.studioProfile,Date.now(),{includeEmptyWorks:true});
 if(!profile)return null;
 // A legacy cabinet can echo a stable UUID even before the first edit.
 profile.works?.forEach((work,index)=>{work.id??=cabinetWorkId(work,index);});
 return {id:row.id,name:row.name,description:typeof row.description==='string'?row.description:'',profile,
  canComposeStudioWork:true,canOrderStudioWorks:true,canManageStudioLogo:true,
  ...(typeof row.photoUrl==='string'&&row.photoUrl?{photoUrl:row.photoUrl}:{}),ownerHidden:row.hiddenByOwner===true,canManageStudioVisibility:canManageStudioVisibility(),
  ownerVisibilityVersion:studioOwnerVisibilityVersion(row),
  revision:catalogRevision(value),isPublished:row.isPublished===true,isActive:row.isActive!==false};
}

@Injectable()
export class StudioApplicationsService{
 constructor(private readonly db:PrismaService){}
 async mine(actor:Actor){
  requireAvailable();
  return {items:(await this.db.studioApplication.findMany({where:{userId:actor.sub},select,orderBy:{createdAt:'desc'},take:25})).map(stripPrivateUploads)};
 }
 async cabinet(actor:Actor){
  requireAvailable();
  // Archive state and published works live in two rows. A withdraw/restore
  // commits them together: return one MVCC snapshot, not two points in time.
  return this.db.$transaction(async tx=>{
   const apps=await tx.studioApplication.findMany({where:{userId:actor.sub,state:'ACCEPTED',partnerId:{not:null}},select:{id:true,partnerId:true,profile:true},take:200});
   const owned=new Map(apps.filter(app=>app.partnerId==='studio-'+app.id).map(app=>[app.partnerId,asStudioObject(app.profile).studioWorkArchive]));
   if(!owned.size)return {items:[]};
   const settings=await tx.siteSettings.findUnique({where:{id:'default'},select:{partners:true}});
   const items=rowsOf(settings?.partners).flatMap(value=>{
    const id=asStudioObject(value).id;
    if(typeof id!=='string'||!owned.has(id))return [];
    const row=cabinetRow(value);
    if(!row)return [];
    const archive=owned.get(id);
    return [{...row,archivedWorks:Array.isArray(archive)?archive.map(asStudioObject).map(w=>({id:archivedStudioWorkId(w)??w.id,title:w.title})):[]}];
   });
   return {items};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
 async saveCabinet(actor:Actor,id:string,input:StudioCabinetDto){
  requireAvailable();
  if(!/^studio-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id))throw new NotFoundException('Студия не найдена.');
  const profileOnly=input.scope==='profile';
  const submitted=input.works??[];
  const incoming=profileOnly?[]:readStudioWorks(input.works);
  const description=typeof input.description==='string'?input.description.trim():null;
  if(!incoming||profileOnly&&submitted.length>0||description===null||description.length>1000||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(description))
   throw new BadRequestException('Проверьте описание и примеры работ. Для каждой работы нужна отдельная HTTPS-ссылка.');
  return this.db.$transaction(async tx=>{
   await lockSiteSettings(tx);
   const app=await tx.studioApplication.findFirst({where:{id:id.slice(7),userId:actor.sub,state:'ACCEPTED',partnerId:id},select:{id:true,profile:true}});
   if(!app)throw new NotFoundException('Студия не найдена.');
   const settings=await tx.siteSettings.findUnique({where:{id:'default'},select:{partners:true}});
   const rows=rowsOf(settings?.partners);
   const index=rows.findIndex(row=>row&&typeof row==='object'&&!Array.isArray(row)&&row.id===id);
   const current=cabinetRow(rows[index]);
   if(!current)throw new NotFoundException('Студия не найдена.');
   if((input.scope!==undefined||input.revision!==undefined)&&input.revision!==current.revision)
    throw new ConflictException('Страница изменилась в другой вкладке. Скопируйте правки и обновите страницу.');
   const original=rows[index] as Record<string,unknown>;
   const stored=asStudioObject(original.studioProfile);
   const retained=profileOnly?{works:stored.works,forValidation:[]}:
    retainStoredStudioWorks(stored.works,incoming,submitted);
   if(!profileOnly){
    // Pre-article clients can still submit a portfolio. A withdrawn work's
    // stable identity and discussion stay reserved until explicitly restored.
    const archive=asStudioObject(app.profile).studioWorkArchive??[];
    if(!Array.isArray(archive))throw new ConflictException('Не удалось проверить архив. Портфолио не изменено.');
    const reserved=new Set(archive.map(archivedStudioWorkId));
    if(Array.isArray(retained.works)&&retained.works.some(row=>{const id=archivedStudioWorkId(row);return id!==undefined&&reserved.has(id);}))throw new ConflictException('Эта работа уже есть в архиве. Восстановите её из кабинета.');
   }
   const photos=retained.forValidation.flatMap(work=>work.photos??[]).map(photo=>photo.id);
   const uploaded=new Set(readStudioWorkUploads(app.profile).map(photo=>photo.id));
   if(photos.some(photo=>!uploaded.has(photo)))
    throw new BadRequestException('Используйте только загруженные фотографии этой студии.');

   const services=input.scope==='portfolio'?current.profile.services:input.services;
   const studioProfile=readStudioProfile({...current.profile,services,works:retained.works});
   if(!studioProfile)throw new BadRequestException('Укажите от одной до восьми разных услуг.');
   const next={...original,description:input.scope==='portfolio'?current.description:description,
    studioProfile:profileOnly?{...stored,services:studioProfile.services}:
     {...stored,...studioProfile,works:retained.works}};
   // The client must receive the revision of the actual JSONB snapshot, not JS insertion order.
   const saved=await tx.siteSettings.update({where:{id:'default'},select:{partners:true},
    data:{partners:rows.map((row,pos)=>pos===index?next:row) as Prisma.InputJsonArray}});
   return cabinetRow(rowsOf(saved.partners)[index]);
  });
 }
 async setLogo(actor:Actor,id:string,input:StudioLogoDto){
  requireAvailable();
  if(!fromStudioApplication(id))throw new NotFoundException('Студия не найдена.');
  if(input.logoPhotoId!==null&&(typeof input.logoPhotoId!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(input.logoPhotoId)))
   throw new BadRequestException('Выберите логотип студии.');
  return this.db.$transaction(async tx=>{
   await lockSiteSettings(tx);
   // The dedicated logo registry and work archive share the application JSON.
   await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'usd-studio-gallery:'+id}))`;
   const app=await tx.studioApplication.findFirst({where:{id:id.slice(7),userId:actor.sub,state:'ACCEPTED',partnerId:id},select:{id:true,profile:true}});
   if(!app)throw new NotFoundException('Студия не найдена.');
   const settings=await tx.siteSettings.findUnique({where:{id:'default'},select:{partners:true}});
   const rows=rowsOf(settings?.partners),index=rows.findIndex(entry=>asStudioObject(entry).id===id);
   const row=asStudioObject(rows[index]),current=cabinetRow(row);
   if(!current)throw new NotFoundException('Студия не найдена.');
   if(input.revision!==current.revision)throw new ConflictException('Кабинет изменился. Обновите страницу и повторите действие.');
   if(input.logoPhotoId!==null&&!readStudioLogoUploads(app.profile).some(logo=>logo.id===input.logoPhotoId))
    throw new BadRequestException('Используйте загруженный логотип этой студии.');
   const {logoPhotoId:previous,...stored}=asStudioObject(row.studioProfile);
   if(input.logoPhotoId===previous||input.logoPhotoId===null&&previous===undefined)return current;
   const updated={...row,logoRevision:randomUUID(),studioProfile:{...stored,...(input.logoPhotoId!==null?{logoPhotoId:input.logoPhotoId}:{})}};
   const saved=await tx.siteSettings.update({where:{id:'default'},select:{partners:true},
    data:{partners:rows.map((entry,i)=>i===index?updated:entry) as Prisma.InputJsonArray}});
   await tx.auditLog.create({data:{userId:actor.sub,action:'STUDIO_LOGO_CHANGED',entity:'StudioApplication',entityId:app.id,metadata:{hasLogo:input.logoPhotoId!==null}}});
   return cabinetRow(rowsOf(saved.partners)[index]);
  });
 }
 async setOwnerVisibility(actor:Actor,id:string,input:StudioOwnerVisibilityDto){
  requireAvailable();
  if(!canManageStudioVisibility()||!fromStudioApplication(id))throw new NotFoundException('Управление видимостью студии недоступно.');
  if(typeof input.hidden!=='boolean')throw new BadRequestException('Укажите новую видимость студии.');
  return this.db.$transaction(async tx=>{
   // Same barrier as the generic CMS writer, authoring, moderation and decisions.
   // Pausing while the entire directory is disabled is a valid owner preference.
   await lockSiteSettings(tx);
   const app=await tx.studioApplication.findFirst({where:{id:id.slice(7),userId:actor.sub,state:'ACCEPTED',partnerId:id},select:{id:true}});
   if(!app)throw new NotFoundException('Студия не найдена.');
   const settings=await tx.siteSettings.findUnique({where:{id:'default'},select:{partners:true}});
   const rows=rowsOf(settings?.partners),index=rows.findIndex(entry=>asStudioObject(entry).id===id);
   const row=asStudioObject(rows[index]),current=cabinetRow(row);
   if(!current)throw new NotFoundException('Студия не найдена.');
   if(input.revision!==current.revision)throw new ConflictException('Кабинет изменился. Обновите страницу и повторите действие.');
   if(input.hidden===current.ownerHidden)return current;
   // Do not touch the publication/activation flags, content, URLs or private app JSON.
   // Rotating the change ID prevents a stale tab matching after pause then unpause.
   const {hiddenByOwner:_,...original}=row;
   if(current.ownerVisibilityVersion===Number.MAX_SAFE_INTEGER)throw new ConflictException('Не удалось изменить видимость.');
   const update={...original,ownerVisibilityRevision:randomUUID(),ownerVisibilityVersion:current.ownerVisibilityVersion+1,...(input.hidden?{hiddenByOwner:true}:{})};
   const saved=await tx.siteSettings.update({where:{id:'default'},data:{
    partners:rows.map((entry,i)=>i===index?update:entry) as Prisma.InputJsonArray,
   },select:{partners:true}});
   await tx.auditLog.create({data:{userId:actor.sub,action:'STUDIO_OWNER_VISIBILITY_CHANGED',entity:'StudioApplication',entityId:app.id,
    metadata:{hidden:input.hidden}}});
   return cabinetRow(rowsOf(saved.partners)[index]);
  });
 }
 async saveDocument(actor:Actor,id:string,workId:string,input:StudioWorkDocumentDto|StudioWorkVisibilityDto){
  requireAvailable();
  if(!/^studio-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id))throw new NotFoundException('Студия не найдена.');
  workId=workId.toLowerCase();
  return this.db.$transaction(async tx=>{
   await lockSiteSettings(tx);
   // The private archive shares the application JSON with the photo registry.
   // Always acquire the same gallery lock before reading or writing that JSON.
   await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'usd-studio-gallery:'+id}))`;
   const app=await tx.studioApplication.findFirst({where:{id:id.slice(7),userId:actor.sub,state:'ACCEPTED',partnerId:id},select:{profile:true}});
   if(!app)throw new NotFoundException('Студия не найдена.');
   const settings=await tx.siteSettings.findUnique({where:{id:'default'},select:{partners:true,navigation:true}});
   if(!featureEnabled('usdPro',featureControlsFromNavigation(settings?.navigation)))throw new NotFoundException('Редактор работ студии сейчас недоступен.');
   const rows=rowsOf(settings?.partners);
   const index=rows.findIndex(row=>asStudioObject(row).id===id);
   const row=asStudioObject(rows[index]),current=cabinetRow(row);
   if(!current)throw new NotFoundException('Студия не найдена.');
   if(input.revision!==current.revision)throw new ConflictException('Кабинет изменился. Черновик сохранён на устройстве; откройте свежую версию.');
   const profile=asStudioObject(row.studioProfile);
   const privateProfile=asStudioObject(app.profile),archived=privateProfile.studioWorkArchive??[];
   if(!Array.isArray(archived))throw new ConflictException('Не удалось прочитать архив студии.');
   const moved='action' in input?moveStudioDocument(profile.works,archived,workId,input.action):null;
   if(!moved&&'mode' in input&&input.mode==='create'&&archived.some(item=>archivedStudioWorkId(item)===workId))throw new ConflictException('Работа уже есть в архиве.');
   if(!moved&&archived.length+(Array.isArray(profile.works)?profile.works.length:0)>=40&&'mode' in input&&input.mode==='create')throw new BadRequestException('Достигнут предел портфолио и архива.');
   const works=moved?moved.works:writeStudioDocument(profile.works,workId,input as StudioWorkDocumentDto,new Set(readStudioWorkUploads(app.profile).map(photo=>photo.id)));
   if(moved)await tx.studioApplication.update({where:{id:id.slice(7)},data:{profile:{...privateProfile,studioWorkArchive:moved.archive} as Prisma.InputJsonObject}});
   const updated=rows.map((entry,i)=>i===index?{...row,studioProfile:{...profile,works}}:entry);
   const saved=await tx.siteSettings.update({where:{id:'default'},data:{partners:updated as Prisma.InputJsonArray},select:{partners:true}});
   return cabinetRow(rowsOf(saved.partners)[index]);
  });
 }
 async orderWorks(actor:Actor,id:string,input:StudioWorkOrderDto){
  requireAvailable();
  if(!/^studio-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id))throw new NotFoundException('Студия не найдена.');
  return this.db.$transaction(async tx=>{
   // Serializes with document saves, publication/archiving and admin settings edits.
   // No application JSON is read or written, so no separate gallery lock is needed.
   await lockSiteSettings(tx);
   const app=await tx.studioApplication.findFirst({where:{id:id.slice(7),userId:actor.sub,state:'ACCEPTED',partnerId:id},select:{id:true}});
   if(!app)throw new NotFoundException('Студия не найдена.');
   const settings=await tx.siteSettings.findUnique({where:{id:'default'},select:{partners:true,navigation:true}});
   if(!featureEnabled('usdPro',featureControlsFromNavigation(settings?.navigation)))throw new NotFoundException('Редактор работ студии сейчас недоступен.');
   const rows=rowsOf(settings?.partners),index=rows.findIndex(entry=>asStudioObject(entry).id===id);
   const row=asStudioObject(rows[index]),current=cabinetRow(row);
   if(!current)throw new NotFoundException('Студия не найдена.');
   if(input.revision!==current.revision)throw new ConflictException('Кабинет изменился. Откройте свежий список работ и повторите перестановку.');
   const profile=asStudioObject(row.studioProfile),works=reorderStudioWorks(profile.works,input.workIds);
   if(!works)return current;
   const partners=rows.map((entry,i)=>i===index?{...row,studioProfile:{...profile,works}}:entry);
   const saved=await tx.siteSettings.update({where:{id:'default'},data:{partners:partners as Prisma.InputJsonArray},select:{partners:true}});
   return cabinetRow(rowsOf(saved.partners)[index]);
  });
 }
 async submit(actor:Actor,input:StudioApplyDto){
  requireAvailable();
  const data=normalizeStudioApplication(input);
  return this.db.$transaction(async tx=>{
   if(!await siteFeatureEnabled(tx,'usdPro'))throw new NotFoundException('Приём заявок в каталоге студий автозвука пока приостановлен.');
   // Serialise applicant limits, even when two tabs submit at the same time.
   const user=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "User" WHERE id=${actor.sub} AND "isActive"=true FOR UPDATE`;
   if(!user.length)throw new ForbiddenException();
   const key={userId:actor.sub,nameKey:data.nameKey};
   const existing=await tx.studioApplication.findUnique({where:{userId_nameKey:key},select});
   if(existing)return stripPrivateUploads(existing);
   const pending=await tx.studioApplication.count({where:{userId:actor.sub,state:'PENDING'}});
   if(pending>=5)throw new ConflictException('У вас уже пять открытых заявок. Дождитесь решения редакции.');
   return tx.studioApplication.create({data:{...data,userId:actor.sub},select});
  });
 }
 async queue(actor:Actor,page?:string){
  admin(actor);const position=at(page);
  const rows=await this.db.studioApplication.findMany({where:{state:'PENDING'},select,
   orderBy:[{createdAt:'asc'},{id:'asc'}],skip:position*limit,take:limit+1});
  return {items:rows.slice(0,limit).map(stripPrivateUploads),hasMore:rows.length>limit&&position<99};
 }
 async decide(actor:Actor,id:string,input:StudioDecisionDto){
  admin(actor);
  if(!/^[a-z0-9_-]{1,128}$/i.test(id))throw new NotFoundException('Заявка не найдена.');
  const reason=input.reason?.trim()??'';
  if(!reason||reason.length>400||/[\x00-\x1f\x7f]/.test(reason))throw new BadRequestException('Напишите основание решения.');
  return this.db.$transaction(async tx=>{
   await lockSiteSettings(tx);
   const request=await tx.studioApplication.findUnique({where:{id},select:{...select,nameKey:true}});
   if(!request)throw new NotFoundException('Заявка не найдена.');
   if(request.state!=='PENDING')throw new ConflictException('Заявка уже рассмотрена.');
   const now=new Date(),verifiedOn=now.toISOString().slice(0,10);
   let partnerId:string|null=null;
   if(input.action==='ACCEPT'){
    const raw=typeof request.profile==='object'&&request.profile!==null&&!Array.isArray(request.profile)?request.profile:{};
    const studioProfile=readStudioProfile({...raw,verifiedOn},now.getTime());
    if(!studioProfile)throw new ConflictException('Данные студии не прошли проверку.');
    const settings=await tx.siteSettings.findUnique({where:{id:'default'},select:{partners:true}});
    if(!settings)throw new ConflictException('Сначала сохраните настройки раздела «Партнёры».');
    const partners=Array.isArray(settings.partners)?settings.partners:[];
    if(partners.length>=200)throw new ConflictException('Достигнут предел карточек партнёров.');
    const existing=partners.find(row=>{
     if(!row||typeof row!=='object'||Array.isArray(row)||row.tier!=='STUDIO'||typeof row.name!=='string')return false;
     const profile=readStudioProfile(row.studioProfile,now.getTime());
     return profile&&studioApplicationIdentity(row.name,profile.city)===request.nameKey;
    });
    if(existing)throw new ConflictException('В этом городе такая студия уже есть в редакции. Проверьте прежнюю карточку.');
    partnerId='studio-'+request.id;
    const draft={id:partnerId,name:request.name,description:request.description,tier:'STUDIO',website:studioProfile.contactUrl,
     isPublished:true,isActive:true,sortOrder:0,studioPlacement:'USD_PRO',studioProfile};
    await tx.siteSettings.update({where:{id:'default'},data:{partners:[...partners,draft] as Prisma.InputJsonArray}});
   }
   const state=input.action==='ACCEPT'?'ACCEPTED':'DECLINED';
   const result=await tx.studioApplication.update({where:{id},data:{state,partnerId,decisionReason:reason,resolvedAt:now},select});
   await tx.auditLog.create({data:{userId:actor.sub,action:'STUDIO_APPLICATION_'+state,entity:'StudioApplication',entityId:id,
    metadata:{partnerId,published:input.action==='ACCEPT'}}});
   return stripPrivateUploads(result);
  });
 }
}
