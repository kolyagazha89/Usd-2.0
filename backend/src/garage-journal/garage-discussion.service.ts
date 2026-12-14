import {BadRequestException,ConflictException,ForbiddenException,HttpException,Injectable,NotFoundException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Prisma} from '../generated/prisma/client';
import {mayPublish} from '../participants/publication-consent';
import {PrismaService} from '../prisma/prisma.service';
import type {EditGarageCommentDto,GarageCommentDto,GarageReportDto,ResolveGarageReportDto} from './garage-discussion.dto';
import {GarageJournalService} from './garage-journal.service';

type Actor=AuthenticatedRequest['user'];
type Db=Prisma.TransactionClient;

const pageSize=20;
const hour=3_600_000;
const publicCommentUser={isActive:true};
const selectComment={
 id:true,body:true,userId:true,createdAt:true,updatedAt:true,version:true,
 user:{select:{participant:{select:{
  firstName:true,isPublic:true,publicationConsent:true,publicationConsentAt:true,publicationConsentVersion:true,
  publicationRestrictions:true,mergeAsSource:{select:{targetId:true}},
 }}}},
} as const;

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
   const [comments,likes,reaction]=await Promise.all([
    tx.garageArticleComment.findMany({where:{entryId,state:'VISIBLE',user:publicCommentUser},select:selectComment,
     orderBy:[{createdAt:'desc'},{id:'desc'}],skip:position*pageSize,take:pageSize+1}),
    tx.garageArticleReaction.count({where:{entryId,user:publicCommentUser}}),
    actor?tx.garageArticleReaction.findUnique({where:{entryId_userId:{entryId,userId:actor.sub}},select:{entryId:true}}):null,
   ]);
   const items=comments.slice(0,pageSize).map(comment=>{
    const person=comment.user.participant;
    const author=person&&!person.mergeAsSource&&mayPublish(person,'identity',consentVersion)?person.firstName:'Участник USD';
    return {id:comment.id,body:comment.body,author,createdAt:comment.createdAt,updatedAt:comment.updatedAt,
     ...(actor&&actor.sub===comment.userId?{mine:true,version:comment.version}:{})};
   });
   return {enabled:true,items,likes,...(actor?{liked:Boolean(reaction)}:{}),hasMore:comments.length>pageSize&&position<99};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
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
   await this.journal.requirePublicStory(tx,carId,entryId);
   await this.lockActor(tx,actor);
   const data={entryId,userId:actor.sub,requestKey:input.requestKey};
   const where={entryId_userId_requestKey:data};
   const existing=await tx.garageArticleComment.findUnique({where,select:{id:true,version:true}});
   if(existing)return existing;
   const body=plain(input.body,1200);
   const recent=await tx.garageArticleComment.count({where:{userId:actor.sub,createdAt:{gte:new Date(Date.now()-hour)}}});
   if(recent>=8)throw new HttpException('За последний час уже отправлено 8 комментариев. Попробуйте позже.',429);
   return tx.garageArticleComment.create({data:{...data,body},select:{id:true,version:true}});
  });
 }

 async editComment(actor:Actor,carId:string,entryId:string,id:string,input:EditGarageCommentDto){
  return this.db.$transaction(async tx=>{
   await this.journal.requirePublicStory(tx,carId,entryId);
   const where={id:key(id),entryId,userId:actor.sub,state:'VISIBLE'} as const;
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
   const targetKey=commentId?'comment:'+commentId:'article';
   const identity={entryId,userId:actor.sub,targetKey};
   const existing=await tx.garageArticleReport.findUnique({where:{entryId_userId_targetKey:identity},select:{id:true}});
   if(existing)return {received:true};
   if(commentId&&!await tx.garageArticleComment.findFirst({where:{id:commentId,entryId,state:'VISIBLE',user:publicCommentUser},select:{id:true}})){
    throw new NotFoundException('Комментарий недоступен');
   }
   const recent=await tx.garageArticleReport.count({where:{userId:actor.sub,createdAt:{gte:new Date(Date.now()-24*hour)}}});
   if(recent>=10)throw new HttpException('За последние сутки уже отправлено 10 жалоб. Попробуйте позже.',429);
   await tx.garageArticleReport.create({data:{...identity,commentId,reason:input.reason,note:plain(input.note,600,false)},select:{id:true}});
   return {received:true};
  });
 }

 async moderation(actor:Actor,page?:string){
  this.requireAdmin(actor);await this.requireEnabled();
  const position=pageAt(page);
  const items=await this.db.garageArticleReport.findMany({where:{state:'OPEN'},select:{
   id:true,reason:true,note:true,createdAt:true,commentId:true,entry:{select:{id:true,title:true,status:true,version:true,
    car:{select:{id:true,brand:true,model:true}}}},comment:{select:{body:true,state:true}},
  },orderBy:[{createdAt:'asc'},{id:'asc'}],skip:position*pageSize,take:pageSize+1});
  return {enabled:true,items:items.slice(0,pageSize),hasMore:items.length>pageSize&&position<99};
 }

 async resolve(actor:Actor,id:string,input:ResolveGarageReportDto){
  this.requireAdmin(actor);await this.requireEnabled();
  const note=plain(input.note,600);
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
}
