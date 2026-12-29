import {randomUUID} from 'node:crypto';
import {studioApplicationSubmitter,studioSubmitterSelect,studioAdminOwner,studioAdminOwnerSelect} from './studio-identities';
import {requireStudioPublicProfile,studioActorPublicProfile,studioHasPublicOwner,studioOwnerConsentVersion} from './studio-public-owner';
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
import type {StudioApplyDto,StudioCabinetDto,StudioDecisionDto,StudioOwnerVisibilityDto,StudioLogoDto,StudioWorkDocumentDto,StudioWorkOrderDto,StudioWorkVisibilityDto,StudioAdminVisibilityDto,StudioCanonicalDocumentDto,StudioCanonicalVisibilityDto,StudioCanonicalOrderDto} from './studio-applications.dto';
import {readStudioProfile,readStudioWorks} from './studio-profile';
import {cabinetWorkId,retainStoredStudioWorks} from './studio-owner-reader-floor';
import {featureEnabled,featureControlsFromNavigation,siteFeatureEnabled} from './feature-controls';
import {effectiveStudioRows,lockStudioSource,ownedStudioRows,sourceStudioRows} from './studio-source';
import {canonicalPortfolioState,canonicalPortfolioStates,lockCanonicalPortfolio,readCanonicalPortfolioPage,readCanonicalWork,
 canonicalAssetIds,readCanonicalMutation,mutateCanonicalWork,swapCanonicalWorks,type CanonicalWork} from './studio-portfolio-repository';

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
function at(value?:string,size=limit){
 if(value!==undefined&&(!/^(0|[1-9]\d*)$/.test(value)||!Number.isSafeInteger((Number(value)+1)*size)||(Number(value)+1)*size>2147483647))throw new BadRequestException('Некорректная страница заявок.');
 return Number(value??0);
}

function cabinetRow(value:unknown,portfolioActive=false,ownerPublicProfile=true){
 if(!value||typeof value!=='object'||Array.isArray(value))return null;
 const row=value as Record<string,unknown>;
 if(row.tier!=='STUDIO'||typeof row.id!=='string'||typeof row.name!=='string')return null;
 const stored=asStudioObject(row.studioProfile);
 const profile=readStudioProfile(portfolioActive?{...stored,works:undefined}:row.studioProfile,Date.now(),{includeEmptyWorks:!portfolioActive});
 if(!profile)return null;
 // A legacy cabinet can echo a stable UUID even before the first edit.
 profile.works?.forEach((work,index)=>{work.id??=cabinetWorkId(work,index);});
 return {id:row.id,name:row.name,description:typeof row.description==='string'?row.description:'',profile,...(portfolioActive?{portfolioProtocol:2 as const}:{}),
  ownerPublicProfile,canComposeStudioWork:ownerPublicProfile,canOrderStudioWorks:ownerPublicProfile,canManageStudioLogo:ownerPublicProfile,
  ...(typeof row.photoUrl==='string'&&row.photoUrl?{photoUrl:row.photoUrl}:{}),ownerHidden:row.hiddenByOwner===true,canManageStudioVisibility:canManageStudioVisibility(),
  ownerVisibilityVersion:studioOwnerVisibilityVersion(row),
  revision:catalogRevision(value),isPublished:row.isPublished===true,isActive:row.isActive!==false};
}

const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const legacyAlias=/^project-[1-8]$/;
const legacyPortfolioClosed=()=>new ConflictException('Портфолио перешло на новый формат. Обновите USD и откройте список работ.');
const portfolioInactive=()=>new ConflictException('Новый формат портфолио ещё недоступен.');
const workUnavailable=()=>new NotFoundException('Работа не найдена.');
function exactWorkId(raw:string){if(typeof raw!=='string'||!uuid.test(raw))throw workUnavailable();return raw.toLowerCase();}
function workRoute(raw:string){if(typeof raw!=='string'||!uuid.test(raw)&&!legacyAlias.test(raw))throw workUnavailable();return raw.toLowerCase();}
const unsupportedHistoricalWork=()=>new ConflictException('Историческая запись сохранена в архиве. Для просмотра и восстановления требуется проверка редакцией.');
/** The archive can contain exact pre-article records that were never public
 * documents (for example just a title). They remain private and immutable;
 * one unsupported row must not hide all other archived works. */
