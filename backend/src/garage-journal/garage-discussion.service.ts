import {BadRequestException,ConflictException,ForbiddenException,HttpException,Injectable,NotFoundException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Prisma} from '../generated/prisma/client';
import {mayPublish} from '../participants/publication-consent';
import {PrismaService} from '../prisma/prisma.service';
import type {EditGarageCommentDto,GarageCommentDto,GarageReportDto,ResolveGarageReportDto} from './garage-discussion.dto';
import {canWriteArticleComment,requireArticleCommentProfile} from './comment-public-profile';
import {GarageJournalService} from './garage-journal.service';

type Actor=AuthenticatedRequest['user'];
type Db=Prisma.TransactionClient;

const pageSize=20;
const hour=3_600_000;
const publicCommentUser={isActive:true};
const visibleComment={state:'VISIBLE',user:publicCommentUser} as const;
// Legacy releases read only VISIBLE comment rows. A threaded message is
// separately published via its membership; a HIDDEN row alone is never public.
const visibleReplyBody={state:'HIDDEN',user:publicCommentUser} as const;
const visibleMember={hidden:false,comment:visibleReplyBody} as const;
const publicIdentity={firstName:true,isPublic:true,publicationConsent:true,publicationConsentAt:true,publicationConsentVersion:true,
 publicationRestrictions:true,mergeAsSource:{select:{targetId:true}}} as const;
const identityUser={select:{isActive:true,participant:{select:publicIdentity}}} as const;

function selectComment(actor?:Actor){
 return {
  id:true,body:true,userId:true,createdAt:true,updatedAt:true,version:true,user:identityUser,
  thread:{select:{replyTo:{select:{state:true,user:identityUser,thread:{select:{hidden:true}}}}}},
  _count:{select:{threadReplies:{where:visibleMember},reactions:{where:{user:publicCommentUser}}}},
  // Unauthenticated reads never select a participant's own vote.
  reactions:actor?{where:{userId:actor.sub},select:{commentId:true},take:1}:false,
 } as const;
}
type CommentRow=Prisma.GarageArticleCommentGetPayload<{select:ReturnType<typeof selectComment>}>;
function presentComment(comment:CommentRow,consentVersion:string,actor?:Actor){
 const name=(user:CommentRow['user'])=>{
  const person=user.participant;
  return person&&!person.mergeAsSource&&mayPublish(person,'identity',consentVersion)?person.firstName:'Участник USD';
 };
 const target=comment.thread?.replyTo;
 const targetVisible=target?.user.isActive&&(target.state==='VISIBLE'||(target.state==='HIDDEN'&&target.thread?.hidden===false));
 return {id:comment.id,body:comment.body,author:name(comment.user),createdAt:comment.createdAt,updatedAt:comment.updatedAt,
  likes:comment._count.reactions,replyCount:comment._count.threadReplies,
  ...(target&&targetVisible?{replyToAuthor:name(target.user)}:{}),
  ...(actor?{liked:!!comment.reactions?.length}:{}),
  ...(actor&&actor.sub===comment.userId?{mine:true,version:comment.version}:{})};
}
// A visible reply beneath a hidden or deactivated root must not be reachable by its own id.
function accessibleComment(entryId:string,id:string):Prisma.GarageArticleCommentWhereInput{
 return {id:key(id),entryId,OR:[visibleComment,{...visibleReplyBody,thread:{hidden:false,root:{entryId,...visibleComment}}}]};
}

function key(value:string){
 if(!/^[a-z0-9_-]{1,128}$/i.test(value))throw new NotFoundException('Запись недоступна');
 return value;
}
function pageAt(value?:string){
 if(value!==undefined&&!/^(?:0|[1-9]\d?)$/.test(value))throw new BadRequestException('Страница обсуждения недоступна');
 return Number(value??0);
}
function plain(value:unknown,max:number,required=true){
 if(value==null&&!required)return '';
 if(typeof value!=='string')throw new BadRequestException('Введите текст');
 const text=value.trim();
 if((!text&&required)||text.length>max||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(text))throw new BadRequestException('Проверьте длину и содержимое текста');
 return text;
}

@Injectable()
export class GarageDiscussionService{
 constructor(private readonly db:PrismaService,private readonly journal:GarageJournalService){}

