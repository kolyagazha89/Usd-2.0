import {ValidationPipe,type INestApplication} from '@nestjs/common';
import {Reflector} from '@nestjs/core';
import {JwtService} from '@nestjs/jwt';
import {Test} from '@nestjs/testing';
import {randomUUID} from 'node:crypto';
import request from 'supertest';
import {JwtAuthGuard} from '../src/auth/jwt-auth.guard';
import {RolesGuard} from '../src/auth/roles.guard';
import {PrismaModule} from '../src/prisma/prisma.module';
import {PrismaService} from '../src/prisma/prisma.service';
import {WikiForumModule} from '../src/wiki-forum/wiki-forum.module';

const suite=process.env.USD_WIKI_FORUM_TEST==='1'?describe:describe.skip;
suite('Wiki Forum HTTP on disposable PostgreSQL 18',()=>{
 const base='/wiki/forum',terms='legal-document-photoProfileConsent-forum-fixture',consent={identity:true};
 const author='forum-author',answerer='forum-answerer',other='forum-other',admin='forum-admin',closed='forum-closed';
 const tokens:Record<string,string>={};
 let app:INestApplication,db:PrismaService;
 const auth=(id:string)=>'Bearer '+tokens[id];
 const rich=(text:string)=>[{kind:'paragraph',text,runs:[{text,bold:true}]}];
 const input=(title='Как настроить сабвуфер?',text='Настройка корпуса и усилителя.')=>({requestKey:randomUUID(),category:'subwoofers',title,document:rich(text),tags:['dsp','корпус']});
 let topic:string,answer:string,reply:string,second:string;
 const http=()=>request(app.getHttpServer());
 const create=(actor:string,body:object)=>http().post(base+'/threads').set('Authorization',auth(actor)).send(body);
 const post=(actor:string,thread:string,body:object)=>http().post(base+'/threads/'+thread+'/posts').set('Authorization',auth(actor)).send(body);
 beforeAll(async()=>{
  const url=new URL(process.env.DATABASE_URL??'');
  if(url.hostname!=='127.0.0.1'||!['55444','5432'].includes(url.port)||!['/postgres','/usd_wiki_forum_test'].includes(url.pathname)||url.username!=='forum_fixture'||url.search!=='?schema=public')throw Error('Only isolated synthetic loopback forum fixture');
  const mod=await Test.createTestingModule({imports:[PrismaModule,WikiForumModule]}).compile();
  db=mod.get(PrismaService);app=mod.createNestApplication();
  app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));
  await db.$connect();
  const [v]=await db.$queryRaw<{version:string}[]>`SELECT current_setting('server_version_num') AS version`;
  expect(Number(v.version)).toBeGreaterThanOrEqual(180000);expect(Number(v.version)).toBeLessThan(190000);
  expect(await db.user.count()).toBe(0);expect(await db.participant.count()).toBe(0);expect(await db.wikiForumThread.count()).toBe(0);
  const [history]=await db.$queryRaw<{count:number}[]>`SELECT COUNT(*)::int AS count FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`;
  expect(history.count).toBeGreaterThanOrEqual(154);
  const jwt=new JwtService({secret:'forum-fixture-only-signing-key-never-production'}),reflector=mod.get(Reflector);
  app.useGlobalGuards(new JwtAuthGuard(jwt,reflector,db),new RolesGuard(reflector,db));await app.init();
  await db.siteSettings.upsert({where:{id:'default'},create:{id:'default',branding:{},homepage:{},stream:{},liveResults:{},navigation:{featureControls:{wiki:true}},contacts:{},social:{},seo:{},legal:{legalApproved:true,legalVersion:'1',documents:{photoProfileConsent:{targetId:terms,url:'/test/consent'}}},footer:{},registration:{}},update:{navigation:{featureControls:{wiki:true}},legal:{legalApproved:true,legalVersion:'1',documents:{photoProfileConsent:{targetId:terms,url:'/test/consent'}}}}});
  const role=await db.role.create({data:{key:'forum-judge',name:'Forum judge',permissions:{stages:['view'],siteSettings:['update']}}});
  for(const name of [author,answerer,other,admin,closed]){
   const person=name===admin?null:name+'-person';
   if(person)await db.participant.create({data:{id:person,firstName:name,lastName:'Fixture',isPublic:name!==closed,publicationConsent:consent,publicationConsentAt:new Date(),publicationConsentVersion:'publication-v1@'+terms}});
   await db.user.create({data:{id:name,email:name+'@example.invalid',passwordHash:'fixture-only',emailVerifiedAt:new Date(),role:name===admin?'ADMIN':'PARTICIPANT',participantId:person,customRoleId:name===author?role.id:null}});
   await db.refreshSession.create({data:{familyId:'family-'+name,userId:name,tokenHash:'fixture-'+name,expiresAt:new Date(Date.now()+600000)}});
   tokens[name]=jwt.sign({sub:name,fid:'family-'+name},{issuer:process.env.JWT_ISSUER??'usd-2.0-api',audience:process.env.JWT_AUDIENCE??'usd-2.0-client',expiresIn:'10m'});
  }
 },30000);
 afterAll(async()=>{if(app)await app.close()});
 it('requires actual current public profile, supports personal judge and exact concurrent retry',async()=>{
  await http().get(base+'/threads?q=x&q=y').expect(400);await http().get(base+'/threads?page=0&page=1').expect(400);await http().get(base+'/threads?sort=recent&sort=new').expect(400);
  const categories=await http().get(base+'/categories').expect(200);expect(categories.body.items.map((c:any)=>c.slug)).toContain('subwoofers');
  await http().post(base+'/threads').send(input()).expect(401);
  await create(closed,input()).expect(403);await create(admin,input()).expect(403);
  const payload=input();
  const results=await Promise.all([create(author,payload).expect(201),create(author,payload).expect(201)]);
  expect(results[0].body).toEqual(results[1].body);topic=results[0].body.id;
  expect(await db.wikiForumThread.count()).toBe(1);
  await create(author,{...payload,title:'Другой заголовок'}).expect(409);
  await create(author,{...input(),document:[{kind:'image',assetId:'garage-journal-fake',alt:'private',caption:''}]}).expect(400);
  const guest=(await http().get(base+'/threads').expect(200)).body.items[0];
  expect(guest).toMatchObject({id:topic,participantId:author+'-person',answers:0,bestPostId:null});
  expect(JSON.stringify(guest)).not.toContain('authorUserId');
  expect(guest.owner).toBeUndefined();expect(guest.version).toBeUndefined();
  expect((await http().get(base+'/threads/'+topic+'/me').set('Authorization',auth(author)).expect(200)).body.thread.mine).toBe(true);
 });
 it('keeps subscriptions private, posts idempotent and parent cross-thread constraints',async()=>{
  await http().put(base+'/threads/'+topic+'/subscription').set('Authorization',auth(author)).expect(200);
  const payload={requestKey:randomUUID(),document:rich('Уникальный совет про измерения.')};
  const results=await Promise.all([post(answerer,topic,payload).expect(201),post(answerer,topic,payload).expect(201)]);
  expect(results[0].body).toEqual(results[1].body);answer=results[0].body.id;
  expect(await db.wikiForumPost.count()).toBe(1);
  const notices=(await http().get(base+'/me/notifications').set('Authorization',auth(author)).expect(200)).body;
  expect(notices.unread).toBe(1);expect(notices.items[0]).toMatchObject({threadId:topic,postId:answer});
  expect((await http().get(base+'/me/notifications').set('Authorization',auth(other)).expect(200)).body.unread).toBe(0);
  await http().put(base+'/me/notifications/'+notices.items[0].id).set('Authorization',auth(other)).expect(200);
  expect((await http().get(base+'/me/notifications').set('Authorization',auth(author)).expect(200)).body.unread).toBe(1);
  await http().put(base+'/me/notifications/'+notices.items[0].id).set('Authorization',auth(author)).expect(200);
  expect((await http().get(base+'/me/notifications').set('Authorization',auth(author)).expect(200)).body.unread).toBe(0);
  reply=(await post(other,topic,{requestKey:randomUUID(),document:rich('Дополнение к совету.'),replyToId:answer}).expect(201)).body.id;
  second=(await create(other,input('Другой вопрос о фронте')).expect(201)).body.id;
  await post(other,second,{requestKey:randomUUID(),document:rich('Попытка чужой ветки'),replyToId:answer}).expect(404);
  await expect(db.wikiForumPost.create({data:{threadId:second,authorUserId:other,authorParticipantId:other+'-person',requestKey:randomUUID(),requestDigest:'0'.repeat(64),replyToId:answer,document:rich('x'),plainText:'x'}})).rejects.toThrow();
 });
 it('protects accepted answer and excludes hidden-profile content, activity, search and notices',async()=>{
  const detail=()=>http().get(base+'/threads/'+topic+'/me').set('Authorization',auth(author)).expect(200);
  const before=(await detail()).body,v=before.thread.version;
  const oldAnswer=before.posts.find((p:any)=>p.id===answer);
  expect(oldAnswer.answerVersion).toBe(1);
  await http().put(base+'/threads/'+topic+'/best').set('Authorization',auth(other)).send({version:v,action:'SET',postId:answer,postVersion:oldAnswer.answerVersion}).expect(403);
  await http().put(base+'/threads/'+topic+'/best').set('Authorization',auth(author)).send({version:v,action:'SET',postId:answer}).expect(400);
  // An unaccepted answer may change without advancing the question's revision.
  // Selecting the previously read answer must not endorse its changed content.
  const changed=(await http().patch(base+'/threads/'+topic+'/posts/'+answer).set('Authorization',auth(answerer)).send({version:oldAnswer.answerVersion,action:'EDIT',document:rich('Уникальный совет про измерения. Ёмкость системы.')}).expect(200)).body;
  const current=(await detail()).body;expect(current.thread.version).toBe(v);
  expect(current.posts.find((p:any)=>p.id===answer).answerVersion).toBe(changed.version);
  await http().put(base+'/threads/'+topic+'/best').set('Authorization',auth(author)).send({version:v,action:'SET',postId:answer,postVersion:oldAnswer.answerVersion}).expect(409);
  await http().put(base+'/threads/'+topic+'/best').set('Authorization',auth(author)).send({version:v,action:'SET',postId:answer,postVersion:changed.version}).expect(200);
  const guest=(await http().get(base+'/threads/'+topic).expect(200)).body;
  expect(guest.bestAnswer.id).toBe(answer);expect(guest.thread.answers).toBe(2);
  expect(guest.bestAnswer.answerVersion).toBeUndefined();
  expect((await http().get(base+'/threads?q=Уникальный').expect(200)).body.items.map((r:any)=>r.id)).toEqual([topic]);
  for(const q of ['емкость','ЁМКОСТЬ'])expect((await http().get(base+'/threads').query({q}).expect(200)).body.items.map((r:any)=>r.id)).toEqual([topic]);
  expect((await http().get(base+'/threads?filter=solved').expect(200)).body.items.map((r:any)=>r.id)).toEqual([topic]);
  const promotionRoute=base+'/admin/threads/'+topic+'/promotion';
  const preview=(await http().get(promotionRoute).set('Authorization',auth(admin)).expect(200)).body;
  expect(preview.eligible).toBe(true);expect(JSON.stringify(preview)).not.toContain(answerer+'-person');expect(preview.source.href).toContain(topic);
  const promotion={threadVersion:preview.threadVersion,postId:preview.postId,postVersion:preview.postVersion};
  await http().post(promotionRoute).set('Authorization',auth(author)).send(promotion).expect(403);
  await http().post(promotionRoute).set('Authorization',auth(admin)).send({...promotion,authorUserId:other}).expect(400);
  await http().post(promotionRoute).set('Authorization',auth(admin)).send({...promotion,postVersion:promotion.postVersion+1}).expect(409);
  const outcomes=await Promise.all([http().post(promotionRoute).set('Authorization',auth(admin)).send(promotion).expect(201),http().post(promotionRoute).set('Authorization',auth(admin)).send(promotion).expect(201)]);
  expect(outcomes[0].body).toEqual(outcomes[1].body);
  const contribution=await db.wikiContribution.findUniqueOrThrow({where:{sourceThreadId:topic}});
  expect(contribution).toMatchObject({id:outcomes[0].body.id,state:'DRAFT',authorUserId:answerer,authorParticipantId:answerer+'-person',published:null});
  expect(await db.wikiContribution.count({where:{sourceThreadId:topic}})).toBe(1);
  expect(await db.auditLog.count({where:{entity:'WikiContribution',action:'WIKI_FORUM_DRAFT_CREATED',entityId:contribution.id}})).toBe(1);
  await http().get('/wiki/public/'+contribution.id).expect(404);
  await http().get('/wiki/me/'+contribution.id).set('Authorization',auth(answerer)).expect(200);
  await http().get('/wiki/me/'+contribution.id).set('Authorization',auth(author)).expect(404);
  expect((await http().get(promotionRoute).set('Authorization',auth(admin)).expect(200)).body.existing.id).toBe(contribution.id);

  await db.participant.update({where:{id:answerer+'-person'},data:{isPublic:false}});
  const hidden=(await http().get(base+'/threads/'+topic).expect(200)).body;
  expect(hidden.thread.answers).toBe(1);expect(hidden.bestAnswer).toBeNull();expect(hidden.thread.bestPostId).toBeNull();
  expect(hidden.posts[0]).toMatchObject({id:reply,replyToId:null,replyToAuthor:null});
  expect(JSON.stringify(hidden)).not.toContain('Уникальный совет');expect(JSON.stringify(hidden)).not.toContain(answerer+'-person');
  expect((await http().get(base+'/threads?q=Уникальный').expect(200)).body.items).toHaveLength(0);
  expect((await http().get(base+'/threads').query({q:'емкость'}).expect(200)).body.items).toHaveLength(0);
  expect((await http().get(base+'/threads?filter=solved').expect(200)).body.items).toHaveLength(0);
  await post(answerer,topic,{requestKey:randomUUID(),document:rich('Закрытый профиль')}).expect(403);
  await http().post(promotionRoute).set('Authorization',auth(admin)).send(promotion).expect(409);
  await db.participant.update({where:{id:answerer+'-person'},data:{isPublic:true}});
  expect((await http().get(base+'/threads/'+topic).expect(200)).body.bestAnswer.id).toBe(answer);
  // Unicode whitespace-only legacy first names must not count, disclose text or accept writes.
  await db.participant.update({where:{id:answerer+'-person'},data:{firstName:'\u00a0\u2003'}});
  const unnamed=(await http().get(base+'/threads/'+topic).expect(200)).body;
  expect(unnamed.thread.answers).toBe(1);expect(unnamed.bestAnswer).toBeNull();
  expect(unnamed.posts[0]).toMatchObject({id:reply,replyToId:null,replyToAuthor:null});
  expect((await http().get(base+'/threads?q=Уникальный').expect(200)).body.items).toHaveLength(0);
  await post(answerer,topic,{requestKey:randomUUID(),document:rich('Неименованный профиль')}).expect(403);
  await db.participant.update({where:{id:answerer+'-person'},data:{firstName:answerer,publicationRestrictions:'\u00a0\u2003'}});
  expect((await http().get(base+'/threads/'+topic).expect(200)).body.bestAnswer.id).toBe(answer);
  await db.participant.update({where:{id:answerer+'-person'},data:{publicationRestrictions:null}});
  expect(await db.wikiForumPost.count()).toBe(2);
 });
 it('waits for source identity closure and rejects new interactions after it commits',async()=>{
  let entered!:()=>void,release!:()=>void;
  const ready=new Promise<void>(r=>entered=r),hold=new Promise<void>(r=>release=r);
  const closing=db.$transaction(async tx=>{
   await tx.participant.update({where:{id:author+'-person'},data:{isPublic:false}});
   entered();await hold;
  },{timeout:10000});
  await ready;
  const pending=post(answerer,topic,{requestKey:randomUUID(),document:rich('Не публиковать после закрытия профиля')}).then(r=>r);
  try{
   // Observe a real PostgreSQL waiter on the source Participant SHARE lock,
   // not an assumed wall-clock delay. Old unpinned reads would not wait here.
   let blocked=false;
   for(let i=0;i<60&&!blocked;i++){
    const [row]=await db.$queryRaw<{n:number}[]>`SELECT COUNT(*)::int AS n FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE '%FOR SHARE%' AND query LIKE '%"Participant"%'`;
    blocked=row.n>0;if(!blocked)await new Promise(r=>setTimeout(r,25));
   }
   expect(blocked).toBe(true);
  }finally{release();await closing;}
  try{
   expect((await pending).status).toBe(404);
   expect(await db.wikiForumPost.count()).toBe(2);
   await http().get(base+'/threads/'+topic).expect(404);
  }finally{await db.participant.update({where:{id:author+'-person'},data:{isPublic:true}});}
  await http().get(base+'/threads/'+topic).expect(200);
 });
 it('moderates real targets, enforces permanent ADMIN and keeps audit events',async()=>{
  const report={postId:answer,reason:'UNSAFE',note:'Проверить технический совет'};
  // A report is private feedback to moderators, not a public contribution.
  const reporter=(await http().get(base+'/threads/'+topic+'/me').set('Authorization',auth(closed)).expect(200)).body;
  expect(reporter).toMatchObject({canWrite:false,canReport:true});
  await http().post(base+'/threads/'+topic+'/reports').set('Authorization',auth(closed)).send(report).expect(201);
  await http().post(base+'/threads/'+topic+'/reports').set('Authorization',auth(closed)).send(report).expect(201);
  expect(await db.wikiForumReport.count()).toBe(1);
  await http().get(base+'/admin/reports').set('Authorization',auth(author)).expect(403);
  const queue=(await http().get(base+'/admin/reports').set('Authorization',auth(admin)).expect(200)).body.items;
  expect(queue[0]).toMatchObject({targetVersion:queue[0].post.version,thread:{author:{participantId:author+'-person'}},post:{author:{participantId:answerer+'-person'}}});
  expect(JSON.stringify(queue)).not.toMatch(/authorUserId|authorParticipant|reporterUserId|email|phone/);
  const resolve=(targetVersion?:number)=>http().patch(base+'/admin/reports/'+queue[0].id).set('Authorization',auth(admin)).send({action:'HIDE',version:queue[0].version,note:'Технический риск',...(targetVersion===undefined?{}:{targetVersion})});
  await resolve().expect(400);
  const edited=(await http().patch(base+'/threads/'+topic+'/posts/'+answer).set('Authorization',auth(answerer)).send({action:'EDIT',version:queue[0].targetVersion,document:rich('Уникальный совет про измерения. Проверка перед модерацией.')}).expect(200)).body;
  await resolve(queue[0].targetVersion).expect(409);
  expect((await http().get(base+'/threads/'+topic).expect(200)).body.posts.map((p:any)=>p.id)).toContain(answer);
  const refreshed=(await http().get(base+'/admin/reports').set('Authorization',auth(admin)).expect(200)).body.items[0];
  expect(refreshed.targetVersion).toBe(edited.version);await resolve(refreshed.targetVersion).expect(200);
  const hidden=(await http().get(base+'/threads/'+topic).expect(200)).body;
  expect(hidden.bestAnswer).toBeNull();expect(hidden.posts.map((p:any)=>p.id)).not.toContain(answer);
  const oldRequest=(await db.wikiForumPost.findUniqueOrThrow({where:{id:answer},select:{requestKey:true}})).requestKey;
  await post(answerer,topic,{requestKey:oldRequest,document:rich('Уникальный совет про измерения.')}).expect(409);
  expect(await db.wikiForumPost.count()).toBe(2);
  expect(await db.auditLog.count({where:{entity:'WikiForum',action:'WIKI_FORUM_REPORT_RESOLVED'}})).toBe(1);
  const detail=(await http().get(base+'/admin/threads/'+topic).set('Authorization',auth(admin)).expect(200)).body;
  const hiddenPost=detail.posts.find((p:any)=>p.id===answer);
  await http().patch(base+'/admin/threads/'+topic+'/posts/'+answer).set('Authorization',auth(admin)).send({action:'RESTORE',version:hiddenPost.version,note:'Исправлена ошибка модерации'}).expect(200);
  expect((await http().get(base+'/threads/'+topic).expect(200)).body.posts.map((p:any)=>p.id)).toContain(answer);
  const version=(await http().get(base+'/admin/threads/'+topic).set('Authorization',auth(admin)).expect(200)).body.thread.version;
  await http().patch(base+'/admin/threads/'+topic).set('Authorization',auth(admin)).send({action:'LOCK',version,note:'Ветка закрыта'}).expect(200);
  await post(answerer,topic,{requestKey:randomUUID(),document:rich('Закрыта')}).expect(409);
 });
 it('hides a closed original profile everywhere and pauses public Wiki without removing records',async()=>{
  await db.participant.update({where:{id:author+'-person'},data:{isPublic:false}});
  await http().get(base+'/threads/'+topic).expect(404);
  const old=await db.wikiForumPost.findUniqueOrThrow({where:{id:reply}});
  await post(other,topic,{requestKey:old.requestKey,document:old.document,replyToId:old.replyToId}).expect(404);
  expect(await db.wikiForumPost.count()).toBe(2);
  expect((await http().get(base+'/threads').expect(200)).body.items.map((x:any)=>x.id)).not.toContain(topic);
  const saved=(await http().get(base+'/me/subscriptions').set('Authorization',auth(author)).expect(200)).body.items[0];
  expect(saved).toEqual({threadId:topic,title:null,visible:false});
  await http().delete(base+'/threads/'+topic+'/subscription').set('Authorization',auth(author)).expect(200);
  expect(await db.wikiForumSubscription.count()).toBe(0);
  await db.participant.update({where:{id:author+'-person'},data:{isPublic:true}});
  await http().get(base+'/threads/'+topic).expect(200);
  await db.siteSettings.update({where:{id:'default'},data:{navigation:{featureControls:{wiki:false}}}});
  await http().get(base+'/threads').expect(404);await create(other,input()).expect(404);
  await http().get(base+'/admin/threads').set('Authorization',auth(admin)).expect(200);
  expect(await db.wikiForumThread.count()).toBe(2);
  await db.siteSettings.update({where:{id:'default'},data:{navigation:{featureControls:{wiki:true}}}});
 });
 it('serializes competing subscribers without blocking notification foreign-key fanout',async()=>{
  await http().put(base+'/threads/'+second+'/subscription').set('Authorization',auth(author)).expect(200);
  await http().put(base+'/threads/'+second+'/subscription').set('Authorization',auth(answerer)).expect(200);
  let entered!:()=>void,release!:()=>void;
  const ready=new Promise<void>(r=>entered=r),hold=new Promise<void>(r=>release=r);
  const blocker=db.$transaction(async tx=>{
   await tx.$queryRaw`SELECT id FROM "WikiForumThread" WHERE id=${second} FOR UPDATE`;
   entered();await hold;
  },{timeout:10000});
  const waiting=async(kind:'thread'|'user')=>{
   const table=kind==='thread'?'WikiForumThread':'User';
   for(let i=0;i<80;i++){
    const [row]=await db.$queryRaw<{n:number}[]>`SELECT COUNT(*)::int AS n FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE ${'%"'+table+'"%'} AND query LIKE '%FOR%UPDATE%'`;
    if(row.n>0)return true;await new Promise(r=>setTimeout(r,25));
   }
   return false;
  };
  await ready;
  let first:Promise<any>|undefined,secondPost:Promise<any>|undefined;
  try{
   first=post(author,second,{requestKey:randomUUID(),document:rich('Первый конкурирующий ответ')}).then(r=>r);
   expect(await waiting('thread')).toBe(true);
   // The answerer sorts before the thread owner. Hold their User lock while
   // waiting for the owner's lock; first must still insert their FK notice.
   secondPost=post(answerer,second,{requestKey:randomUUID(),document:rich('Второй конкурирующий ответ')}).then(r=>r);
   expect(await waiting('user')).toBe(true);
  }finally{release();await blocker;}
  const results=await Promise.all([first!,secondPost!]);
  expect(results.map(r=>r.status)).toEqual([201,201]);
  expect(await db.wikiForumNotification.count({where:{threadId:second,postId:{in:results.map(r=>r.body.id)}}})).toBe(2);
 });
 it('never reports successful creation of a hidden thread on a lost-response retry, searches ё/е in titles',async()=>{
  const payload=input('Ёмкость конденсатора'),created=(await create(other,payload).expect(201)).body;
  for(const q of ['емкость конденсатора','ЁМКОСТЬ КОНДЕНСАТОРА'])expect((await http().get(base+'/threads').query({q}).expect(200)).body.items.map((r:any)=>r.id)).toContain(created.id);
  const moderation=(await http().get(base+'/admin/threads/'+created.id).set('Authorization',auth(admin)).expect(200)).body.thread;
  expect(moderation.author).toMatchObject({participantId:other+'-person'});
  await http().patch(base+'/admin/threads/'+created.id).set('Authorization',auth(admin)).send({action:'HIDE',version:moderation.version,note:'Проверяем повтор'}).expect(200);
  await create(other,payload).expect(409);
  await http().get(base+'/threads/'+created.id).expect(404);
  expect(await db.wikiForumThread.count({where:{authorUserId:other,requestKey:payload.requestKey}})).toBe(1);
 });
});
