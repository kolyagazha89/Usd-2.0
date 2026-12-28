import {createHash} from 'node:crypto';
import {BadRequestException,ConflictException,ForbiddenException,HttpException,Injectable,NotFoundException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Prisma} from '../generated/prisma/client';
import type {EditGarageCommentDto,GarageCommentDto,GarageReportDto,ResolveGarageReportDto} from '../garage-journal/garage-discussion.dto';
import {canWriteArticleComment,requireArticleCommentProfile,publicCommentUserWhere} from '../garage-journal/comment-public-profile';
import {mayPublish} from '../participants/publication-consent';
import {PrismaService} from '../prisma/prisma.service';
import {publicWorkScope,moderationWork,discussionPage,discussionText} from './studio-discussion-policy';
import {lockStudioForPublicWrite,sourceStudioRows} from './studio-source';
import {lockCanonicalPortfolio,readCanonicalWork} from './studio-portfolio-repository';
import {activePublicPortfolio,canonicalListedWork,studioMetadataOnly} from './studio-public-portfolio';
import {publicPartner} from './studio-placement';
import {featureEnabled,featureControlsFromNavigation} from './feature-controls';
import {publicationVersion} from '../participants/publication-consent';
import {lockStudioPublicOwner,studioHasPublicOwner} from './studio-public-owner';

type Actor=AuthenticatedRequest['user'];
type Db=Prisma.TransactionClient;
const limit=20,hour=3_600_000;
const visible=(user:Prisma.UserWhereInput)=>({state:'VISIBLE',user} as const);
const liveRoot=(user:Prisma.UserWhereInput)=>({...visible(user),isReply:false,rootId:null} as const);
const publicUser={select:{isActive:true,participant:{select:{id:true,firstName:true,isPublic:true,publicationConsent:true,publicationConsentAt:true,
 publicationConsentVersion:true,publicationRestrictions:true,mergeAsSource:{select:{targetId:true}}}}}} as const;
const unavailable=()=>new NotFoundException('Комментарий недоступен');
const canonicalUnavailable=()=>new NotFoundException('Работа недоступна');
const routeId=/^[a-zA-Z0-9_-]{1,128}$/;
const available=(topic:string,id:string,user:Prisma.UserWhereInput):Prisma.StudioWorkCommentWhereInput=>({id,topic,...visible(user),OR:[{rootId:null,isReply:false},{isReply:true,root:{topic,...liveRoot(user)}}]});
function fields(user:Prisma.UserWhereInput,actor?:Actor){
 return {id:true,body:true,userId:true,createdAt:true,updatedAt:true,version:true,user:publicUser,target:{select:{state:true,user:publicUser}},
  _count:{select:{replies:{where:visible(user)},reactions:{where:{user}}}},
  reactions:actor?{where:{userId:actor.sub,user},select:{commentId:true},take:1}:false} as const;
}
type Row=Prisma.StudioWorkCommentGetPayload<{select:ReturnType<typeof fields>}>;
const author=(user:Row['user'],consent:string|null)=>user.isActive&&user.participant?.firstName?.trim()&&!user.participant.mergeAsSource&&mayPublish(user.participant,'identity',consent)?user.participant.firstName:null;
function dto(row:Row,consent:string|null,actor?:Actor){
 const name=author(row.user,consent);if(!name)return null;
 const targetName=row.target?.state==='VISIBLE'?author(row.target.user,consent):null;
 return {id:row.id,body:row.body,author:name,authorParticipantId:row.user.participant!.id,createdAt:row.createdAt,updatedAt:row.updatedAt,
  likes:row._count.reactions,replyCount:row._count.replies,
  ...(targetName?{replyToAuthor:targetName}:{}),
  ...(actor?{liked:!!row.reactions?.length}:{}),...(actor?.sub===row.userId?{mine:true,version:row.version}:{})};
}

