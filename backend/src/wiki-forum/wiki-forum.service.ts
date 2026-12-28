import {BadRequestException,ConflictException,ForbiddenException,HttpException,Injectable,NotFoundException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Prisma} from '../generated/prisma/client';
import type {WikiForumThread,WikiForumPost} from '../generated/prisma/client';
import {WikiContributionService} from '../wiki-contributions/wiki-contributions.service';
import {PrismaService} from '../prisma/prisma.service';
import {requireArticleCommentProfile} from '../garage-journal/comment-public-profile';
import type {ForumBestDto,ForumCategoryDto,ForumCreatePostDto,ForumCreateThreadDto,ForumEditPostDto,ForumEditThreadDto,ForumModerateDto,ForumPromoteDto,ForumReportDto,ForumReportResolveDto} from './wiki-forum.dto';
import {forumDigest,forumDocument,forumFilters,forumId,forumPage,forumScope,forumSlug,forumTags,forumText,FORUM_PAGE_SIZE,publicForumAuthor,type ForumScope} from './wiki-forum-policy';

type Actor=AuthenticatedRequest['user'];
type Db=Prisma.TransactionClient;
type ThreadPublic={id:string;title:string;excerpt:string;document?:unknown;tags:string[];category:string;categoryTitle:string;participantId:string;author:string;createdAt:Date;updatedAt:Date;activityAt:Date;answers:number;bestPostId:string|null;locked:boolean;owner:string;version:number};
type PostPublic={id:string;document:unknown;participantId:string;author:string;createdAt:Date;updatedAt:Date;replyToId:string|null;replyToAuthor:string|null;owner:string;version:number};
const missing=()=>new NotFoundException('Тема или сообщение недоступны');
const forbidden=()=>new ForbiddenException('Для публикации откройте публичный профиль участника USD.');
const stale=()=>new ConflictException('Запись уже изменилась. Обновите страницу.');
const retryUnavailable=(kind:'thread'|'post')=>new ConflictException(kind==='thread'?'Тема уже была создана, но сейчас недоступна. Повторный запрос не создаст новую тему.':'Ответ уже был сохранён, но сейчас недоступен. Повторный запрос не создаст новое сообщение.');
// Keep Russian Ё/Е and case folding consistent even in a C-locale PG fixture;
// NFKC on both sides also aligns composed/compatibility characters.
const forumSearchSql=(value:Prisma.Sql)=>Prisma.sql`lower(translate(normalize(${value},NFKC),'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯё','абвгдеежзийклмнопрстуфхцчшщъыьэюяе'))`;
const adminAuthorSelect={id:true,firstName:true,lastName:true,middleName:true} satisfies Prisma.ParticipantSelect;
const adminAuthor=(person:{id:string;firstName:string;lastName:string;middleName:string|null}|null)=>person?{participantId:person.id,name:[person.lastName,person.firstName,person.middleName].map(s=>s?.trim()).filter(Boolean).join(' ')||'Участник без имени'}:null;
function adminAuthored<T extends {authorParticipant:{id:string;firstName:string;lastName:string;middleName:string|null}|null}>(row:T){const {authorParticipant,...visible}=row;return {...visible,author:adminAuthor(authorParticipant)};}

const visibleThread=(scope:ForumScope)=>Prisma.sql`t.state='VISIBLE' AND c."isActive"=true AND ${publicForumAuthor(Prisma.sql`t."authorUserId"`,Prisma.sql`t."authorParticipantId"`,scope)}`;
const visiblePost=(scope:ForumScope)=>Prisma.sql`p.state='VISIBLE' AND ${publicForumAuthor(Prisma.sql`p."authorUserId"`,Prisma.sql`p."authorParticipantId"`,scope)}`;
const visibleBest=(scope:ForumScope)=>Prisma.sql`bp.state='VISIBLE' AND ${publicForumAuthor(Prisma.sql`bp."authorUserId"`,Prisma.sql`bp."authorParticipantId"`,scope)}`;
const threadStats=(scope:ForumScope)=>Prisma.sql`
 LEFT JOIN LATERAL (
  SELECT COUNT(*)::int AS answers, MAX(p."createdAt") AS last FROM "WikiForumPost" p
  WHERE p."threadId"=t.id AND ${visiblePost(scope)}
 ) stats ON true
 LEFT JOIN "WikiForumBestAnswer" b ON b."threadId"=t.id
 LEFT JOIN "WikiForumPost" bp ON bp.id=b."postId" AND bp."threadId"=t.id AND ${visibleBest(scope)}
`;
const threadColumns=Prisma.sql`t.id,t.title,LEFT(t."plainText",280) AS excerpt,t.tags,c.slug AS category,c.title AS "categoryTitle",
  ap.id AS "participantId",concat_ws(' ',ap."firstName",ap."lastName") AS author,t."createdAt",t."updatedAt",
  GREATEST(COALESCE(stats.last,t."createdAt"),t."createdAt") AS "activityAt",stats.answers,
  bp.id AS "bestPostId",t.locked,t."authorUserId" AS owner,t.version`;
function showThread(row:ThreadPublic,actor?:Actor){
 const {owner,version,...publicRow}=row;
 return {...publicRow,...(actor?.sub===owner?{mine:true,version}:{}),...(actor?.role==='ADMIN'?{moderateVersion:version}:{})};
}
function showPost(row:PostPublic,actor?:Actor,canChooseBest=false){
 const {owner,version,...publicRow}=row;
 return {...publicRow,...(actor?.sub===owner?{mine:true,version}:{}),...(actor?.role==='ADMIN'?{moderateVersion:version}:{}),...(canChooseBest?{answerVersion:version}:{})};
}

