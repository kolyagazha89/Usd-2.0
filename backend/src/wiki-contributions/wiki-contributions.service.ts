import {BadRequestException,ConflictException,ForbiddenException,HttpException,Injectable,NotFoundException} from '@nestjs/common';
import {randomUUID} from 'node:crypto';
import {Prisma} from '../generated/prisma/client';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {PrismaService} from '../prisma/prisma.service';
import {MediaService} from '../media/media.service';
import {mayPublish,PUBLICATION_BLANK_PATTERN,publicationVersion} from '../participants/publication-consent';
import {featureEnabled,featureControlsFromNavigation} from '../site-settings/feature-controls';
import {wikiTopics} from '../site-settings/wiki-editorial';
import {emptyWikiDraft,normalizeWikiContribution,wikiArticleId,wikiDraftSearch,wikiPhotoIds,wikiSearchKey,type WikiDraft} from './wiki-contribution-content';
import type {WikiCreateDto,WikiDecisionDto,WikiRevisionDto,WikiSaveDto,WikiWithdrawDto} from './wiki-contribution.dto';

type Actor=AuthenticatedRequest['user'];
type Db=Prisma.TransactionClient;
type Row=Prisma.WikiContributionGetPayload<Record<string,never>>;
const publicSelect={id:true,firstName:true,lastName:true,middleName:true,isPublic:true,publicationConsent:true,publicationConsentAt:true,publicationConsentVersion:true,publicationRestrictions:true,mergeAsSource:{select:{targetId:true}}} satisfies Prisma.ParticipantSelect;
const missing=()=>new NotFoundException('Статья базы знаний не найдена.');
const stale=()=>new ConflictException('Статья уже изменилась. Обновите её перед повторным действием.');
const mutable=(row:Row)=>row.state!=='SUBMITTED'&&row.state!=='DISCARDED';
const name=(row:{lastName:string;firstName:string;middleName:string|null})=>[row.lastName,row.firstName,row.middleName].map(s=>s?.trim()).filter(Boolean).join(' ');
const key=(id:string,photo:string)=>'private/wiki-contributions/'+id+'/'+photo;
const PAGE=24;
function lane(){if(process.env.USD_VENUE_LAN_MODE==='true')throw missing();}
function admin(actor:Actor){lane();if(actor.role!=='ADMIN')throw new ForbiddenException();}
function participant(actor:Actor){lane();if(actor.role!=='PARTICIPANT')throw new ForbiddenException();}
function page(value?:string,size=PAGE){
 if(value!==undefined&&(typeof value!=='string'||!/^(0|[1-9]\d*)$/.test(value)||Number(value)>10000))throw new BadRequestException('Некорректная страница.');
 return Number(value??0)*size;
}
function checkedId(value:string){if(!wikiArticleId(value))throw missing();return value;}
async function settings(tx:Db,lock=false){
 if(lock)await tx.$executeRaw`SELECT id FROM "SiteSettings" WHERE id='default' FOR SHARE`;
 const row=await tx.siteSettings.findUnique({where:{id:'default'},select:{navigation:true,legal:true}});
 return {enabled:featureEnabled('wiki',featureControlsFromNavigation(row?.navigation)),version:publicationVersion(row?.legal)};
}
async function author(tx:Db,userId:string|null,participantId?:string|null,lock=false){
 if(!userId)return null;
 // Write-side serializes legal identity changes before accepting an author.
 if(lock)await tx.$executeRaw`SELECT id FROM "User" WHERE id=${userId} FOR SHARE`;
 const user=await tx.user.findUnique({where:{id:userId},select:{id:true,isActive:true,role:true,participantId:true,participant:{select:publicSelect}}});
 if(!user?.isActive||user.role!=='PARTICIPANT'||!user.participantId||participantId!==undefined&&participantId!==user.participantId)return null;
 if(lock)await tx.$executeRaw`SELECT id FROM "Participant" WHERE id=${user.participantId} FOR SHARE`;
 const person=lock?await tx.participant.findUnique({where:{id:user.participantId},select:publicSelect}):user.participant;
 if(!person||person.mergeAsSource)return null;
 return {userId:user.id,person};
}
function openAuthor(a:Awaited<ReturnType<typeof author>>,version:string|null){
 return a&&a.person.firstName.trim()&&mayPublish(a.person,'identity',version)?a:null;
}
async function lockRow(tx:Db,id:string){
 checkedId(id);
 await tx.$executeRaw`SELECT id FROM "WikiContribution" WHERE id=${id} FOR UPDATE`;
 const row=await tx.wikiContribution.findUnique({where:{id}});
 if(!row)throw missing();return row;
}
async function assets(tx:Db,id:string){
 return new Set((await tx.wikiContributionPhoto.findMany({where:{contributionId:id},select:{id:true}})).map(p=>p.id));
}
function privateDto(row:Row,canWrite:boolean){
 return {id:row.id,state:row.state,revision:row.revision,draft:row.draft,hasPublished:row.published!==null&&!row.withdrawn,withdrawn:row.withdrawn,
  publishedAt:row.publishedAt,publishedRevision:row.publishedRevision,decisionReason:row.decisionReason,submittedAt:row.submittedAt,updatedAt:row.updatedAt,
  sourceThreadId:row.sourceThreadId,canWrite:canWrite&&mutable(row)};
}
async function lockAdmin(tx:Db,userId:string){
 await tx.$executeRaw`SELECT id FROM "User" WHERE id=${userId} FOR SHARE`;
 const user=await tx.user.findUnique({where:{id:userId},select:{role:true,isActive:true}});
 if(user?.role!=='ADMIN'||!user.isActive)throw new ForbiddenException();
}
async function audit(tx:Db,userId:string,id:string,action:string,revision:number,metadata:Record<string,string|number|boolean>={}){
 await tx.auditLog.create({data:{userId,action,entity:'WikiContribution',entityId:id,metadata:{revision,...metadata}}});
}
function publicArticle(row:{id:string;publishedAt:Date|null;publishedReviewedAt:Date|null},draft:WikiDraft,a:NonNullable<ReturnType<typeof openAuthor>>){
 return {id:row.id,title:draft.title,excerpt:draft.excerpt,authorParticipantId:a.person.id,publishedAt:row.publishedAt,
  wiki:{topic:draft.topic,author:name(a.person),reviewedOn:row.publishedReviewedAt!.toISOString().slice(0,10),sources:draft.sources}};
}