@Injectable()
export class StudioDiscussionService{
 constructor(private readonly db:PrismaService){}
 private async scope(tx:Db,studioId:string,workId:string,writer?:Actor){
  const write=!!writer;
  const partners=write?await lockStudioForPublicWrite(tx,studioId):await sourceStudioRows(tx,studioId);
  const settings=await tx.siteSettings.findUnique({where:{id:'default'},select:{navigation:true,legal:true}});
  if(!(writer?await lockStudioPublicOwner(tx,studioId,writer.sub,publicationVersion(settings?.legal)):await studioHasPublicOwner(tx,studioId,publicationVersion(settings?.legal))))throw canonicalUnavailable();
  // For an active portfolio, the frozen JSON cannot authorize a reaction,
  // even when an archived work still appears in that historical snapshot.
  const canonical=await activePublicPortfolio(tx,studioId);
  if(!canonical)return publicWorkScope(settings?{...settings,partners}:null,studioId,workId);
  if(!routeId.test(studioId)||!routeId.test(workId)||!featureEnabled('usdPro',featureControlsFromNavigation(settings?.navigation))
   ||partners.length!==1||!publicPartner(studioMetadataOnly(partners[0]),true)?.studioProfile)throw canonicalUnavailable();
  if(write&&!await lockCanonicalPortfolio(tx,studioId))throw canonicalUnavailable();
  const entry=await readCanonicalWork(tx,studioId,workId),work=canonicalListedWork(entry);
  if(!entry||!work||work.id!==workId)throw canonicalUnavailable();
  return {topic:studioId+':'+entry.id,consent:publicationVersion(settings?.legal)};
 }
 private async member(tx:Db,actor:Actor){
  if(!(await tx.$queryRaw<{id:string}[]>`SELECT id FROM "User" WHERE id=${actor.sub} AND "isActive"=true FOR UPDATE`).length)throw new ForbiddenException();
 }
 private admin(actor:Actor){
  if(actor.role!=='ADMIN'||process.env.USD_VENUE_LAN_MODE==='true')throw new ForbiddenException();
 }
 async read(studioId:string,workId:string,page?:string,actor?:Actor,rootId?:string){
  const at=discussionPage(page);
  return this.db.$transaction(async tx=>{
   const {topic,consent}=await this.scope(tx,studioId,workId);
   const eligibleUser=await publicCommentUserWhere(tx,consent);
   if(rootId&&!await tx.studioWorkComment.findFirst({where:{id:rootId,topic,...liveRoot(eligibleUser)},select:{id:true}}))throw unavailable();
   const order=rootId?'asc':'desc';
   const [rows,likes,vote,canComment]=await Promise.all([
    tx.studioWorkComment.findMany({where:{topic,isReply:!!rootId,rootId:rootId??null,...visible(eligibleUser)},orderBy:[{createdAt:order},{id:order}],
     skip:at*limit,take:limit+1,select:fields(eligibleUser,actor)}),
    !rootId?tx.studioWorkReaction.count({where:{topic,user:eligibleUser}}):undefined,
    !rootId&&actor?tx.studioWorkReaction.findUnique({where:{topic_userId:{topic,userId:actor.sub}},select:{topic:true}}):null,
    !rootId&&actor?canWriteArticleComment(tx,actor.sub,consent):false]);
   return {enabled:true,items:rows.slice(0,limit).map(row=>dto(row,consent,actor)).filter(row=>row!==null),hasMore:at<99&&rows.length>limit,
    ...(!rootId?{likes,...(actor?{liked:Boolean(vote&&canComment),canComment}:{})}:{})};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
 async reaction(actor:Actor,studioId:string,workId:string,liked:boolean,commentId?:string){
  return this.db.$transaction(async tx=>{
   const {topic,consent}=await this.scope(tx,studioId,workId,actor);await this.member(tx,actor);
   if(liked)await requireArticleCommentProfile(tx,actor.sub,consent);
   const eligibleUser=await publicCommentUserWhere(tx,consent);
   if(commentId){
    if(!await tx.studioWorkComment.findFirst({where:available(topic,commentId,eligibleUser),select:{id:true}}))throw unavailable();
    const where={commentId,userId:actor.sub};
    if(liked)await tx.studioCommentReaction.createMany({data:[where],skipDuplicates:true});
    else await tx.studioCommentReaction.deleteMany({where});
    return {liked,likes:await tx.studioCommentReaction.count({where:{commentId,user:eligibleUser}})};
   }
   const where={topic,userId:actor.sub};
   if(liked)await tx.studioWorkReaction.createMany({data:[where],skipDuplicates:true});
   else await tx.studioWorkReaction.deleteMany({where});
   return {liked,likes:await tx.studioWorkReaction.count({where:{topic,user:eligibleUser}})};
  });
 }
 async add(actor:Actor,studioId:string,workId:string,input:GarageCommentDto){
  return this.db.$transaction(async tx=>{
   const {topic,consent}=await this.scope(tx,studioId,workId,actor);await this.member(tx,actor);
   await requireArticleCommentProfile(tx,actor.sub,consent);
   const eligibleUser=await publicCommentUserWhere(tx,consent);
   const targetId=input.replyToId??null,body=discussionText(input.body,1200);
   // body is the validated, trimmed text used for the initial INSERT. Neither
   // later author edits nor ON DELETE SET NULL may change the original intent.
   const requestIntent=createHash('sha256').update(JSON.stringify([1,targetId,body])).digest('hex');
   const identity={topic,userId:actor.sub,requestKey:input.requestKey};
   const existing=await tx.studioWorkComment.findUnique({where:{topic_userId_requestKey:identity},select:{id:true,version:true,requestIntent:true}});
   if(existing){
    if(!await tx.studioWorkComment.findFirst({where:available(topic,existing.id,eligibleUser),select:{id:true}}))throw unavailable();
    if(existing.requestIntent!==requestIntent)throw new ConflictException('Этот ключ уже использован для другого комментария.');
    return {id:existing.id,version:existing.version};
   }
   const target=targetId?await tx.studioWorkComment.findFirst({where:available(topic,targetId,eligibleUser),select:{id:true,rootId:true}}):null;
   if(targetId&&!target)throw unavailable();
   if(await tx.studioWorkComment.count({where:{userId:actor.sub,createdAt:{gte:new Date(Date.now()-hour)}}})>=8)
    throw new HttpException('За последний час уже отправлено 8 комментариев. Попробуйте позже.',429);
   return tx.studioWorkComment.create({data:{...identity,body,requestIntent,isReply:!!target,rootId:target?.rootId??target?.id??null,targetId},select:{id:true,version:true}});
  });
 }
 async edit(actor:Actor,studioId:string,workId:string,id:string,input:EditGarageCommentDto){
  return this.db.$transaction(async tx=>{
   const {topic,consent}=await this.scope(tx,studioId,workId,actor);await this.member(tx,actor);
   await requireArticleCommentProfile(tx,actor.sub,consent);
   const eligibleUser=await publicCommentUserWhere(tx,consent);
   const where={...available(topic,id,eligibleUser),userId:actor.sub};
   if(!await tx.studioWorkComment.findFirst({where,select:{id:true}}))throw unavailable();
   const res=await tx.studioWorkComment.updateMany({where:{...where,version:input.version},data:{
    ...(input.action==='REMOVE'?{body:'',state:'REMOVED'}:{body:discussionText(input.body,1200)}),version:{increment:1}}});
   if(!res.count)throw new ConflictException('Комментарий изменился. Обновите обсуждение.');
   return {id,version:input.version+1};
  });
 }
 async report(actor:Actor,studioId:string,workId:string,input:GarageReportDto){
  const commentId=input.commentId;
  if(!commentId)throw new BadRequestException('Выберите комментарий');
  return this.db.$transaction(async tx=>{
   const {topic,consent}=await this.scope(tx,studioId,workId,actor);await this.member(tx,actor);
   const eligibleUser=await publicCommentUserWhere(tx,consent);
   if(!await tx.studioWorkComment.findFirst({where:available(topic,commentId,eligibleUser),select:{id:true}}))throw unavailable();
   const where={commentId,userId:actor.sub};
   if(await tx.studioCommentReport.findUnique({where:{commentId_userId:where},select:{id:true}}))return {received:true};
   if(await tx.studioCommentReport.count({where:{userId:actor.sub,createdAt:{gte:new Date(Date.now()-24*hour)}}})>=10)
    throw new HttpException('Лимит жалоб на сегодня исчерпан',429);
   await tx.studioCommentReport.create({data:{...where,reason:input.reason,note:discussionText(input.note,600,true)}});
   return {received:true};
  });
 }
 async moderation(actor:Actor,page?:string){
  this.admin(actor);const at=discussionPage(page);
  return this.db.$transaction(async tx=>{
   const [rows,settings]=await Promise.all([
    tx.studioCommentReport.findMany({where:{state:'OPEN'},skip:at*limit,take:limit+1,orderBy:[{createdAt:'asc'},{id:'asc'}],
     select:{id:true,reason:true,note:true,createdAt:true,comment:{select:{body:true,state:true,topic:true}}}}),
    tx.siteSettings.findUnique({where:{id:'default'},select:{navigation:true,legal:true}})]);
   const studios=new Map<string,Prisma.JsonValue[]>(),workByTopic=new Map<string,ReturnType<typeof moderationWork>>();
   for(const {comment:{topic}} of rows.slice(0,limit)){
    if(workByTopic.has(topic))continue;
    const split=topic.lastIndexOf(':'),id=split>0?topic.slice(0,split):'';
    if(id&&!studios.has(id))studios.set(id,await studioHasPublicOwner(tx,id,publicationVersion(settings?.legal))?await sourceStudioRows(tx,id):[]);
    const partners=studios.get(id)??[];
    if(id&&await activePublicPortfolio(tx,id)){
     const row=partners.length===1?studioMetadataOnly(partners[0]):null;
     const visible=row&&featureEnabled('usdPro',featureControlsFromNavigation(settings?.navigation))&&publicPartner(row,true)?.studioProfile;
     const entry=visible?await readCanonicalWork(tx,id,topic.slice(split+1)):null,work=canonicalListedWork(entry);
     workByTopic.set(topic,row&&entry&&entry.id===topic.slice(split+1)&&work?{
      studio:typeof row.name==='string'?row.name:'Студия',title:work.title,
      href:'/usd-pro/'+encodeURIComponent(id)+'/works/'+encodeURIComponent(work.id),
     }:null);
    }else workByTopic.set(topic,moderationWork(settings?{...settings,partners}:null,topic));
   }
   return {enabled:true,items:rows.slice(0,limit).map(({comment:{topic,...comment},...report})=>({...report,comment,work:workByTopic.get(topic)??null})),
    hasMore:at<99&&rows.length>limit};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
 async resolve(actor:Actor,id:string,input:ResolveGarageReportDto){
  this.admin(actor);const note=discussionText(input.note,600);
  return this.db.$transaction(async tx=>{
   const report=await tx.studioCommentReport.findUnique({where:{id},select:{commentId:true}});
   if(!report)throw unavailable();
   if(!(await tx.studioCommentReport.updateMany({where:{id,state:'OPEN'},data:{state:'CLOSED',decision:input.action,resolvedAt:new Date()}})).count)
    throw new ConflictException('Жалоба уже обработана');
   if(input.action==='HIDE')await tx.studioWorkComment.updateMany({where:{id:report.commentId,state:'VISIBLE'},data:{state:'HIDDEN',version:{increment:1}}});
   await tx.auditLog.create({data:{userId:actor.sub,entity:'StudioCommentReport',entityId:id,action:'STUDIO_COMMENT_'+input.action,metadata:{commentId:report.commentId,note}}});
   return {resolved:true};
  });
 }
}