 private requireAdmin(actor:Actor){
  if(actor.role!=='ADMIN')throw new ForbiddenException('Раздел доступен только администратору');
 }
 private async requireEnabled(){
  if(!await this.journal.enabled())throw new NotFoundException('Обсуждения недоступны');
 }
 private async lockActor(tx:Db,actor:Actor){
  const rows=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "User" WHERE id = ${actor.sub} AND "isActive" = TRUE FOR UPDATE`;
  if(!rows.length)throw new ForbiddenException('Обсуждения недоступны');
 }

 publicThread(carId:string,entryId:string,page?:string){
  return this.thread(carId,entryId,page);
 }

 memberThread(actor:Actor,carId:string,entryId:string,page?:string){
  return this.thread(carId,entryId,page,actor);
 }

 private async thread(carId:string,entryId:string,page?:string,actor?:Actor){
  const position=pageAt(page);
  return this.db.$transaction(async tx=>{
   const {consentVersion}=await this.journal.requirePublicStory(tx,carId,entryId);
   const [comments,likes,reaction,canComment]=await Promise.all([
    tx.garageArticleComment.findMany({where:{entryId,...visibleComment},select:selectComment(actor),
     orderBy:[{createdAt:'desc'},{id:'desc'}],skip:position*pageSize,take:pageSize+1}),
    tx.garageArticleReaction.count({where:{entryId,user:publicCommentUser}}),
    actor?tx.garageArticleReaction.findUnique({where:{entryId_userId:{entryId,userId:actor.sub}},select:{entryId:true}}):null,
    actor?canWriteArticleComment(tx,actor.sub,consentVersion):false,
   ]);
   const items=comments.slice(0,pageSize).map(comment=>presentComment(comment,consentVersion,actor));
   return {enabled:true,items,likes,...(actor?{liked:Boolean(reaction),canComment}:{}),hasMore:comments.length>pageSize&&position<99};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }

 publicReplies(carId:string,entryId:string,rootId:string,page?:string){
  return this.replies(carId,entryId,rootId,page);
 }

 memberReplies(actor:Actor,carId:string,entryId:string,rootId:string,page?:string){
  return this.replies(carId,entryId,rootId,page,actor);
 }

 private async replies(carId:string,entryId:string,rootId:string,page?:string,actor?:Actor){
  const position=pageAt(page);
  return this.db.$transaction(async tx=>{
   const {consentVersion}=await this.journal.requirePublicStory(tx,carId,entryId);
   if(!await tx.garageArticleComment.findFirst({where:{id:key(rootId),entryId,...visibleComment},select:{id:true}})){
    throw new NotFoundException('Обсуждение недоступно');
   }
   const rows=await tx.garageArticleComment.findMany({where:{entryId,...visibleReplyBody,thread:{rootId,hidden:false}},select:selectComment(actor),
    orderBy:[{createdAt:'asc'},{id:'asc'}],skip:position*pageSize,take:pageSize+1});
   return {enabled:true,items:rows.slice(0,pageSize).map(comment=>presentComment(comment,consentVersion,actor)),hasMore:rows.length>pageSize&&position<99};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }

 async setCommentReaction(actor:Actor,carId:string,entryId:string,id:string,liked:boolean){
  return this.db.$transaction(async tx=>{
   await this.journal.requirePublicStory(tx,carId,entryId);
   await this.lockActor(tx,actor);
   if(!await tx.garageArticleComment.findFirst({where:accessibleComment(entryId,id),select:{id:true}})){
    throw new NotFoundException('Комментарий недоступен');
   }
   const where={commentId:id,userId:actor.sub};
   if(liked)await tx.garageCommentReaction.createMany({data:[where],skipDuplicates:true});
   else await tx.garageCommentReaction.deleteMany({where});
   return {liked,likes:await tx.garageCommentReaction.count({where:{commentId:id,user:publicCommentUser}})};
  });
 }

 async setReaction(actor:Actor,carId:string,entryId:string,liked:boolean){
  return this.db.$transaction(async tx=>{
   await this.journal.requirePublicStory(tx,carId,entryId);
   const where={entryId,userId:actor.sub};
   if(liked)await tx.garageArticleReaction.createMany({data:[where],skipDuplicates:true});
   else await tx.garageArticleReaction.deleteMany({where});
   return {liked,likes:await tx.garageArticleReaction.count({where:{entryId,user:publicCommentUser}})};
  });
 }

 async createComment(actor:Actor,carId:string,entryId:string,input:GarageCommentDto){
  return this.db.$transaction(async tx=>{
   // Match the studio write lock order; an approved legal document may not
   // change between author eligibility and the comment INSERT.
   await tx.$queryRaw`SELECT id FROM "SiteSettings" WHERE id='default' FOR SHARE`;
   const {consentVersion}=await this.journal.requirePublicStory(tx,carId,entryId);
   await this.lockActor(tx,actor);
   await requireArticleCommentProfile(tx,actor.sub,consentVersion);
   const data={entryId,userId:actor.sub,requestKey:input.requestKey};
   const where={entryId_userId_requestKey:data};
   const replyToId=input.replyToId==null?null:key(input.replyToId);
   const existing=await tx.garageArticleComment.findUnique({where,select:{id:true,version:true,thread:{select:{replyToId:true}}}});
   if(existing){
    if((existing.thread?.replyToId??null)!==replyToId)throw new ConflictException('Этот комментарий уже отправлен в другое обсуждение.');
    return {id:existing.id,version:existing.version};
   }
   const body=plain(input.body,1200);
   let threadRootId:string|null=null;
   if(replyToId){
    const target=await tx.garageArticleComment.findFirst({where:accessibleComment(entryId,replyToId),select:{id:true,thread:{select:{rootId:true}}}});
    if(!target)throw new NotFoundException('Комментарий недоступен');
    threadRootId=target.thread?.rootId??target.id;
   }
   const recent=await tx.garageArticleComment.count({where:{userId:actor.sub,createdAt:{gte:new Date(Date.now()-hour)}}});
   if(recent>=8)throw new HttpException('За последний час уже отправлено 8 комментариев. Попробуйте позже.',429);
   const saved=await tx.garageArticleComment.create({data:{...data,body,state:threadRootId?'HIDDEN':'VISIBLE'},select:{id:true,version:true}});
   if(threadRootId)await tx.garageCommentThreadReply.create({data:{commentId:saved.id,rootId:threadRootId,replyToId}});
   return saved;
  });
 }

 async editComment(actor:Actor,carId:string,entryId:string,id:string,input:EditGarageCommentDto){
  return this.db.$transaction(async tx=>{
   await this.journal.requirePublicStory(tx,carId,entryId);
   const where={...accessibleComment(entryId,id),userId:actor.sub};
   const existing=await tx.garageArticleComment.findFirst({where,select:{version:true}});
   if(!existing)throw new NotFoundException('Комментарий недоступен');
   if(input.version!==existing.version)throw new ConflictException('Комментарий изменился. Обновите обсуждение.');
   const changed=await tx.garageArticleComment.updateMany({where:{...where,version:input.version},data:{
    ...(input.action==='REMOVE'?{state:'REMOVED',body:''}:{body:plain(input.body,1200)}),version:{increment:1},
   }});
   if(!changed.count)throw new ConflictException('Комментарий изменился. Обновите обсуждение.');
   return {id,version:input.version+1};
  });
 }

 async report(actor:Actor,carId:string,entryId:string,input:GarageReportDto){
  return this.db.$transaction(async tx=>{
   await this.journal.requirePublicStory(tx,carId,entryId);
   await this.lockActor(tx,actor);
   const commentId=input.commentId?key(input.commentId):null;
   const reply=commentId?await tx.garageCommentThreadReply.findFirst({where:{commentId,comment:{entryId}},select:{commentId:true}}):null;
   const targetKey=commentId?'comment:'+commentId:'article';
   const identity={entryId,userId:actor.sub,targetKey};
   const existing=reply&&commentId?
    await tx.garageCommentReplyReport.findUnique({where:{commentId_userId:{commentId,userId:actor.sub}},select:{id:true}}):
    await tx.garageArticleReport.findUnique({where:{entryId_userId_targetKey:identity},select:{id:true}});
   if(existing)return {received:true};
   if(commentId&&!await tx.garageArticleComment.findFirst({where:accessibleComment(entryId,commentId),select:{id:true}})){
    throw new NotFoundException('Комментарий недоступен');
   }
   const where={userId:actor.sub,createdAt:{gte:new Date(Date.now()-24*hour)}};
   const [legacyCount,replyCount]=await Promise.all([tx.garageArticleReport.count({where}),tx.garageCommentReplyReport.count({where})]);
   if(legacyCount+replyCount>=10)throw new HttpException('За последние сутки уже отправлено 10 жалоб. Попробуйте позже.',429);
   const fields={reason:input.reason,note:plain(input.note,600,false)};
   if(reply&&commentId)await tx.garageCommentReplyReport.create({data:{...fields,commentId,userId:actor.sub},select:{id:true}});
   else await tx.garageArticleReport.create({data:{...identity,...fields,commentId},select:{id:true}});
   return {received:true};
  });
 }

 async moderation(actor:Actor,page?:string){
  this.requireAdmin(actor);await this.requireEnabled();
  const position=pageAt(page);
  return this.db.$transaction(async tx=>{
   const keys=await tx.$queryRaw<{id:string;reply:boolean}[]>`
    SELECT id, reply FROM (
     SELECT id, "createdAt", false AS reply FROM "GarageArticleReport" WHERE state = 'OPEN'
     UNION ALL
     SELECT id, "createdAt", true AS reply FROM "GarageCommentReplyReport" WHERE state = 'OPEN'
    ) complaints ORDER BY "createdAt", id, reply OFFSET ${position*pageSize} LIMIT ${pageSize+1}
   `;
   const picked=keys.slice(0,pageSize);
   const entry={select:{id:true,title:true,status:true,version:true,car:{select:{id:true,brand:true,model:true}}}} as const;
   const summary={id:true,reason:true,note:true,createdAt:true,commentId:true} as const;
   const [legacy,replies]=await Promise.all([
    tx.garageArticleReport.findMany({where:{id:{in:picked.filter(k=>!k.reply).map(k=>k.id)}},
     select:{...summary,entry,comment:{select:{body:true,state:true}}}}),
    tx.garageCommentReplyReport.findMany({where:{id:{in:picked.filter(k=>k.reply).map(k=>k.id)}},
     select:{...summary,reply:{select:{hidden:true,comment:{select:{body:true,state:true,entry}}}}}}),
   ]);
   const itemsById=new Map<string,Omit<(typeof legacy)[number],'reason'>&{reason:string}>(legacy.map(item=>[item.id,item]));
   for(const {reply,...item} of replies){
    const id='reply-'+item.id;
    itemsById.set(id,{...item,id,entry:reply.comment.entry,
     comment:{body:reply.comment.body,state:!reply.hidden&&reply.comment.state==='HIDDEN'?'VISIBLE':reply.comment.state}});
   }
   const items=picked.flatMap(k=>{const item=itemsById.get(k.reply?'reply-'+k.id:k.id);return item?[item]:[]});
   return {enabled:true,items,hasMore:keys.length>pageSize&&position<99};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }

 async resolve(actor:Actor,id:string,input:ResolveGarageReportDto){
  this.requireAdmin(actor);await this.requireEnabled();
  const note=plain(input.note,600);
  if(id.startsWith('reply-'))return this.resolveReply(actor,key(id.slice(6)),input,note);
  return this.db.$transaction(async tx=>{
   const report=await tx.garageArticleReport.findFirst({where:{id:key(id),state:'OPEN'},select:{
    id:true,commentId:true,entryId:true,entry:{select:{status:true,version:true}},
   }});
   if(!report)throw new NotFoundException('Жалоба уже закрыта или недоступна');
   const claim=await tx.garageArticleReport.updateMany({where:{id,state:'OPEN'},data:{state:'CLOSED',decision:input.action,resolvedAt:new Date()}});
   if(!claim.count)throw new ConflictException('Жалоба уже обработана');
   if(input.action==='HIDE'){
    if(report.commentId)await tx.garageArticleComment.updateMany({where:{id:report.commentId,entryId:report.entryId,state:'VISIBLE'},
     data:{state:'HIDDEN',version:{increment:1}}});
    else if(report.entry.status==='PUBLISHED')await this.journal.hideArticle(tx,actor,report.entryId,{action:'HIDE',version:report.entry.version,reason:note});
   }
   await tx.auditLog.create({data:{userId:actor.sub,entity:'GarageArticleReport',entityId:id,action:'GARAGE_REPORT_'+input.action,
    metadata:{entryId:report.entryId,commentId:report.commentId,note}}});
   return {resolved:true};
  });
 }

 private async resolveReply(actor:Actor,id:string,input:ResolveGarageReportDto,note:string){
  return this.db.$transaction(async tx=>{
   const report=await tx.garageCommentReplyReport.findFirst({where:{id,state:'OPEN'},select:{
    commentId:true,reply:{select:{comment:{select:{entryId:true}}}},
   }});
   if(!report)throw new NotFoundException('Жалоба уже закрыта или недоступна');
   const claim=await tx.garageCommentReplyReport.updateMany({where:{id,state:'OPEN'},data:{state:'CLOSED',decision:input.action,resolvedAt:new Date()}});
   if(!claim.count)throw new ConflictException('Жалоба уже обработана');
   if(input.action==='HIDE')await tx.garageCommentThreadReply.updateMany({where:{commentId:report.commentId},data:{hidden:true}});
   await tx.auditLog.create({data:{userId:actor.sub,entity:'GarageCommentReplyReport',entityId:id,action:'GARAGE_REPORT_'+input.action,
    metadata:{entryId:report.reply.comment.entryId,commentId:report.commentId,note}}});
   return {resolved:true};
  });
 }
}