@Injectable()
export class WikiContributionService {
 constructor(private readonly db:PrismaService,private readonly media:MediaService){}

 private async writable(tx:Db,row:Row,actor:Actor){
  if(row.authorUserId!==actor.sub)throw missing();
  const options=await settings(tx,true);
  if(!options.enabled||!openAuthor(await author(tx,actor.sub,row.authorParticipantId,true),options.version))
   throw new ForbiddenException('Для работы со статьёй откройте публичный профиль участника и дождитесь включения базы знаний.');
  if(!mutable(row))throw new ConflictException('Статья на проверке редакции. Дождитесь решения.');
 }
 async create(actor:Actor,input:WikiCreateDto){
  participant(actor);
  if(!wikiArticleId(input.requestKey))throw new BadRequestException('Некорректный ключ запроса.');
  return this.db.$transaction(async tx=>{
   await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'usd-wiki-author:'+actor.sub}))`;
   const opts=await settings(tx,true),a=openAuthor(await author(tx,actor.sub,undefined,true),opts.version);
   if(!opts.enabled||!a)throw new ForbiddenException('Для статьи нужен открытый публичный профиль участника.');
   const old=await tx.wikiContribution.findUnique({where:{authorUserId_requestKey:{authorUserId:actor.sub,requestKey:input.requestKey}}});
   if(old)return privateDto(old,true);
   if(await tx.wikiContribution.count({where:{authorUserId:actor.sub,state:{in:['DRAFT','SUBMITTED','RETURNED']}}})>=10)
    throw new ConflictException('У вас уже десять незавершённых статей. Завершите одну из них.');
   const row=await tx.wikiContribution.create({data:{authorUserId:actor.sub,authorParticipantId:a.person.id,requestKey:input.requestKey,draft:emptyWikiDraft() as Prisma.InputJsonObject}});
   await audit(tx,actor.sub,row.id,'WIKI_DRAFT_CREATED',row.revision);
   return privateDto(row,true);
  });
 }
 /** Internal forum promotion contract. The caller must acquire the forum thread
   * lock, verify moderation eligibility and derive both IDs/content from its
   * actual persisted thread, not from an HTTP author's input. Never publishes. */
 async createDraftForAuthor(tx:Db,input:{authorUserId:string;authorParticipantId:string;sourceThreadId:string;draft:unknown;reviewerUserId:string}){
  if(!wikiArticleId(input.sourceThreadId))throw new BadRequestException('Некорректное обсуждение.');
  await lockAdmin(tx,input.reviewerUserId);
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'usd-wiki-author:'+input.authorUserId}))`;
  const opts=await settings(tx,true),a=openAuthor(await author(tx,input.authorUserId,input.authorParticipantId,true),opts.version);
  if(!opts.enabled||!a)throw new ForbiddenException('Тема или профиль автора недоступны для подготовки статьи.');
  const old=await tx.wikiContribution.findUnique({where:{sourceThreadId:input.sourceThreadId}});
  if(old){if(old.authorUserId!==a.userId||old.authorParticipantId!==a.person.id)throw stale();if(old.state==='DISCARDED')throw new ConflictException('Автор архивировал черновик. Повторная передача не создаёт новую статью.');return {id:old.id,revision:old.revision};}
  if(await tx.wikiContribution.count({where:{authorUserId:a.userId,state:{in:['DRAFT','SUBMITTED','RETURNED']}}})>=10)throw new ConflictException('У автора уже десять незавершённых статей.');
  const draft=normalizeWikiContribution(input.draft,new Set());
  const row=await tx.wikiContribution.create({data:{authorUserId:a.userId,authorParticipantId:a.person.id,sourceThreadId:input.sourceThreadId,requestKey:'forum:'+input.sourceThreadId,draft:draft as Prisma.InputJsonObject}});
  await audit(tx,input.reviewerUserId,row.id,'WIKI_FORUM_DRAFT_CREATED',row.revision,{sourceThreadId:input.sourceThreadId});
  return {id:row.id,revision:row.revision};
 }
 async mine(actor:Actor,position?:string){
  participant(actor);const skip=page(position);
  return this.db.$transaction(async tx=>{
   const opts=await settings(tx),a=openAuthor(await author(tx,actor.sub),opts.version);
   const rows=await tx.wikiContribution.findMany({where:{authorUserId:actor.sub,state:{not:'DISCARDED'}},orderBy:[{updatedAt:'desc'},{id:'desc'}],skip,take:PAGE+1});
   return {enabled:opts.enabled,canWrite:!!(opts.enabled&&a),items:rows.slice(0,PAGE).map(row=>privateDto(row,!!(opts.enabled&&a?.person.id===row.authorParticipantId))),hasMore:rows.length>PAGE};
  },{isolationLevel:'RepeatableRead'});
 }
 async own(actor:Actor,id:string){
  participant(actor);checkedId(id);
  return this.db.$transaction(async tx=>{
   const row=await tx.wikiContribution.findFirst({where:{id,authorUserId:actor.sub}});if(!row)throw missing();
   const opts=await settings(tx),a=openAuthor(await author(tx,actor.sub,row.authorParticipantId),opts.version);
   return privateDto(row,!!(opts.enabled&&a));
  },{isolationLevel:'RepeatableRead'});
 }
 async save(actor:Actor,id:string,input:WikiSaveDto){
  participant(actor);
  return this.db.$transaction(async tx=>{
   const row=await lockRow(tx,id);await this.writable(tx,row,actor);
   if(row.revision!==input.revision)throw stale();
   const draft=normalizeWikiContribution(input.draft,await assets(tx,id));
   const result=await tx.wikiContribution.update({where:{id},data:{draft:draft as Prisma.InputJsonObject,state:'DRAFT',revision:{increment:1},decisionReason:null,submittedAt:null}});
   return privateDto(result,true);
  });
 }
 async submit(actor:Actor,id:string,input:WikiRevisionDto){
  participant(actor);
  return this.db.$transaction(async tx=>{
   const row=await lockRow(tx,id);await this.writable(tx,row,actor);
   if(row.revision!==input.revision||row.state!=='DRAFT')throw stale();
   const draft=normalizeWikiContribution(row.draft,await assets(tx,id),true);
   const result=await tx.wikiContribution.update({where:{id},data:{draft:draft as Prisma.InputJsonObject,state:'SUBMITTED',revision:{increment:1},submittedAt:new Date(),decisionReason:null}});
   await audit(tx,actor.sub,id,'WIKI_SUBMITTED',result.revision);
   await tx.adminNotification.create({data:{eventKey:`wiki-review:${id}:${result.revision}`,kind:'WIKI_REVIEW',sourceId:id,title:'Новая статья на проверке',body:'Проверьте текст и источники в редакции базы знаний.',path:'/admin/wiki?tab=moderation'}});
   return privateDto(result,false);
  });
 }
 /** Explicitly archive an unused unpublished draft, not its object-storage
   * files; preserve history and free the active-draft quota. Published or queued
   * manuscripts require editorial review instead. */
 async discard(actor:Actor,id:string,input:WikiRevisionDto){
  participant(actor);
  return this.db.$transaction(async tx=>{
   const row=await lockRow(tx,id);
   if(row.authorUserId!==actor.sub)throw missing();
   if(row.revision!==input.revision||row.published||!mutable(row))throw stale();
   const result=await tx.wikiContribution.update({where:{id},data:{state:'DISCARDED',revision:{increment:1}}});
   await audit(tx,actor.sub,id,'WIKI_DRAFT_DISCARDED',result.revision);
   return {id:result.id,revision:result.revision};
  });
 }
 /** Explicit author action discards only the working revision, restoring the
  * still-approved document. It never changes public availability or publication metadata. */
 async revert(actor:Actor,id:string,input:WikiRevisionDto){
  participant(actor);
  return this.db.$transaction(async tx=>{
   const row=await lockRow(tx,id);
   if(row.authorUserId!==actor.sub)throw missing();
   await tx.$executeRaw`SELECT id FROM "User" WHERE id=${actor.sub} FOR SHARE`;
   const current=await tx.user.findUnique({where:{id:actor.sub},select:{role:true,isActive:true,emailVerifiedAt:true}});
   if(current?.role!=='PARTICIPANT'||!current.isActive||!current.emailVerifiedAt)throw missing();
   if(row.revision!==input.revision||!mutable(row)||row.state==='PUBLISHED'||!row.published||row.withdrawn||!row.publishedRevision)throw stale();
   const draft=normalizeWikiContribution(row.published,await assets(tx,id),true);
   const result=await tx.wikiContribution.update({where:{id},data:{draft:draft as Prisma.InputJsonObject,state:'PUBLISHED',revision:{increment:1},decisionReason:null,submittedAt:null}});
   await audit(tx,actor.sub,id,'WIKI_DRAFT_REVERTED',result.revision,{publishedRevision:row.publishedRevision});
   const opts=await settings(tx),a=openAuthor(await author(tx,actor.sub,row.authorParticipantId),opts.version);
   return privateDto(result,!!(opts.enabled&&a));
  });
 }
 async queue(actor:Actor,position?:string){
  admin(actor);const skip=page(position);
  return this.db.$transaction(async tx=>{
   const opts=await settings(tx);
   const rows=await tx.wikiContribution.findMany({where:{state:'SUBMITTED'},include:{authorParticipant:{select:{id:true,firstName:true,lastName:true,middleName:true}}},orderBy:[{submittedAt:'asc'},{id:'asc'}],skip,take:PAGE+1});
   return {enabled:opts.enabled,items:rows.slice(0,PAGE).map(row=>({...privateDto(row,false),author:row.authorParticipant?{name:name(row.authorParticipant),participantId:row.authorParticipant.id}:null})),hasMore:rows.length>PAGE};
  },{isolationLevel:'RepeatableRead'});
 }
 async decide(actor:Actor,id:string,input:WikiDecisionDto){
  admin(actor);
  const reason=input.reason?.trim()??'';
  if(reason.length>1000||/[\x00-\x1f\x7f]/.test(reason)||input.action!=='ACCEPT'&&!reason)throw new BadRequestException('Укажите понятный комментарий для автора.');
  return this.db.$transaction(async tx=>{
   await lockAdmin(tx,actor.sub);
   const row=await lockRow(tx,id);
   if(row.state!=='SUBMITTED'||row.revision!==input.revision)throw stale();
   const opts=await settings(tx,true);
   if(!opts.enabled)throw new ConflictException('База знаний отключена. Черновики и опубликованные версии сохранены.');
   const accepted=input.action==='ACCEPT';
   let publication:Prisma.WikiContributionUpdateInput={};
   if(accepted){
    if(input.sourcesChecked!==true)throw new BadRequestException('Подтвердите проверку источников.');
    const a=openAuthor(await author(tx,row.authorUserId,row.authorParticipantId,true),opts.version);
    if(!a)throw new ConflictException('Публичный профиль автора закрыт или недоступен. Верните статью автору.');
    const draft=normalizeWikiContribution(row.draft,await assets(tx,id),true);
    publication={withdrawn:false,published:draft as Prisma.InputJsonObject,publishedRevision:row.revision+1,publishedAt:row.publishedAt??new Date(),publishedReviewedAt:new Date(),publishedSearchKey:wikiDraftSearch(draft)};
   }
   const result=await tx.wikiContribution.update({where:{id},data:{...publication,revision:{increment:1},state:accepted?'PUBLISHED':input.action==='RETURN'?'RETURNED':'REJECTED',decisionReason:reason||null}});
   await audit(tx,actor.sub,id,'WIKI_'+input.action,result.revision,{reason,published:accepted});
   await tx.adminNotification.updateMany({where:{kind:'WIKI_REVIEW',sourceId:id,completedAt:null},data:{completedAt:new Date(),completedByUserId:actor.sub}});
   return privateDto(result,false);
  });
 }

 /** Separate, bounded published review list; direct moderation withdrawal must
   * not depend on a pending author revision or the site-wide feature switch. */
 async publishedQueue(actor:Actor,position?:string){
  admin(actor);const skip=page(position);
  const rows=await this.db.wikiContribution.findMany({where:{published:{not:Prisma.DbNull},withdrawn:false},
   select:{id:true,revision:true,published:true,publishedAt:true,state:true,authorParticipant:{select:{id:true,firstName:true,lastName:true,middleName:true}}},
   orderBy:[{publishedAt:'desc'},{id:'desc'}],skip,take:PAGE+1});
  return {items:rows.slice(0,PAGE).map(row=>({id:row.id,revision:row.revision,title:(row.published as unknown as WikiDraft|undefined)?.title??'Статья',
   publishedAt:row.publishedAt,state:row.state,author:row.authorParticipant?{name:name(row.authorParticipant),participantId:row.authorParticipant.id}:null})),hasMore:rows.length>PAGE};
 }
 /** Separate ADMIN-only exact approved snapshot, independent of author
  * visibility and feature switches. Never returns the working draft. */
 async publishedDetail(actor:Actor,id:string){
  admin(actor);checkedId(id);
  return this.db.$transaction(async tx=>{
   const current=await tx.user.findUnique({where:{id:actor.sub},select:{role:true,isActive:true,emailVerifiedAt:true}});
   if(current?.role!=='ADMIN'||!current.isActive||!current.emailVerifiedAt)throw missing();
   const row=await tx.wikiContribution.findUnique({where:{id},include:{authorParticipant:{select:{id:true,firstName:true,lastName:true,middleName:true}}}});
   if(!row?.published||!row.publishedRevision||!row.publishedAt||!row.publishedReviewedAt)throw missing();
   let draft:WikiDraft;
   try{draft=normalizeWikiContribution(row.published,await assets(tx,id),true)}catch{throw missing();}
   return {id:row.id,revision:row.revision,publishedRevision:row.publishedRevision,publishedAt:row.publishedAt,publishedReviewedAt:row.publishedReviewedAt,draft,withdrawn:row.withdrawn,
    author:row.authorParticipant?{name:name(row.authorParticipant),participantId:row.authorParticipant.id}:null};
  },{isolationLevel:'RepeatableRead'});
 }
 async withdraw(actor:Actor,id:string,input:WikiWithdrawDto){
  admin(actor);
  const reason=input.reason?.trim();
  if(!reason||reason.length>1000||/[\x00-\x1f\x7f]/.test(reason))throw new BadRequestException('Укажите причину снятия статьи.');
  return this.db.$transaction(async tx=>{
   await lockAdmin(tx,actor.sub);
   const row=await lockRow(tx,id);
   if(row.revision!==input.revision||!row.published||row.withdrawn)throw stale();
   // Keep the approved and working snapshots intact. An editor cannot silently
   // turn a withdrawal into a publication or destroy a pending revision.
   const result=await tx.wikiContribution.update({where:{id},data:{withdrawn:true,revision:{increment:1},
    ...(row.state==='PUBLISHED'?{state:'RETURNED' as const}:{}),decisionReason:reason}});
   await audit(tx,actor.sub,id,'WIKI_WITHDRAWN',result.revision,{reason,publishedRevision:row.publishedRevision??0});
   return privateDto(result,false);
  });
 }
 private async readPublic(tx:Db,id:string){
  checkedId(id);const opts=await settings(tx);if(!opts.enabled)return null;
  const row=await tx.wikiContribution.findUnique({where:{id}});
  if(!row?.published||row.withdrawn||!row.publishedAt||!row.publishedReviewedAt)return null;
  const a=openAuthor(await author(tx,row.authorUserId,row.authorParticipantId),opts.version);
  if(!a)return null;
  try{const draft=normalizeWikiContribution(row.published,await assets(tx,id),true);return {row,draft,a};}catch{return null;}
 }
 async detail(id:string){
  lane();
  return this.db.$transaction(async tx=>{
   const result=await this.readPublic(tx,id);if(!result)throw missing();
   return {...publicArticle(result.row,result.draft,result.a),articleFormat:2 as const,blocks:result.draft.blocks};
  },{isolationLevel:'RepeatableRead'});
 }
 async list(query:{page?:string;topic?:string;q?:string}){
  lane();const skip=page(query.page),q=query.q??'',topic=query.topic??'';
  if(typeof q!=='string'||typeof topic!=='string'||q.length>100||/[\x00-\x1f\x7f]/.test(q)||topic&&!wikiTopics.includes(topic as typeof wikiTopics[number]))throw new BadRequestException('Некорректный фильтр базы знаний.');
  return this.db.$transaction(async tx=>{
   const opts=await settings(tx);if(!opts.enabled||!opts.version)return {enabled:opts.enabled,items:[],hasMore:false};
   // Narrow bounded IDs from reviewed snapshots only. No draft/body enters a
   // catalogue response. Recheck exact JS publication policy per selected row.
   const document=opts.version.split('@')[1];
   const rows=await tx.$queryRaw<{id:string}[]>`
    SELECT w.id FROM "WikiContribution" w
    JOIN "User" u ON u.id=w."authorUserId" AND u."participantId"=w."authorParticipantId" AND u."isActive" AND u.role='PARTICIPANT'
    JOIN "Participant" p ON p.id=w."authorParticipantId" AND p."isPublic" AND p."publicationConsentAt" IS NOT NULL
    LEFT JOIN "ParticipantMergeRedirect" m ON m."sourceId"=p.id
    WHERE w.published IS NOT NULL AND NOT w.withdrawn AND w."publishedAt" IS NOT NULL AND w."publishedReviewedAt" IS NOT NULL
    AND m."sourceId" IS NULL AND COALESCE(p."publicationRestrictions",'') ~ ${PUBLICATION_BLANK_PATTERN}
    AND NOT (p."firstName" ~ ${PUBLICATION_BLANK_PATTERN})
    AND p."publicationConsent" @> '{"identity":true}'::jsonb AND p."publicationConsentVersion" ~ '^publication-v[^@]+@legal-document-photoProfileConsent-[A-Za-z0-9-]+$'
    AND split_part(p."publicationConsentVersion",'@',2)=${document}
    AND (${topic}='' OR w.published->>'topic'=${topic})
    AND (position(${wikiSearchKey(q)} IN w."publishedSearchKey")>0 OR
      position(${wikiSearchKey(q)} IN lower(translate(concat_ws(' ',p."lastName",p."firstName",p."middleName"),
       'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯё','абвгдеежзийклмнопрстуфхцчшщъыьэюяе')))>0)
    ORDER BY w."publishedAt" DESC,w.id DESC OFFSET ${skip} LIMIT ${PAGE+1}`;
   const selected=rows.slice(0,PAGE).map(row=>row.id);
   const full=await tx.wikiContribution.findMany({where:{id:{in:selected}},include:{
    authorUser:{select:{id:true,role:true,isActive:true,participantId:true,participant:{select:publicSelect}}},
    photos:{select:{id:true}},
   }});
   const byId=new Map(full.map(row=>[row.id,row]));
   const items=[];
   for(const id of selected){
    const row=byId.get(id),u=row?.authorUser;
    if(!row?.published||row.withdrawn||!row.publishedReviewedAt||!u?.isActive||u.role!=='PARTICIPANT'||!u.participant||
      u.participantId!==row.authorParticipantId||u.participant.mergeAsSource)continue;
    const a=openAuthor({userId:u.id,person:u.participant},opts.version);
    if(!a)continue;
    try{const draft=normalizeWikiContribution(row.published,new Set(row.photos.map(photo=>photo.id)),true);items.push(publicArticle(row,draft,a));}catch{/* invalid data stays private */}
   }
   return {enabled:true,items,hasMore:rows.length>PAGE};
  },{isolationLevel:'RepeatableRead'});
 }

 async upload(actor:Actor,id:string,file?:{buffer:Buffer;mimetype:string}){
  participant(actor);if(!file?.buffer?.length)throw new BadRequestException('Выберите фотографию.');
  return this.db.$transaction(async tx=>{
   await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'usd-wiki-author:'+actor.sub}))`;
   const row=await lockRow(tx,id);await this.writable(tx,row,actor);
   if(await tx.wikiContributionPhoto.count({where:{contributionId:id}})>=80)throw new ConflictException('Лимит загруженных фотографий для статьи достигнут.');
   if(await tx.wikiContributionPhoto.count({where:{contribution:{authorUserId:actor.sub},createdAt:{gte:new Date(Date.now()-86400000)}}})>=120)throw new HttpException('За сутки загружено 120 фото. Повторите позже.',429);
   const photoId=randomUUID(),contentType=file.mimetype.toLowerCase();
   await this.media.writeStudioPhoto(key(id,photoId),file.buffer,contentType);
   await tx.wikiContributionPhoto.create({data:{id:photoId,contributionId:id,contentType}});
   return {id:photoId};
  },{timeout:17000});
 }
 async photo(id:string,photoId:string,actor?:Actor,reviewScope:'submitted'|'published'='submitted'){
  lane();checkedId(id);checkedId(photoId);
  // A review is permission to see the immutable submitted document, not every
  // historical upload on the contribution. The author still owns private
  // upload history even when publication consent or the feature is disabled.
  const authorize=async(tx:Db)=>{
   const record=await tx.wikiContributionPhoto.findFirst({where:{id:photoId,contributionId:id}});
   if(!record)throw missing();
   let reviewRevision:number|null=null;
   if(actor){
    const current=await tx.user.findUnique({where:{id:actor.sub},select:{role:true,isActive:true,emailVerifiedAt:true}});
    if(!current?.isActive||!current.emailVerifiedAt||current.role!==actor.role)throw missing();
    const row=await tx.wikiContribution.findUnique({where:{id}});
    if(!row)throw missing();
    if(actor.role==='PARTICIPANT'){
     if(row.authorUserId!==actor.sub)throw missing();
    }else if(actor.role==='ADMIN'){
     const approved=reviewScope==='published';
     if(approved?(!row.published||!row.publishedRevision):row.state!=='SUBMITTED')throw missing();
     let draft:WikiDraft;
     try{draft=normalizeWikiContribution(approved?row.published:row.draft,await assets(tx,id),true);}catch{throw missing();}
     if(!wikiPhotoIds(draft).includes(photoId))throw missing();
     reviewRevision=approved?row.publishedRevision:row.revision;
    }else throw missing();
   }else{
    const article=await this.readPublic(tx,id);
    if(!article||!wikiPhotoIds(article.draft).includes(photoId))throw missing();
   }
   return {contentType:record.contentType,reviewRevision};
  };
  const initial=await this.db.$transaction(authorize,{isolationLevel:'RepeatableRead'});
  const body=await this.media.readStudioPhoto(key(id,photoId));
  // Object storage is outside the DB transaction. Review/ownership/public
  // access can change while it is being read, so require a fresh exact proof
  // before returning bytes (do not reuse an old review revision).
  const current=await this.db.$transaction(authorize,{isolationLevel:'RepeatableRead'});
  if(current.reviewRevision!==initial.reviewRevision||current.contentType!==initial.contentType)throw missing();
  return {contentType:current.contentType,body};
 }
}