@Injectable()
export class WikiForumService{
 constructor(private readonly db:PrismaService,private readonly wiki:WikiContributionService){}
 private async settings(tx:Db,locked=false,requirePublished=true){
  if(process.env.USD_VENUE_LAN_MODE==='true')throw missing();
  if(locked)await tx.$queryRaw`SELECT id FROM "SiteSettings" WHERE id='default' FOR SHARE`;
  return forumScope(await tx.siteSettings.findUnique({where:{id:'default'},select:{navigation:true,legal:true}}),requirePublished);
 }
 private async lockActor(tx:Db,actor:Actor,admin=false){
  const [user]=await tx.$queryRaw<{id:string;role:string;participantId:string|null}[]>`SELECT id, role::text, "participantId" FROM "User" WHERE id=${actor.sub} AND "isActive"=true FOR NO KEY UPDATE`;
  if(!user||admin&&(actor.role!=='ADMIN'||user.role!=='ADMIN'))throw new ForbiddenException('Недостаточно прав для действия');
  return user;
 }
 private async requireWrite(tx:Db,actor:Actor,scope:ForumScope){
  const user=await this.lockActor(tx,actor);
  await requireArticleCommentProfile(tx,actor.sub,scope.version);
  if(!user.participantId||!await this.canWrite(tx,actor.sub,scope))throw forbidden();
  return user.participantId;
 }
 private async canWrite(tx:Db,userId:string,scope:ForumScope){
  const [r]=await tx.$queryRaw<{ok:boolean}[]>`SELECT ${publicForumAuthor(Prisma.sql`u.id`,Prisma.sql`u."participantId"`,scope)} AS ok FROM "User" u WHERE u.id=${userId}`;
  return Boolean(r?.ok);
 }
 private async lockThread(tx:Db,id:string){
  const key=forumId(id);
  const rows=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "WikiForumThread" WHERE id=${key} FOR UPDATE`;
  if(!rows.length)throw missing();
  const thread=await tx.wikiForumThread.findUnique({where:{id:key}});
  if(!thread)throw missing();
  return thread;
 }
 /** All public interactions lock the actual source identities and category
  * before the thread. Acquire User locks in globally sorted order (including
  * actor and reply/answer target) rather than actor-first reciprocal locking.
  * Profile closure, deactivation, relinking and category disable cannot commit
  * between admission and the interaction; recheck source after all locks.
  * NO KEY UPDATE serializes writers without blocking notification FK KEY SHARE
  * on another subscribed actor waiting for this same thread. */
 private async lockInteraction(tx:Db,actor:Actor,id:string,scope:ForumScope,targetId:string|null,mode:'profile'|'account'|'admin'='profile'){
  const key=forumId(id);
  const source=await tx.wikiForumThread.findUnique({where:{id:key},select:{authorUserId:true,authorParticipantId:true,categoryId:true}});
  if(!source?.authorUserId||!source.authorParticipantId)throw missing();
  const target=targetId?await tx.wikiForumPost.findFirst({where:{id:targetId,threadId:key},select:{authorUserId:true,authorParticipantId:true}}):null;
  if(targetId&&(!target?.authorUserId||!target.authorParticipantId))throw missing();
  const userIds=[...new Set([actor.sub,source.authorUserId,...(target?.authorUserId?[target.authorUserId]:[])])].sort();
  const users=await tx.$queryRaw<{id:string;role:string;participantId:string|null;isActive:boolean}[]>`
   SELECT id,role::text,"participantId","isActive" FROM "User" WHERE id IN (${Prisma.join(userIds)}) ORDER BY id FOR NO KEY UPDATE`;
  const caller=users.find(user=>user.id===actor.sub);
  if(!caller?.isActive||mode==='admin'&&(actor.role!=='ADMIN'||caller.role!=='ADMIN'))throw new ForbiddenException('Недостаточно прав для действия');
  const rootUser=users.find(user=>user.id===source.authorUserId),targetUser=target&&users.find(user=>user.id===target.authorUserId);
  if(!rootUser?.isActive||rootUser.participantId!==source.authorParticipantId||target&&(!targetUser?.isActive||targetUser.participantId!==target.authorParticipantId))throw missing();
  const personIds=[...new Set([source.authorParticipantId,...(target?.authorParticipantId?[target.authorParticipantId]:[]),...(mode==='profile'&&caller.participantId?[caller.participantId]:[])])].sort();
  const people=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "Participant" WHERE id IN (${Prisma.join(personIds)}) ORDER BY id FOR SHARE`;
  if(people.length!==personIds.length)throw missing();
  if(mode==='profile'){
   await requireArticleCommentProfile(tx,actor.sub,scope.version);
   if(!caller.participantId||!await this.canWrite(tx,actor.sub,scope))throw forbidden();
  }
  const categories=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "WikiForumCategory" WHERE id=${source.categoryId} AND "isActive"=true FOR SHARE`;
  if(!categories.length)throw missing();
  const thread=await this.lockThread(tx,key);
  if(thread.authorUserId!==source.authorUserId||thread.authorParticipantId!==source.authorParticipantId||thread.categoryId!==source.categoryId||!await this.isVisibleThread(tx,key,scope))throw missing();
  if(targetId){
   const current=await tx.wikiForumPost.findFirst({where:{id:targetId,threadId:key},select:{authorUserId:true,authorParticipantId:true,version:true}});
   if(!current||current.authorUserId!==target?.authorUserId||current.authorParticipantId!==target?.authorParticipantId||!await this.isVisiblePost(tx,targetId,key,scope))throw missing();
   return {thread,participantId:caller.participantId,targetVersion:current.version};
  }
  return {thread,participantId:caller.participantId,targetVersion:null};
 }
 private async isVisibleThread(tx:Db,id:string,scope:ForumScope){
  const [r]=await tx.$queryRaw<{ok:boolean}[]>`SELECT EXISTS(SELECT 1 FROM "WikiForumThread" t JOIN "WikiForumCategory" c ON c.id=t."categoryId" WHERE t.id=${id} AND ${visibleThread(scope)}) AS ok`;
  return Boolean(r?.ok);
 }
 private async isVisiblePost(tx:Db,id:string,threadId:string,scope:ForumScope){
  const [r]=await tx.$queryRaw<{ok:boolean}[]>`SELECT EXISTS(SELECT 1 FROM "WikiForumPost" p WHERE p.id=${id} AND p."threadId"=${threadId} AND ${visiblePost(scope)}) AS ok`;
  return Boolean(r?.ok);
 }
 private async requireOpen(tx:Db,thread:WikiForumThread,scope:ForumScope){
  if(!await this.isVisibleThread(tx,thread.id,scope))throw missing();
  if(thread.locked)throw new ConflictException('Тема закрыта для новых сообщений');
 }
 private async rate(tx:Db,actor:Actor,kind:'thread'|'post'|'report'){
  const statement=kind==='thread'?Prisma.sql`SELECT COUNT(*)::int AS n FROM "WikiForumThread" WHERE "authorUserId"=${actor.sub} AND "createdAt">=clock_timestamp()-interval '24 hours'`:
   kind==='post'?Prisma.sql`SELECT COUNT(*) FILTER(WHERE "createdAt">=clock_timestamp()-interval '1 hour')::int AS n,COUNT(*)::int AS daily FROM "WikiForumPost" WHERE "authorUserId"=${actor.sub} AND "createdAt">=clock_timestamp()-interval '24 hours'`:
   Prisma.sql`SELECT COUNT(*)::int AS n FROM "WikiForumReport" WHERE "reporterUserId"=${actor.sub} AND "createdAt">=clock_timestamp()-interval '24 hours'`;
  const [r]=await tx.$queryRaw<{n:number;daily?:number}[]>(statement);
  if(r.n>=(kind==='thread'?5:kind==='post'?15:8)||(r.daily??0)>=60)throw new HttpException('Достигнут лимит сообщений. Попробуйте позже.',429);
 }
 private async audit(tx:Db,actor:Actor,action:string,entityId:string,metadata:Prisma.InputJsonValue){
  await tx.auditLog.create({data:{userId:actor.sub,action,entity:'WikiForum',entityId,metadata}});
 }

 categories(){return this.db.$transaction(async tx=>{
  const scope=await this.settings(tx);
  const items=await tx.$queryRaw<{id:string;slug:string;title:string;description:string;threads:number}[]>`
   SELECT c.id,c.slug,c.title,c.description,COUNT(t.id)::int AS threads FROM "WikiForumCategory" c
   LEFT JOIN "WikiForumThread" t ON t."categoryId"=c.id AND t.state='VISIBLE'
    AND ${publicForumAuthor(Prisma.sql`t."authorUserId"`,Prisma.sql`t."authorParticipantId"`,scope)}
   WHERE c."isActive"=true GROUP BY c.id ORDER BY c."sortOrder",c.id`;
  return {items};
 },{isolationLevel:'RepeatableRead'})}
 list(input:Parameters<typeof forumFilters>[0]){const f=forumFilters(input);return this.db.$transaction(async tx=>{
  const scope=await this.settings(tx);
  const filters=Prisma.sql`
   ${f.category?Prisma.sql`AND c.slug=${f.category}`:Prisma.empty}
   ${f.tag?Prisma.sql`AND ${f.tag}=ANY(t.tags)`:Prisma.empty}
   ${f.q?Prisma.sql`AND (to_tsvector('simple',${forumSearchSql(Prisma.sql`t.title||' '||t."plainText"`)}) @@ plainto_tsquery('simple',${f.q})
      OR POSITION(${f.q} IN ${forumSearchSql(Prisma.sql`t.title||' '||t."plainText"`)})>0
      OR EXISTS(SELECT 1 FROM "WikiForumPost" p WHERE p."threadId"=t.id AND ${visiblePost(scope)}
       AND (to_tsvector('simple',${forumSearchSql(Prisma.sql`p."plainText"`)}) @@ plainto_tsquery('simple',${f.q}) OR POSITION(${f.q} IN ${forumSearchSql(Prisma.sql`p."plainText"`)})>0)))`:Prisma.empty}
   ${f.filter==='unanswered'?Prisma.sql`AND stats.answers=0`:f.filter==='solved'?Prisma.sql`AND bp.id IS NOT NULL`:Prisma.empty}`;
  const order=f.sort==='new'?Prisma.sql`t."createdAt" DESC,t.id DESC`:f.sort==='answers'?Prisma.sql`stats.answers DESC,"activityAt" DESC,t.id DESC`:Prisma.sql`"activityAt" DESC,t.id DESC`;
  const rows=await tx.$queryRaw<ThreadPublic[]>`SELECT ${threadColumns} FROM "WikiForumThread" t JOIN "WikiForumCategory" c ON c.id=t."categoryId"
   JOIN "Participant" ap ON ap.id=t."authorParticipantId" ${threadStats(scope)}
   WHERE ${visibleThread(scope)} ${filters} ORDER BY ${order} OFFSET ${f.page*FORUM_PAGE_SIZE} LIMIT ${FORUM_PAGE_SIZE+1}`;
  return {items:rows.slice(0,FORUM_PAGE_SIZE).map(r=>showThread(r)),hasMore:rows.length>FORUM_PAGE_SIZE&&f.page<99,page:f.page};
 },{isolationLevel:'RepeatableRead'})}
 thread(id:string,page?:string,actor?:Actor){const key=forumId(id),position=forumPage(page);return this.db.$transaction(async tx=>{
  const scope=await this.settings(tx);
  const [row]=await tx.$queryRaw<ThreadPublic[]>`SELECT ${threadColumns},t.document FROM "WikiForumThread" t JOIN "WikiForumCategory" c ON c.id=t."categoryId"
   JOIN "Participant" ap ON ap.id=t."authorParticipantId" ${threadStats(scope)} WHERE t.id=${key} AND ${visibleThread(scope)}`;
  if(!row)throw missing();
  const postSelect=Prisma.sql`SELECT p.id,p.document,ap.id AS "participantId",concat_ws(' ',ap."firstName",ap."lastName") AS author,p."createdAt",p."updatedAt",
   rp.id AS "replyToId",CASE WHEN rp.id IS NULL THEN NULL ELSE concat_ws(' ',rap."firstName",rap."lastName") END AS "replyToAuthor",
   p."authorUserId" AS owner,p.version FROM "WikiForumPost" p JOIN "Participant" ap ON ap.id=p."authorParticipantId"
   LEFT JOIN "WikiForumPost" rp ON rp.id=p."replyToId" AND rp."threadId"=p."threadId" AND rp.state='VISIBLE'
    AND ${publicForumAuthor(Prisma.sql`rp."authorUserId"`,Prisma.sql`rp."authorParticipantId"`,scope)}
   LEFT JOIN "Participant" rap ON rap.id=rp."authorParticipantId" WHERE p."threadId"=${key} AND ${visiblePost(scope)}`;
  const posts=await tx.$queryRaw<PostPublic[]>`${postSelect} ORDER BY p."createdAt",p.id OFFSET ${position*FORUM_PAGE_SIZE} LIMIT ${FORUM_PAGE_SIZE+1}`;
  const accepted=row.bestPostId?await tx.$queryRaw<PostPublic[]>`${postSelect} AND p.id=${row.bestPostId}`:[];
  const canWrite=actor?await this.canWrite(tx,actor.sub,scope):false;
  const subscribed=actor?Boolean(await tx.wikiForumSubscription.findUnique({where:{threadId_userId:{threadId:key,userId:actor.sub}},select:{userId:true}})):undefined;
  const canChooseBest=!!actor&&(actor.role==='ADMIN'||(canWrite&&row.owner===actor.sub));
  return {thread:showThread(row,actor),posts:posts.slice(0,FORUM_PAGE_SIZE).map(p=>showPost(p,actor,canChooseBest)),bestAnswer:accepted[0]?showPost(accepted[0],actor,canChooseBest):null,
   page:position,hasMore:posts.length>FORUM_PAGE_SIZE&&position<99,...(actor?{canWrite,canReport:true,subscribed,canChooseBest}: {})};
 },{isolationLevel:'RepeatableRead'})}
 me(actor:Actor){return this.db.$transaction(async tx=>{const scope=await this.settings(tx);return {canWrite:await this.canWrite(tx,actor.sub,scope)}},{isolationLevel:'RepeatableRead'})}
 createThread(actor:Actor,input:ForumCreateThreadDto){
  const requestKey=forumId(input.requestKey),category=forumSlug(input.category),title=forumText(input.title,140,5);
  const normalized=forumDocument(input.document),tags=forumTags(input.tags),requestDigest=forumDigest({category,title,...normalized,tags});
  return this.db.$transaction(async tx=>{
   const scope=await this.settings(tx,true),participantId=await this.requireWrite(tx,actor,scope);
   const existing=await tx.wikiForumThread.findUnique({where:{authorUserId_requestKey:{authorUserId:actor.sub,requestKey}}});
   if(existing){
    if(existing.requestDigest!==requestDigest||existing.authorParticipantId!==participantId)throw stale();
    await tx.$queryRaw`SELECT id FROM "WikiForumCategory" WHERE id=${existing.categoryId} FOR SHARE`;
    const current=await this.lockThread(tx,existing.id);
    if(!await this.isVisibleThread(tx,current.id,scope))throw retryUnavailable('thread');
    return {id:current.id,version:current.version};
   }
   const [c]=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "WikiForumCategory" WHERE slug=${category} AND "isActive"=true FOR SHARE`;
   if(!c)throw missing();
   await this.rate(tx,actor,'thread');
   return tx.wikiForumThread.create({data:{categoryId:c.id,authorUserId:actor.sub,authorParticipantId:participantId,title,...normalized,tags,requestKey,requestDigest},select:{id:true,version:true}});
  });
 }
 createPost(actor:Actor,threadId:string,input:ForumCreatePostDto){
  const requestKey=forumId(input.requestKey),key=forumId(threadId),replyToId=input.replyToId?forumId(input.replyToId):null;
  const normalized=forumDocument(input.document),requestDigest=forumDigest({threadId:key,replyToId,...normalized});
  return this.db.$transaction(async tx=>{
   const scope=await this.settings(tx,true),{thread,participantId}=await this.lockInteraction(tx,actor,key,scope,replyToId);
   const existing=await tx.wikiForumPost.findUnique({where:{authorUserId_requestKey:{authorUserId:actor.sub,requestKey}}});
   if(existing){
    if(existing.requestDigest!==requestDigest||existing.authorParticipantId!==participantId)throw stale();
    // Own retry receipts cannot bypass the current public parent/target gate.
    if(!await this.isVisibleThread(tx,key,scope)||(replyToId&&!await this.isVisiblePost(tx,replyToId,key,scope)))throw missing();
    if(existing.state!=='VISIBLE'||!await this.isVisiblePost(tx,existing.id,key,scope))throw retryUnavailable('post');
    return {id:existing.id,version:existing.version};
   }
   await this.requireOpen(tx,thread,scope);
   if(replyToId&&!await this.isVisiblePost(tx,replyToId,key,scope))throw missing();
   await this.rate(tx,actor,'post');
   const post=await tx.wikiForumPost.create({data:{threadId:key,authorUserId:actor.sub,authorParticipantId:participantId,replyToId,...normalized,requestKey,requestDigest},select:{id:true,version:true}});
   // Per-thread opt-in only, no email/push dispatch, no stored body or title.
   await tx.$executeRaw`INSERT INTO "WikiForumNotification" ("id","userId","threadId","postId","createdAt")
    SELECT gen_random_uuid()::text,s."userId",${key},${post.id},clock_timestamp() FROM "WikiForumSubscription" s JOIN "User" u ON u.id=s."userId"
    WHERE s."threadId"=${key} AND s."userId"<>${actor.sub} AND ${publicForumAuthor(Prisma.sql`u.id`,Prisma.sql`u."participantId"`,scope)}
    ON CONFLICT ("userId","postId") DO NOTHING`;
   return post;
  });
 }
 editThread(actor:Actor,id:string,input:ForumEditThreadDto){return this.db.$transaction(async tx=>{
  const scope=await this.settings(tx,true,input.action!=='REMOVE');
  const {thread,participantId}=input.action==='EDIT'?await this.lockInteraction(tx,actor,id,scope,null):{participantId:(await this.lockActor(tx,actor)).participantId,thread:await this.lockThread(tx,id)};
  if(thread.authorUserId!==actor.sub||!participantId||thread.authorParticipantId!==participantId)throw missing();
  if(thread.state==='REMOVED'&&input.action==='REMOVE')return {id:thread.id,version:thread.version};
  if(thread.version!==input.version)throw stale();
  if(input.action==='REMOVE'){
   await tx.wikiForumBestAnswer.deleteMany({where:{threadId:thread.id}});
   return tx.wikiForumThread.update({where:{id:thread.id},data:{state:'REMOVED',version:{increment:1}},select:{id:true,version:true}});
  }
  await this.requireOpen(tx,thread,scope);
  const normalized=forumDocument(input.document),title=forumText(input.title,140,5),tags=forumTags(input.tags);
  await tx.wikiForumBestAnswer.deleteMany({where:{threadId:thread.id}});
  return tx.wikiForumThread.update({where:{id:thread.id},data:{title,...normalized,tags,version:{increment:1}},select:{id:true,version:true}});
 })}
 editPost(actor:Actor,id:string,postId:string,input:ForumEditPostDto){return this.db.$transaction(async tx=>{
  const scope=await this.settings(tx,true,input.action!=='REMOVE');
  const {thread,participantId}=input.action==='EDIT'?await this.lockInteraction(tx,actor,id,scope,forumId(postId)):{participantId:(await this.lockActor(tx,actor)).participantId,thread:await this.lockThread(tx,id)};
  const post=await tx.wikiForumPost.findFirst({where:{id:forumId(postId),threadId:thread.id}});
  if(!post||post.authorUserId!==actor.sub||!participantId||post.authorParticipantId!==participantId)throw missing();
  if(post.state==='REMOVED'&&input.action==='REMOVE')return {id:post.id,version:post.version};
  if(post.version!==input.version)throw stale();
  if(input.action==='REMOVE'){
   const cleared=await tx.wikiForumBestAnswer.deleteMany({where:{threadId:thread.id,postId:post.id}});
   if(cleared.count)await tx.wikiForumThread.update({where:{id:thread.id},data:{version:{increment:1}}});
   return tx.wikiForumPost.update({where:{id:post.id},data:{state:'REMOVED',version:{increment:1}},select:{id:true,version:true}});
  }
  await this.requireOpen(tx,thread,scope);
  if(post.state!=='VISIBLE')throw missing();
  // Editing an accepted solution removes the old endorsement: the author can
  // accept the new content deliberately rather than silently changing meaning.
  const cleared=await tx.wikiForumBestAnswer.deleteMany({where:{threadId:thread.id,postId:post.id}});
  if(cleared.count)await tx.wikiForumThread.update({where:{id:thread.id},data:{version:{increment:1}}});
  return tx.wikiForumPost.update({where:{id:post.id},data:{...forumDocument(input.document),version:{increment:1}},select:{id:true,version:true}});
 })}
 bestAnswer(actor:Actor,id:string,input:ForumBestDto){return this.db.$transaction(async tx=>{
  const scope=await this.settings(tx,true),isAdmin=actor.role==='ADMIN';
  const target=input.action==='SET'?forumId(input.postId):null;
  if(input.action==='CLEAR'&&(input.postId!==undefined||input.postVersion!==undefined)||target&&!Number.isInteger(input.postVersion))throw new BadRequestException('Укажите проверенную версию ответа');
  const {thread,participantId,targetVersion}=await this.lockInteraction(tx,actor,id,scope,target,isAdmin?'admin':'profile');
  if(!isAdmin&&(thread.authorUserId!==actor.sub||thread.authorParticipantId!==participantId))throw new ForbiddenException('Решение отмечает автор темы или администратор');
  if(target&&targetVersion!==input.postVersion)throw stale();
  const existing=await tx.wikiForumBestAnswer.findUnique({where:{threadId:thread.id}});
  if((existing?.postId??null)===target)return {postId:target,version:thread.version};
  if(thread.version!==input.version)throw stale();
  if(target)await tx.wikiForumBestAnswer.upsert({where:{threadId:thread.id},create:{threadId:thread.id,postId:target,selectedByUserId:actor.sub},update:{postId:target,selectedByUserId:actor.sub,selectedAt:new Date()}});
  else await tx.wikiForumBestAnswer.deleteMany({where:{threadId:thread.id}});
  const updated=await tx.wikiForumThread.update({where:{id:thread.id},data:{version:{increment:1}},select:{version:true}});
  if(isAdmin)await this.audit(tx,actor,'WIKI_FORUM_BEST_ANSWER',thread.id,{postId:target});
  return {postId:target,version:updated.version};
 })}
 subscribe(actor:Actor,id:string,enabled:boolean){return this.db.$transaction(async tx=>{
  const scope=await this.settings(tx,true,enabled);
  const thread=enabled?(await this.lockInteraction(tx,actor,id,scope,null)).thread:(await this.lockActor(tx,actor),await this.lockThread(tx,id));
  const where={threadId:thread.id,userId:actor.sub};
  if(enabled){
   if(!await this.isVisibleThread(tx,thread.id,scope))throw missing();
   if(!await tx.wikiForumSubscription.findUnique({where:{threadId_userId:where}})){
    if(await tx.wikiForumSubscription.count({where:{userId:actor.sub}})>=250)throw new HttpException('Лимит подписок достигнут',429);
    await tx.wikiForumSubscription.create({data:where});
   }
  }else{
   await tx.wikiForumSubscription.deleteMany({where});await tx.wikiForumNotification.deleteMany({where:{...where,readAt:null}});
  }
  return {subscribed:enabled};
 })}
 notifications(actor:Actor,page?:string){const position=forumPage(page);return this.db.$transaction(async tx=>{
  const scope=await this.settings(tx,false,false);
  if(!scope.enabled)return {items:[],unread:0,hasMore:false};
  const where=Prisma.sql`n."userId"=${actor.sub} AND ${visibleThread(scope)} AND ${visiblePost(scope)}
   AND EXISTS(SELECT 1 FROM "User" nu WHERE nu.id=n."userId" AND nu."isActive"=true)`;
  const from=Prisma.sql`FROM "WikiForumNotification" n JOIN "WikiForumThread" t ON t.id=n."threadId" JOIN "WikiForumCategory" c ON c.id=t."categoryId"
   JOIN "WikiForumPost" p ON p.id=n."postId" AND p."threadId"=t.id WHERE ${where}`;
  const items=await tx.$queryRaw<{id:string;threadId:string;postId:string;title:string;createdAt:Date;readAt:Date|null}[]>`SELECT n.id,n."threadId",n."postId",t.title,n."createdAt",n."readAt" ${from} ORDER BY n."createdAt" DESC,n.id DESC OFFSET ${position*FORUM_PAGE_SIZE} LIMIT ${FORUM_PAGE_SIZE+1}`;
  const [count]=await tx.$queryRaw<{n:number}[]>`SELECT COUNT(*)::int AS n ${from} AND n."readAt" IS NULL`;
  return {items:items.slice(0,FORUM_PAGE_SIZE),hasMore:items.length>FORUM_PAGE_SIZE&&position<99,unread:count.n};
 },{isolationLevel:'RepeatableRead'})}
 readNotification(actor:Actor,id:string){return this.db.$transaction(async tx=>{
  await this.settings(tx,true,false);await this.lockActor(tx,actor);
  await tx.$executeRaw`UPDATE "WikiForumNotification" SET "readAt"=clock_timestamp() WHERE id=${forumId(id)} AND "userId"=${actor.sub} AND "readAt" IS NULL`;
  return {read:true};
 })}
 subscriptions(actor:Actor,page?:string){const position=forumPage(page);return this.db.$transaction(async tx=>{
  const scope=await this.settings(tx,false,false);
  const rows=await tx.$queryRaw<{threadId:string;title:string|null;visible:boolean}[]>`SELECT s."threadId",
   CASE WHEN ${visibleThread(scope)} AND ${scope.enabled} THEN t.title ELSE NULL END AS title,
   (${visibleThread(scope)} AND ${scope.enabled}) AS visible FROM "WikiForumSubscription" s JOIN "WikiForumThread" t ON t.id=s."threadId"
   JOIN "WikiForumCategory" c ON c.id=t."categoryId" WHERE s."userId"=${actor.sub}
   AND EXISTS(SELECT 1 FROM "User" u WHERE u.id=s."userId" AND u."isActive"=true)
   ORDER BY s."createdAt" DESC,s."threadId" DESC OFFSET ${position*FORUM_PAGE_SIZE} LIMIT ${FORUM_PAGE_SIZE+1}`;
  return {items:rows.slice(0,FORUM_PAGE_SIZE),hasMore:rows.length>FORUM_PAGE_SIZE&&position<99};
 },{isolationLevel:'RepeatableRead'})}
 report(actor:Actor,id:string,input:ForumReportDto){return this.db.$transaction(async tx=>{
  const scope=await this.settings(tx,true),postId=input.postId?forumId(input.postId):null;
  // Reports are private moderation input, not a public contribution. An active
  // signed-in account may flag unsafe visible content without exposing identity.
  const {thread}=await this.lockInteraction(tx,actor,id,scope,postId,'account');
  const targetKey=(postId?'post:'+postId:'thread:'+thread.id);
  const note=forumText(input.note??'',600,0);
  const existing=await tx.wikiForumReport.findUnique({where:{reporterUserId_targetKey:{reporterUserId:actor.sub,targetKey}}});
  if(existing)return {reported:true};
  await this.rate(tx,actor,'report');
  await tx.wikiForumReport.create({data:{reporterUserId:actor.sub,threadId:thread.id,postId,targetKey,reason:input.reason,note}});
  return {reported:true};
 })}
 adminReports(actor:Actor,page?:string){const pos=forumPage(page);return this.db.$transaction(async tx=>{
  await this.settings(tx,false,false);await this.lockActor(tx,actor,true);
  const rows=await tx.wikiForumReport.findMany({where:{status:'OPEN'},select:{id:true,threadId:true,postId:true,reason:true,note:true,createdAt:true,version:true,
   thread:{select:{title:true,state:true,locked:true,version:true,authorParticipant:{select:adminAuthorSelect}}},post:{select:{plainText:true,state:true,version:true,authorParticipant:{select:adminAuthorSelect}}}},orderBy:[{createdAt:'asc'},{id:'asc'}],skip:pos*FORUM_PAGE_SIZE,take:FORUM_PAGE_SIZE+1});
  return {items:rows.slice(0,FORUM_PAGE_SIZE).map(row=>({...row,thread:adminAuthored(row.thread),post:row.post?adminAuthored(row.post):null,targetVersion:row.post?.version??row.thread.version})),hasMore:rows.length>FORUM_PAGE_SIZE&&pos<99};
 })}
 resolveReport(actor:Actor,id:string,input:ForumReportResolveDto){return this.db.$transaction(async tx=>{
  await this.settings(tx,true,false);await this.lockActor(tx,actor,true);
  if(input.action==='HIDE'&&!Number.isInteger(input.targetVersion))throw new BadRequestException('Укажите проверенную версию материала.');
  const initial=await tx.wikiForumReport.findUnique({where:{id:forumId(id)}});if(!initial)throw missing();
  const thread=await this.lockThread(tx,initial.threadId);
  const report=await tx.wikiForumReport.findUnique({where:{id:initial.id}});if(!report)throw missing();
  if(report.status!=='OPEN'){if(report.status===(input.action==='HIDE'?'RESOLVED':'DISMISSED'))return {resolved:true};throw stale()}
  if(report.version!==input.version)throw stale();
  const note=forumText(input.note,600,3);
  if(input.action==='HIDE'){
   const target=report.postId?await tx.wikiForumPost.findFirst({where:{id:report.postId,threadId:thread.id},select:{version:true}}):thread;
   if(!target)throw missing();
   if(target.version!==input.targetVersion)throw stale();
   if(report.postId){
    const changed=await tx.wikiForumPost.updateMany({where:{id:report.postId,threadId:thread.id,state:'VISIBLE'},data:{state:'HIDDEN',version:{increment:1}}});
    const cleared=await tx.wikiForumBestAnswer.deleteMany({where:{threadId:thread.id,postId:report.postId}});
    if(cleared.count)await tx.wikiForumThread.update({where:{id:thread.id},data:{version:{increment:1}}});
    if(!changed.count){const p=await tx.wikiForumPost.findUnique({where:{id:report.postId}});if(!p)throw missing()}
   }else if(thread.state==='VISIBLE'){
    await tx.wikiForumThread.update({where:{id:thread.id},data:{state:'HIDDEN',version:{increment:1}}});
   }
  }
  await tx.wikiForumReport.update({where:{id:report.id},data:{status:input.action==='HIDE'?'RESOLVED':'DISMISSED',resolutionNote:note,resolverUserId:actor.sub,resolvedAt:new Date(),version:{increment:1}}});
  await this.audit(tx,actor,'WIKI_FORUM_REPORT_RESOLVED',thread.id,{reportId:report.id,postId:report.postId,action:input.action,note});
  return {resolved:true};
 })}
 adminCategories(actor:Actor){return this.db.$transaction(async tx=>{
  await this.settings(tx,false,false);await this.lockActor(tx,actor,true);
  return {items:await tx.wikiForumCategory.findMany({orderBy:[{sortOrder:'asc'},{id:'asc'}]})};
 })}
 saveCategory(actor:Actor,input:ForumCategoryDto){return this.db.$transaction(async tx=>{
  await this.settings(tx,true,false);await this.lockActor(tx,actor,true);
  const slug=forumSlug(input.slug),title=forumText(input.title,80,2),description=forumText(input.description,300,0);
  if(!Number.isInteger(input.sortOrder)||input.sortOrder<0||input.sortOrder>1000||typeof input.isActive!=='boolean')throw new BadRequestException('Проверьте параметры категории');
  // Category writes serialize across distinct ADMIN users; a thread creation's
  // FOR SHARE lock sees the committed category status.
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(128999,43000)::text`;
  const data={title,description,sortOrder:input.sortOrder,isActive:input.isActive};
  const old=await tx.wikiForumCategory.findUnique({where:{slug}});
  if(old&&old.version!==input.version||!old&&input.version!==undefined)throw stale();
  const saved=old?await tx.wikiForumCategory.update({where:{id:old.id},data:{...data,version:{increment:1}}}):await tx.wikiForumCategory.create({data:{slug,...data}});
  await this.audit(tx,actor,'WIKI_FORUM_CATEGORY',saved.id,{slug,action:old?'UPDATE':'CREATE',isActive:saved.isActive});
  return saved;
 })}
 adminThreads(actor:Actor,page?:string){const pos=forumPage(page);return this.db.$transaction(async tx=>{
  await this.settings(tx,false,false);await this.lockActor(tx,actor,true);
  const items=await tx.wikiForumThread.findMany({select:{id:true,title:true,state:true,locked:true,version:true,createdAt:true,category:{select:{title:true}},authorParticipant:{select:adminAuthorSelect},_count:{select:{reports:{where:{status:'OPEN'}}}}},orderBy:[{createdAt:'desc'},{id:'desc'}],skip:pos*FORUM_PAGE_SIZE,take:FORUM_PAGE_SIZE+1});
  return {items:items.slice(0,FORUM_PAGE_SIZE).map(adminAuthored),hasMore:items.length>FORUM_PAGE_SIZE&&pos<99};
 })}
 adminThread(actor:Actor,id:string,page?:string){const pos=forumPage(page);return this.db.$transaction(async tx=>{
  await this.settings(tx,false,false);await this.lockActor(tx,actor,true);
  const thread=await tx.wikiForumThread.findUnique({where:{id:forumId(id)},select:{id:true,title:true,document:true,state:true,locked:true,version:true,createdAt:true,category:{select:{title:true}},authorParticipant:{select:adminAuthorSelect}}});
  if(!thread)throw missing();
  const posts=await tx.wikiForumPost.findMany({where:{threadId:thread.id},select:{id:true,document:true,state:true,version:true,createdAt:true,replyToId:true,authorParticipant:{select:adminAuthorSelect}},orderBy:[{createdAt:'asc'},{id:'asc'}],skip:pos*FORUM_PAGE_SIZE,take:FORUM_PAGE_SIZE+1});
  return {thread:adminAuthored(thread),posts:posts.slice(0,FORUM_PAGE_SIZE).map(adminAuthored),hasMore:posts.length>FORUM_PAGE_SIZE&&pos<99};
 })}
 moderate(actor:Actor,id:string,postId:string|null,input:ForumModerateDto){return this.db.$transaction(async tx=>{
  await this.settings(tx,true,false);await this.lockActor(tx,actor,true);
  const thread=await this.lockThread(tx,id),note=forumText(input.note,600,3);
  if(postId){
   const post=await tx.wikiForumPost.findFirst({where:{id:forumId(postId),threadId:thread.id}});
   if(!post)throw missing();
   if(!['HIDE','RESTORE'].includes(input.action)||post.state==='REMOVED')throw new ConflictException('Действие недоступно для сообщения');
   const state=input.action==='HIDE'?'HIDDEN':'VISIBLE';
   if(post.state===state)return {id:post.id,version:post.version};
   if(post.version!==input.version)throw stale();
   if(state==='HIDDEN'){
    const cleared=await tx.wikiForumBestAnswer.deleteMany({where:{threadId:thread.id,postId:post.id}});
    if(cleared.count)await tx.wikiForumThread.update({where:{id:thread.id},data:{version:{increment:1}}});
   }
   const result=await tx.wikiForumPost.update({where:{id:post.id},data:{state,version:{increment:1}},select:{id:true,version:true}});
   await this.audit(tx,actor,'WIKI_FORUM_POST_MODERATED',thread.id,{postId:post.id,action:input.action,note});
   return result;
  }
  if(thread.state==='REMOVED')throw new ConflictException('Удалённая автором тема не восстанавливается');
  const data=input.action==='HIDE'?{state:'HIDDEN' as const}:input.action==='RESTORE'?{state:'VISIBLE' as const}:{locked:input.action==='LOCK'};
  if(('state' in data&&thread.state===data.state)||('locked' in data&&thread.locked===data.locked))return {id:thread.id,version:thread.version};
  if(thread.version!==input.version)throw stale();
  const updated=await tx.wikiForumThread.update({where:{id:thread.id},data:{...data,version:{increment:1}},select:{id:true,version:true}});
  await this.audit(tx,actor,'WIKI_FORUM_THREAD_MODERATED',thread.id,{action:input.action,note});
  return updated;
 })}
 /** Trusted editorial integration only. Caller already owns the same tx,
  * explicit ADMIN authorization and locks; no user-supplied authors or body. */
 async promotionSource(tx:Db,id:string){
  const scope=await this.settings(tx,true),thread=await this.lockThread(tx,id);
  if(!await this.isVisibleThread(tx,thread.id,scope))throw missing();
  const best=await tx.wikiForumBestAnswer.findUnique({where:{threadId:thread.id},include:{post:true}});
  if(!best||!await this.isVisiblePost(tx,best.postId,thread.id,scope)||!best.post.authorUserId||!best.post.authorParticipantId)throw new ConflictException('Нужен видимый принятый ответ');
  const author=await tx.user.findUnique({where:{id:best.post.authorUserId},select:{role:true,participantId:true,isActive:true}});
  if(!author?.isActive||author.role!=='PARTICIPANT'||author.participantId!==best.post.authorParticipantId)throw forbidden();
  const category=await tx.wikiForumCategory.findUnique({where:{id:thread.categoryId},select:{slug:true}});
  const topic=category?.slug==='basics'?'BASICS':category?.slug==='installation'?'INSTALLATION':category?.slug==='tuning'||category?.slug==='competition'?'MEASUREMENTS':'COMPONENTS';
  return {sourceThreadId:thread.id,authorUserId:best.post.authorUserId,authorParticipantId:best.post.authorParticipantId,threadVersion:thread.version,postId:best.post.id,postVersion:best.post.version,draft:{title:thread.title.replace(/\s+/gu,' ').trim(),
   excerpt:best.post.plainText.replace(/\s+/gu,' ').trim().slice(0,240),topic,blocks:best.post.document,sources:[{label:'Обсуждение и принятое решение',href:'https://usd-russia.ru/news?feed=wiki&view=forum&thread='+thread.id}]}};
 }
 promotionPreview(actor:Actor,id:string){return this.db.$transaction(async tx=>{
  await this.settings(tx,true);await this.lockActor(tx,actor,true);
  const source=await this.promotionSource(tx,id);
  const existing=await tx.wikiContribution.findUnique({where:{sourceThreadId:source.sourceThreadId},select:{id:true,revision:true,state:true}});
  return {eligible:true,sourceThreadId:source.sourceThreadId,title:source.draft.title,topic:source.draft.topic,excerpt:source.draft.excerpt,source:source.draft.sources[0],threadVersion:source.threadVersion,postId:source.postId,postVersion:source.postVersion,existing};
 })}
 promote(actor:Actor,id:string,input:ForumPromoteDto){return this.db.$transaction(async tx=>{
  // Same editorial author advisory, then author and participant row locks,
  // then forum thread: participant writers use the same User → thread order.
  await this.settings(tx,true);
  if(actor.role!=='ADMIN')throw new ForbiddenException('Недостаточно прав для действия');
  const key=forumId(id),postId=forumId(input.postId);
  const initial=await tx.wikiForumBestAnswer.findUnique({where:{threadId:key},include:{post:true}});
  if(!initial||initial.postId!==postId||initial.post.version!==input.postVersion||!initial.post.authorUserId||!initial.post.authorParticipantId)throw stale();
  const userId=initial.post.authorUserId,participantId=initial.post.authorParticipantId;
  const original=await tx.wikiForumThread.findUnique({where:{id:key},select:{authorUserId:true,authorParticipantId:true,categoryId:true}});
  if(!original?.authorUserId||!original.authorParticipantId)throw missing();
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'usd-wiki-author:'+userId}))`;
  // Pin both source identities against consent/profile edits, in stable order.
  // Pin category visibility too; the forum thread lock alone cannot protect it.
  const userIds=[...new Set([actor.sub,userId,original.authorUserId])].sort(),personIds=[...new Set([participantId,original.authorParticipantId])].sort();
  const users=await tx.$queryRaw<{id:string;role:string;isActive:boolean}[]>`SELECT id,role::text,"isActive" FROM "User" WHERE id IN (${Prisma.join(userIds)}) ORDER BY id FOR SHARE`;
  if(!users.some(u=>u.id===actor.sub&&u.role==='ADMIN'&&u.isActive))throw new ForbiddenException('Недостаточно прав для действия');
  const people=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "Participant" WHERE id IN (${Prisma.join(personIds)}) ORDER BY id FOR SHARE`;
  const categories=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "WikiForumCategory" WHERE id=${original.categoryId} AND "isActive"=true FOR SHARE`;
  if(users.length!==userIds.length||people.length!==personIds.length||!categories.length)throw missing();
  const source=await this.promotionSource(tx,key);
  if(source.threadVersion!==input.threadVersion||source.postId!==postId||source.postVersion!==input.postVersion||source.authorUserId!==userId||source.authorParticipantId!==participantId)throw stale();
  return this.wiki.createDraftForAuthor(tx,{authorUserId:userId,authorParticipantId:participantId,sourceThreadId:key,draft:source.draft,reviewerUserId:actor.sub});
 })}

}