export function portfolioSummary(row:CanonicalWork){
 const work=readStudioWorks([row.payload])?.[0];
 const firstPublishedAt=row.firstPublishedAt==null?null:(row.firstPublishedAt instanceof Date?row.firstPublishedAt:new Date(String(row.firstPublishedAt))).toISOString();
 const base={id:row.id,routeKey:row.legacyAlias??row.id,legacyAlias:row.legacyAlias,membership:row.membership,
  position:row.position,revision:row.revision,firstPublishedAt};
 if(!work||work.id!==row.id){
  // Only a relationally anchored archived row may use the unsupported
  // response. Invalid listed content never pretends to be a public work.
  if(row.membership!=='ARCHIVED'||!uuid.test(row.id)||row.legacyAlias!==null&&!legacyAlias.test(row.legacyAlias))
   throw new ConflictException('Не удалось прочитать сохранённую работу.');
  const raw=asStudioObject(row.payload),title=raw.title;
  // Preserve a bounded, ordinary historical title when its immutable ID
  // matches the verified relational row. Do not copy raw documents, photos,
  // unknown fields, or even a title from a mismatched untrusted payload.
  const safeTitle=typeof raw.id==='string'&&raw.id.toLowerCase()===row.id&&typeof title==='string'&&title.length<=100&&title.trim()&&!/[\x00-\x1f\x7f]/.test(title)?title.trim():'Историческая работа';
  return {summary:{...base,title:safeTitle,unsupported:true as const},work:null};
 }
 return {summary:{...base,title:work.title,...(work.photos?.[0]?{coverPhotoId:work.photos[0].id}:{})},work};
}
export function canonicalDetail(row:CanonicalWork,revision:string){
 const {summary,work}=portfolioSummary(row);
 if(!work)throw unsupportedHistoricalWork();
 return {protocol:2 as const,revision,item:{...summary,work}};
}
function portfolioFingerprint(kind:string,id:string,input:Record<string,unknown>){
 // Canonical key ordering is independent of request object property layout.
 // Reject pathological nested payloads before hashing/validation; normal
 // article documents contain small nested runs, blocks and image objects.
 let budget=25000;
 const stable=(value:unknown,depth=0):unknown=>{
  if(depth>32||--budget<0)throw new BadRequestException('Документ слишком сложный.');
  if(Array.isArray(value))return value.map(item=>stable(item,depth+1));
  if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(key=>[key,stable((value as Record<string,unknown>)[key],depth+1)]));
  return value;
 };
 return catalogRevision(stable({kind,id,...input}));
}
function mutationDetail(row:CanonicalWork){
 if(typeof row.portfolioRevision!=='string')throw new ConflictException('Сохранённый результат операции недоступен.');
 return canonicalDetail(row,row.portfolioRevision);
}
function registryAdminRow(raw:unknown){
 const row=asStudioObject(raw),profile=readStudioProfile(row.studioProfile);
 if(typeof row.id!=='string'||typeof row.name!=='string'||!profile)throw new ConflictException('Не удалось прочитать запись студии.');
 return {id:row.id,name:row.name,city:profile.city,description:typeof row.description==='string'?row.description:'',
  isPublished:row.isPublished===true,isActive:row.isActive!==false,ownerHidden:row.hiddenByOwner===true,revision:catalogRevision(raw)};
}
@Injectable()
export class StudioApplicationsService{
 constructor(private readonly db:PrismaService){}
 async mine(actor:Actor,page?:string){
  requireAvailable();const size=25,position=at(page,size);
  return this.db.$transaction(async tx=>{
   const rows=await tx.studioApplication.findMany({where:{userId:actor.sub},select,orderBy:[{createdAt:'desc'},{id:'desc'}],skip:position*size,take:size+1});
   return {items:rows.slice(0,size).map(stripPrivateUploads),page:position,hasMore:rows.length>size,ownerPublicProfile:await studioActorPublicProfile(tx,actor.sub)};
  },{isolationLevel:'RepeatableRead'});
 }
 async cabinet(actor:Actor){
  requireAvailable();
  // Archive state and published works live in two rows. A withdraw/restore
  // commits them together: return one MVCC snapshot, not two points in time.
  return this.db.$transaction(async tx=>{
   const apps=await tx.studioApplication.findMany({where:{userId:actor.sub,state:'ACCEPTED',partnerId:{not:null}},select:{id:true,partnerId:true,profile:true},take:200});
   const owned=new Map(apps.filter(app=>app.partnerId==='studio-'+app.id).map(app=>[app.partnerId,asStudioObject(app.profile).studioWorkArchive]));
   const ownerPublicProfile=await studioActorPublicProfile(tx,actor.sub);
   if(!owned.size)return {items:[],ownerPublicProfile};
   const ids=[...owned.keys()].filter((id):id is string=>typeof id==='string');
   const active=await canonicalPortfolioStates(tx,ids.filter(id=>fromStudioApplication(id)&&id===id.toLowerCase()));
   const items=(await ownedStudioRows(tx,ids)).flatMap(value=>{
    const id=asStudioObject(value).id;
    if(typeof id!=='string'||!owned.has(id))return [];
    const canonical=active.has(id);const row=cabinetRow(value,canonical,ownerPublicProfile);
    if(!row)return [];
    const archive=owned.get(id);
    return [{...row,archivedWorks:!canonical&&Array.isArray(archive)?archive.map(asStudioObject).map(w=>({id:archivedStudioWorkId(w)??w.id,title:w.title})):[]}];
   });
   return {items,ownerPublicProfile};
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
   const source=await lockStudioSource(tx,id);
   const app=await tx.studioApplication.findFirst({where:{id:id.slice(7),userId:actor.sub,state:'ACCEPTED',partnerId:id},select:{id:true,profile:true}});
   if(!app)throw new NotFoundException('Студия не найдена.');
   await requireStudioPublicProfile(tx,actor.sub);
   const portfolioActive=source.canonical&&!!await canonicalPortfolioState(tx,id);
   if(portfolioActive&&!profileOnly)throw legacyPortfolioClosed();
   const current=cabinetRow(source.row,portfolioActive);
   if(!current)throw new NotFoundException('Студия не найдена.');
   if((source.canonical||input.scope!==undefined||input.revision!==undefined)&&input.revision!==current.revision)
    throw new ConflictException('Страница изменилась в другой вкладке. Скопируйте правки и обновите страницу.');
   const original=source.row;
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
   const studioProfile=readStudioProfile({...current.profile,services,works:portfolioActive?undefined:retained.works});
   if(!studioProfile)throw new BadRequestException('Укажите от одной до восьми разных услуг.');
   const next={...original,description:input.scope==='portfolio'?current.description:description,
    studioProfile:profileOnly?{...stored,services:studioProfile.services}:
     {...stored,...studioProfile,works:retained.works}};
   // The client must receive the revision of the actual JSONB snapshot, not JS insertion order.
   return cabinetRow(await source.save(next),portfolioActive);
  });
 }
 async setLogo(actor:Actor,id:string,input:StudioLogoDto){
  requireAvailable();
  if(!fromStudioApplication(id))throw new NotFoundException('Студия не найдена.');
  if(input.logoPhotoId!==null&&(typeof input.logoPhotoId!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(input.logoPhotoId)))
   throw new BadRequestException('Выберите логотип студии.');
  return this.db.$transaction(async tx=>{
   const source=await lockStudioSource(tx,id);
   // The dedicated logo registry and work archive share the application JSON.
   await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'usd-studio-gallery:'+id}))`;
   const app=await tx.studioApplication.findFirst({where:{id:id.slice(7),userId:actor.sub,state:'ACCEPTED',partnerId:id},select:{id:true,profile:true}});
   if(!app)throw new NotFoundException('Студия не найдена.');
   await requireStudioPublicProfile(tx,actor.sub);
   const row=source.row,portfolioActive=source.canonical&&!!await canonicalPortfolioState(tx,id),current=cabinetRow(row,portfolioActive);
   if(!current)throw new NotFoundException('Студия не найдена.');
   if(input.revision!==current.revision)throw new ConflictException('Кабинет изменился. Обновите страницу и повторите действие.');
   if(input.logoPhotoId!==null&&!readStudioLogoUploads(app.profile).some(logo=>logo.id===input.logoPhotoId))
    throw new BadRequestException('Используйте загруженный логотип этой студии.');
   const {logoPhotoId:previous,...stored}=asStudioObject(row.studioProfile);
   if(input.logoPhotoId===previous||input.logoPhotoId===null&&previous===undefined)return current;
   const updated={...row,logoRevision:randomUUID(),studioProfile:{...stored,...(input.logoPhotoId!==null?{logoPhotoId:input.logoPhotoId}:{})}};
   const saved=await source.save(updated);
   await tx.auditLog.create({data:{userId:actor.sub,action:'STUDIO_LOGO_CHANGED',entity:'StudioApplication',entityId:app.id,metadata:{hasLogo:input.logoPhotoId!==null}}});
   return cabinetRow(saved,portfolioActive);
  });
 }
 async setOwnerVisibility(actor:Actor,id:string,input:StudioOwnerVisibilityDto){
  requireAvailable();
  if(!canManageStudioVisibility()||!fromStudioApplication(id))throw new NotFoundException('Управление видимостью студии недоступно.');
  if(typeof input.hidden!=='boolean')throw new BadRequestException('Укажите новую видимость студии.');
  return this.db.$transaction(async tx=>{
   // Same barrier as the generic CMS writer, authoring, moderation and decisions.
   // Pausing while the entire directory is disabled is a valid owner preference.
   const source=await lockStudioSource(tx,id);
   const app=await tx.studioApplication.findFirst({where:{id:id.slice(7),userId:actor.sub,state:'ACCEPTED',partnerId:id},select:{id:true}});
   if(!app)throw new NotFoundException('Студия не найдена.');
   // Closing a studio remains a privacy action even if the participant closed their profile.
   if(!input.hidden)await requireStudioPublicProfile(tx,actor.sub);
   const ownerPublicProfile=await studioActorPublicProfile(tx,actor.sub);
   const row=source.row,portfolioActive=source.canonical&&!!await canonicalPortfolioState(tx,id),current=cabinetRow(row,portfolioActive,ownerPublicProfile);
   if(!current)throw new NotFoundException('Студия не найдена.');
   if(input.revision!==current.revision)throw new ConflictException('Кабинет изменился. Обновите страницу и повторите действие.');
   if(input.hidden===current.ownerHidden)return current;
   // Do not touch the publication/activation flags, content, URLs or private app JSON.
   // Rotating the change ID prevents a stale tab matching after pause then unpause.
   const {hiddenByOwner:_,...original}=row;
   if(current.ownerVisibilityVersion===Number.MAX_SAFE_INTEGER)throw new ConflictException('Не удалось изменить видимость.');
   const update={...original,ownerVisibilityRevision:randomUUID(),ownerVisibilityVersion:current.ownerVisibilityVersion+1,...(input.hidden?{hiddenByOwner:true}:{})};
   const saved=await source.save(update);
   await tx.auditLog.create({data:{userId:actor.sub,action:'STUDIO_OWNER_VISIBILITY_CHANGED',entity:'StudioApplication',entityId:app.id,
    metadata:{hidden:input.hidden}}});
   return cabinetRow(saved,portfolioActive,ownerPublicProfile);
  });
 }
 async saveDocument(actor:Actor,id:string,workId:string,input:StudioWorkDocumentDto|StudioWorkVisibilityDto){
  requireAvailable();
  if(!/^studio-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id))throw new NotFoundException('Студия не найдена.');
  workId=workId.toLowerCase();
  return this.db.$transaction(async tx=>{
   const source=await lockStudioSource(tx,id);
   // The private archive shares the application JSON with the photo registry.
   // Always acquire the same gallery lock before reading or writing that JSON.
   await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'usd-studio-gallery:'+id}))`;
   const app=await tx.studioApplication.findFirst({where:{id:id.slice(7),userId:actor.sub,state:'ACCEPTED',partnerId:id},select:{profile:true}});
   if(!app)throw new NotFoundException('Студия не найдена.');
   await requireStudioPublicProfile(tx,actor.sub);
   if(source.canonical&&await canonicalPortfolioState(tx,id))throw legacyPortfolioClosed();
   if(!featureEnabled('usdPro',featureControlsFromNavigation(source.navigation)))throw new NotFoundException('Редактор работ студии сейчас недоступен.');
   const row=source.row,current=cabinetRow(row);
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
   return cabinetRow(await source.save({...row,studioProfile:{...profile,works}}));
  });
 }
 async orderWorks(actor:Actor,id:string,input:StudioWorkOrderDto){
  requireAvailable();
  if(!/^studio-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id))throw new NotFoundException('Студия не найдена.');
  return this.db.$transaction(async tx=>{
   // Serializes with document saves, publication/archiving and admin settings edits.
   // No application JSON is read or written, so no separate gallery lock is needed.
   const source=await lockStudioSource(tx,id);
   const app=await tx.studioApplication.findFirst({where:{id:id.slice(7),userId:actor.sub,state:'ACCEPTED',partnerId:id},select:{id:true}});
   if(!app)throw new NotFoundException('Студия не найдена.');
   await requireStudioPublicProfile(tx,actor.sub);
   if(source.canonical&&await canonicalPortfolioState(tx,id))throw legacyPortfolioClosed();
   if(!featureEnabled('usdPro',featureControlsFromNavigation(source.navigation)))throw new NotFoundException('Редактор работ студии сейчас недоступен.');
   const row=source.row,current=cabinetRow(row);
   if(!current)throw new NotFoundException('Студия не найдена.');
   if(input.revision!==current.revision)throw new ConflictException('Кабинет изменился. Откройте свежий список работ и повторите перестановку.');
   const profile=asStudioObject(row.studioProfile),works=reorderStudioWorks(profile.works,input.workIds);
   if(!works)return current;
   return cabinetRow(await source.save({...row,studioProfile:{...profile,works}}));
  });
 }
 // Reads use the same accepted ownership condition as the existing cabinet.
 // The durable authority bit, not an ephemeral flag, selects the new source.
 private async portfolioOwner(tx:Prisma.TransactionClient,actor:Actor,id:string){
  if(!fromStudioApplication(id))throw new NotFoundException('Студия не найдена.');
  const app=await tx.studioApplication.findFirst({where:{id:id.slice(7),userId:actor.sub,state:'ACCEPTED',partnerId:id,user:{isActive:true}},select:{id:true}});
  if(!app)throw new NotFoundException('Студия не найдена.');
  return app;
 }
 async portfolio(actor:Actor,id:string,requestedMembership?:string,cursor?:string){
  requireAvailable();
  if(requestedMembership!==undefined&&requestedMembership!=='LISTED'&&requestedMembership!=='ARCHIVED')throw new BadRequestException('Некорректный раздел портфолио.');
  if(cursor!==undefined&&(typeof cursor!=='string'||!cursor||cursor.length>512))throw new BadRequestException('Некорректная страница портфолио.');
  const membership=requestedMembership==='ARCHIVED'?'ARCHIVED':'LISTED';
  return this.db.$transaction(async tx=>{
   await this.portfolioOwner(tx,actor,id);
   const rows=await sourceStudioRows(tx,id);
   if(rows.length!==1||!cabinetRow(rows[0],true))throw new NotFoundException('Студия не найдена.');
   const state=await canonicalPortfolioState(tx,id);
   if(!state)return {protocol:2 as const,enabled:false,revision:null,items:[],nextCursor:null,total:0};
   const page=await readCanonicalPortfolioPage(tx,id,membership,cursor,24);
   return {protocol:2 as const,enabled:true,revision:state.revision,items:page.items.map(row=>portfolioSummary(row).summary),nextCursor:page.nextCursor,total:page.total};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
 async portfolioWork(actor:Actor,id:string,routeKey:string){
  requireAvailable();const key=workRoute(routeKey);
  return this.db.$transaction(async tx=>{
   await this.portfolioOwner(tx,actor,id);
   const rows=await sourceStudioRows(tx,id);
   if(rows.length!==1||!cabinetRow(rows[0],true))throw new NotFoundException('Студия не найдена.');
   const state=await canonicalPortfolioState(tx,id);
   if(!state)throw portfolioInactive();
   const work=await readCanonicalWork(tx,id,key);if(!work)throw workUnavailable();
   return canonicalDetail(work,state.revision);
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
 private async portfolioWriter(tx:Prisma.TransactionClient,actor:Actor,id:string){
  // Initial owner check avoids locking arbitrary foreign studio rows; repeat
  // after source/portfolio locks before mutating or replaying private data.
  await this.portfolioOwner(tx,actor,id);
  const source=await lockStudioSource(tx,id);
  if(!source.canonical||!cabinetRow(source.row,true))throw portfolioInactive();
  const state=await lockCanonicalPortfolio(tx,id);if(!state)throw portfolioInactive();
  // Recheck the account after waiting on source/portfolio locks and pin its
  // active state through the write or durable replay. Account moderation
  // cannot deactivate this owner halfway through a committed mutation.
  await requireStudioPublicProfile(tx,actor.sub);
  await this.portfolioOwner(tx,actor,id);
  if(!featureEnabled('usdPro',featureControlsFromNavigation(source.navigation)))throw new NotFoundException('Редактор работ студии сейчас недоступен.');
  return state;
 }
 async saveCanonicalDocument(actor:Actor,id:string,rawWorkId:string,input:StudioCanonicalDocumentDto){
  requireAvailable();const workId=exactWorkId(rawWorkId),requestKey=exactWorkId(input.requestKey);
  if(input.mode==='edit'&&!input.workRevision||input.mode==='create'&&input.workRevision!==undefined)throw new BadRequestException('Укажите ревизию редактируемой работы.');
  const fingerprint=portfolioFingerprint('document',workId,{mode:input.mode,revision:input.revision,workRevision:input.workRevision,title:input.title,url:input.url,blocks:input.blocks});
  return this.db.$transaction(async tx=>{
   await this.portfolioWriter(tx,actor,id);
   const replay=await readCanonicalMutation(tx,id,requestKey,fingerprint);
   if(replay){if(replay.kind!=='work')throw new ConflictException('Ключ операции уже использован.');return mutationDetail(replay.work);}
   const previous=input.mode==='edit'?await readCanonicalWork(tx,id,workId):null;
   if(input.mode==='edit'&&(!previous||previous.id!==workId))throw workUnavailable();
   if(previous?.membership==='ARCHIVED')throw new ConflictException('Сначала восстановите работу из архива.');
   const assetIds=input.blocks.flatMap(block=>{const row=asStudioObject(block);return row.kind==='image'&&typeof row.assetId==='string'&&uuid.test(row.assetId)?[row.assetId.toLowerCase()]:[];});
   const uploads=new Set(await canonicalAssetIds(tx,id,[...new Set(assetIds)]));
   // Reuse the rich document contract on exactly one row. The relational
   // repository performs cross-work URL/asset checks; no full-list reads or
   // old 8/24 caps are involved, while per-work limits still apply.
   const payload=writeStudioDocument(previous?[previous.payload]:[],workId,input,uploads,{independent:true})[0] as Prisma.InputJsonValue;
   const result=await mutateCanonicalWork(tx,id,{kind:input.mode,id:workId,expectedRevision:input.revision,expectedWorkRevision:input.workRevision,requestKey,requestFingerprint:fingerprint,payload});
   return mutationDetail(result);
  });
 }
 async moveCanonicalDocument(actor:Actor,id:string,rawWorkId:string,input:StudioCanonicalVisibilityDto){
  requireAvailable();const workId=exactWorkId(rawWorkId),requestKey=exactWorkId(input.requestKey);
  const fingerprint=portfolioFingerprint('visibility',workId,{action:input.action,revision:input.revision,workRevision:input.workRevision});
  return this.db.$transaction(async tx=>{
   await this.portfolioWriter(tx,actor,id);
   const replay=await readCanonicalMutation(tx,id,requestKey,fingerprint);
   if(replay){if(replay.kind!=='work')throw new ConflictException('Ключ операции уже использован.');return mutationDetail(replay.work);}
   if(input.action==='restore'){
    const previous=await readCanonicalWork(tx,id,workId);
    if(!previous||previous.id!==workId)throw workUnavailable();
    if(previous.membership==='ARCHIVED'&&!portfolioSummary(previous).work)throw unsupportedHistoricalWork();
   }
   return mutationDetail(await mutateCanonicalWork(tx,id,{kind:input.action,id:workId,expectedRevision:input.revision,expectedWorkRevision:input.workRevision,requestKey,requestFingerprint:fingerprint}));
  });
 }
 async orderCanonicalWorks(actor:Actor,id:string,input:StudioCanonicalOrderDto){
  requireAvailable();const workId=exactWorkId(input.workId),otherId=exactWorkId(input.otherId),requestKey=exactWorkId(input.requestKey);
  if(workId===otherId)throw new BadRequestException('Укажите две соседние работы.');
  const fingerprint=portfolioFingerprint('order',workId,{otherId,revision:input.revision});
  return this.db.$transaction(async tx=>{
   await this.portfolioWriter(tx,actor,id);
   const replay=await readCanonicalMutation(tx,id,requestKey,fingerprint);
   if(replay){if(replay.kind!=='swap')throw new ConflictException('Ключ операции уже использован.');return {protocol:2 as const,revision:replay.revision};}
   const result=await swapCanonicalWorks(tx,id,{workId,otherId,expectedRevision:input.revision,requestKey,requestFingerprint:fingerprint});
   return {protocol:2 as const,revision:result.revision};
  });
 }
 async submit(actor:Actor,input:StudioApplyDto){
  requireAvailable();
  const data=normalizeStudioApplication(input);
  return this.db.$transaction(async tx=>{
   await tx.$queryRaw`SELECT id FROM "SiteSettings" WHERE id='default' FOR SHARE`;
   if(!await siteFeatureEnabled(tx,'usdPro'))throw new NotFoundException('Приём заявок в каталоге студий автозвука пока приостановлен.');
   // Serialise applicant limits, even when two tabs submit at the same time.
   const user=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "User" WHERE id=${actor.sub} AND "isActive"=true FOR UPDATE`;
   if(!user.length)throw new ForbiddenException();
   await requireStudioPublicProfile(tx,actor.sub);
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
  const rows=await this.db.studioApplication.findMany({where:{state:'PENDING'},select:{...select,user:{select:studioSubmitterSelect}},
   orderBy:[{createdAt:'asc'},{id:'asc'}],skip:position*limit,take:limit+1});
  return {items:rows.slice(0,limit).map(({user,...app})=>({...stripPrivateUploads(app),submitter:studioApplicationSubmitter(user)})),hasMore:rows.length>limit};
 }
 /** A separate private read works for both legacy and canonical editors. The
  * current authoritative studio and exact accepted application must agree. */
 async adminOwner(actor:Actor,id:string){
  admin(actor);
  if(!id||id.length>160||/[\x00-\x1f\x7f]/.test(id))throw new NotFoundException('Студия не найдена.');
  return this.db.$transaction(async tx=>{
   const rows=await sourceStudioRows(tx,id),row=asStudioObject(rows[0]);
   if(rows.length!==1||row.id!==id||row.tier!=='STUDIO')throw new NotFoundException('Студия не найдена.');
   if(!fromStudioApplication(id)||id!==id.toLowerCase())return {studioId:id,owner:null};
   const application=await tx.studioApplication.findFirst({where:{id:id.slice(7),partnerId:id,state:'ACCEPTED'},select:{user:{select:studioAdminOwnerSelect}}});
   return {studioId:id,owner:application?studioAdminOwner(application.user,await studioOwnerConsentVersion(tx)):null};
  },{isolationLevel:'RepeatableRead'});
 }
 /** The independent catalogue never joins the unbounded registry into the
  * old CMS partners screen. Review the compact rows on their own route. */
 async registry(actor:Actor,page?:string){
  admin(actor);const position=at(page);
  const rows=await this.db.studioRegistry.findMany({where:{active:true,standalonePosition:{not:null}},select:{payload:true},
   orderBy:{standalonePosition:'desc'},skip:position*limit,take:limit+1});
  const enabled=process.env.USD_STUDIO_CANONICAL_ADMISSION_ENABLED==='true'||(await this.db.studioRegistry.count({where:{standalonePosition:{not:null}},take:1}))>0;
  return {enabled,page:position,items:rows.slice(0,limit).map(row=>registryAdminRow(row.payload)),hasMore:rows.length>limit};
 }
 async registryDetail(actor:Actor,id:string){
  admin(actor);const row=await this.db.studioRegistry.findFirst({where:{studioId:id,active:true,standalonePosition:{not:null}},select:{payload:true}});
  if(!row)throw new NotFoundException('Студия не найдена.');
  return registryAdminRow(row.payload);
 }
 async registryVisibility(actor:Actor,id:string,input:StudioAdminVisibilityDto){
  admin(actor);
  if(!fromStudioApplication(id))throw new NotFoundException('Студия не найдена.');
  return this.db.$transaction(async tx=>{
   const entry=await tx.studioRegistry.findFirst({where:{studioId:id,active:true,standalonePosition:{not:null}},select:{studioId:true}});
   if(!entry)throw new NotFoundException('Студия не найдена.');
   const source=await lockStudioSource(tx,id),current=registryAdminRow(source.row);
   if(input.revision!==current.revision)throw new ConflictException('Кабинет изменился. Обновите записи.');
   if(current.isPublished===input.isPublished&&current.isActive===input.isActive)return current;
   if(input.isPublished&&input.isActive&&!await studioHasPublicOwner(tx,id))throw new ConflictException('Владелец должен открыть публичный профиль участника, прежде чем студия сможет быть опубликована.');
   const saved=await source.save({...source.row,isPublished:input.isPublished,isActive:input.isActive,editorialVisibilityRevision:randomUUID()});
   await tx.auditLog.create({data:{userId:actor.sub,action:'STUDIO_EDITORIAL_VISIBILITY_CHANGED',entity:'StudioApplication',entityId:id.slice(7),
    metadata:{isPublished:input.isPublished,isActive:input.isActive}}});
   return registryAdminRow(saved);
  });
 }
 async decide(actor:Actor,id:string,input:StudioDecisionDto){
  admin(actor);
  if(!/^[a-z0-9_-]{1,128}$/i.test(id))throw new NotFoundException('Заявка не найдена.');
  const reason=input.reason?.trim()??'';
  if(!reason||reason.length>400||/[\x00-\x1f\x7f]/.test(reason))throw new BadRequestException('Напишите основание решения.');
  return this.db.$transaction(async tx=>{
   await lockSiteSettings(tx);
   // One source barrier before admission state, registry insert and any legacy
   // duplicate checks; shares the order with editorial and owner mutations.
   await tx.$queryRaw`SELECT id FROM "SiteSettings" WHERE id='default' FOR UPDATE`;
   const request=await tx.studioApplication.findUnique({where:{id},select:{...select,nameKey:true,userId:true}});
   if(!request)throw new NotFoundException('Заявка не найдена.');
   if(request.state!=='PENDING')throw new ConflictException('Заявка уже рассмотрена.');
   const now=new Date(),verifiedOn=now.toISOString().slice(0,10);
   let partnerId:string|null=null;let standaloneDraft:Prisma.InputJsonObject|undefined;
   if(input.action==='ACCEPT'){
    await requireStudioPublicProfile(tx,request.userId);
    const raw=typeof request.profile==='object'&&request.profile!==null&&!Array.isArray(request.profile)?request.profile:{};
    const studioProfile=readStudioProfile({...raw,verifiedOn},now.getTime());
    if(!studioProfile)throw new ConflictException('Данные студии не прошли проверку.');
    const settings=await tx.siteSettings.findUnique({where:{id:'default'},select:{partners:true}});
    if(!settings)throw new ConflictException('Сначала сохраните настройки раздела «Партнёры».');
    const partners=Array.isArray(settings.partners)?settings.partners:[];
    const canonical=process.env.USD_STUDIO_CANONICAL_ADMISSION_ENABLED==='true';
    if(canonical&&!fromStudioApplication('studio-'+request.id))throw new ConflictException('У заявки отсутствует устойчивый идентификатор студии.');
    if(!canonical&&await tx.studioRegistry.count({where:{standalonePosition:{not:null}},take:1}))
     throw new ConflictException('Приём новых студий временно приостановлен.');
    if(!canonical&&partners.length>=200)throw new ConflictException('Достигнут предел карточек партнёров.');
    // The existing owner cabinet has a bounded 200-studio contract. Never
    // admit an entry that this client cannot reach until targeted/paged owner
    // reads are rolled out; there is no platform-wide owner/card count limit.
    if(canonical&&(await tx.studioApplication.count({where:{userId:request.userId,state:'ACCEPTED',partnerId:{not:null}},take:200}))>=200)
     throw new ConflictException('Достигнут предел студий в одном кабинете. Обратитесь в редакцию.');
    if(canonical&&await tx.studioApplication.findFirst({where:{nameKey:request.nameKey,state:'ACCEPTED',registry:{is:{standalonePosition:{not:null}}}},select:{id:true}}))
     throw new ConflictException('В этом городе такая студия уже есть в реестре.');
    const existing=(await effectiveStudioRows(tx,partners)).find(row=>{
     if(!row||typeof row!=='object'||Array.isArray(row)||row.tier!=='STUDIO'||typeof row.name!=='string')return false;
     const profile=readStudioProfile(row.studioProfile,now.getTime());
     return profile&&studioApplicationIdentity(row.name,profile.city)===request.nameKey;
    });
    if(existing)throw new ConflictException('В этом городе такая студия уже есть в редакции. Проверьте прежнюю карточку.');
    partnerId='studio-'+request.id;
    const draft={id:partnerId,name:request.name,description:request.description,tier:'STUDIO',website:studioProfile.contactUrl,
     isPublished:true,isActive:true,sortOrder:0,studioPlacement:'USD_PRO',studioProfile};
    if(canonical)standaloneDraft=draft as Prisma.InputJsonObject;
    else await tx.siteSettings.update({where:{id:'default'},data:{partners:[...partners,draft] as Prisma.InputJsonArray}});
   }
   const state=input.action==='ACCEPT'?'ACCEPTED':'DECLINED';
   const result=await tx.studioApplication.update({where:{id},data:{state,partnerId,decisionReason:reason,resolvedAt:now},select});
   if(standaloneDraft&&partnerId){
    // Explicit, separately approved rollout only. The DB checks identity,
    // accepted state and absence of a legacy row atomically with moderation.
    await tx.$queryRaw`SELECT set_config('usd.studio_registry_cutover','studio-canonical-admission-v1-approved',true)`;
    await tx.$executeRaw`INSERT INTO "StudioRegistry"("studioId","applicationId",active,"activatedAt","legacySnapshot",payload,"standalonePosition")
     VALUES (${partnerId},${request.id},true,${now},'null'::jsonb,${JSON.stringify(standaloneDraft)}::jsonb,nextval('"StudioRegistry_standalone_seq"'))`;
   }
   await tx.auditLog.create({data:{userId:actor.sub,action:'STUDIO_APPLICATION_'+state,entity:'StudioApplication',entityId:id,
    metadata:{partnerId,published:input.action==='ACCEPT'}}});
   return stripPrivateUploads(result);
  });
 }
}
