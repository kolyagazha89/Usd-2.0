import {randomUUID} from 'node:crypto';
import {PrismaService} from '../prisma/prisma.service';
import {PushService} from './push.service';
import {AuditService} from '../common/audit/audit.service';
import type {PushTransport} from './push.transport';
import {newWikiDecisions,wikiDecisionStillCurrent,wikiDecisionEventKey,wikiDecisionCategory,wikiDecisionPath} from './wiki-push-events';

const testUrl=process.env.PUSH_TEST_DATABASE_URL;
if(testUrl){const url=new URL(testUrl);if(!['127.0.0.1','localhost'].includes(url.hostname)||!/^\/usd_push_test(?:_[a-z0-9]+)?$/.test(url.pathname)||url.search)throw Error('Wiki push test requires disposable loopback PG');}
const suite=testUrl?describe:describe.skip;
suite('Wiki author decision outbox (PostgreSQL 18, mocked transport)',()=>{
 it('selects only fresh actual decisions, deduplicates revisions and checks source again before transport',async()=>{
  process.env.DATABASE_URL=testUrl!;const db=new PrismaService();await db.$connect();
  const users:string[]=[],articles:string[]=[],eventKeys:string[]=[],sent:string[]=[];
  const settings=await db.siteSettings.findUnique({where:{id:'default'}}),now=new Date();
  const user=async(announcements:boolean,active=true,role:'PARTICIPANT'|'ADMIN'='PARTICIPANT')=>{
   const u=await db.user.create({data:{email:randomUUID()+'@fixture.invalid',passwordHash:'fixture',role,isActive:active,emailVerifiedAt:now}});users.push(u.id);
   await db.pushSubscription.create({data:{userId:u.id,endpoint:'https://fixture.invalid/'+u.id,p256dh:'fake',auth:'fake',consentVersion:'web-push-v1',announcements}});return u.id;
  };
  const article=async(owner:string,state:'PUBLISHED'|'RETURNED'|'REJECTED'|'DRAFT',revision:number,action:string,age=1000,metaRevision=revision)=>{
   const r=await db.wikiContribution.create({data:{authorUserId:owner,requestKey:randomUUID(),state,revision,draft:{title:'PRIVATE ARTICLE'},...(state==='PUBLISHED'?{publishedRevision:revision,published:{title:'PRIVATE ARTICLE'},publishedSearchKey:'private',publishedAt:now,publishedReviewedAt:now}:{})}});articles.push(r.id);eventKeys.push(wikiDecisionEventKey(r.id,revision));
   await db.auditLog.create({data:{entity:'WikiContribution',entityId:r.id,action,metadata:{revision:metaRevision,reason:'PRIVATE REASON'},createdAt:new Date(+now-age)}});return r.id;
  };
  try{
   await db.siteSettings.upsert({where:{id:'default'},create:{id:'default',branding:{},homepage:{},stream:{},liveResults:{},navigation:{featureControls:{wiki:true}},contacts:{},social:{},seo:{},legal:{},footer:{},registration:{},partners:[]},update:{navigation:{featureControls:{wiki:true}},registration:{}}});
   expect(Number((await db.$queryRaw<{server_version_num:string}[]>`SHOW server_version_num`)[0].server_version_num)).toBeGreaterThanOrEqual(180000);
   const owner=await user(true),other=await user(true),optedOut=await user(false),disabled=await user(true,false),staff=await user(true,true,'ADMIN');
   const accepted=await article(owner,'PUBLISHED',4,'WIKI_ACCEPT'),returned=await article(owner,'RETURNED',5,'WIKI_RETURN'),rejected=await article(owner,'REJECTED',6,'WIKI_REJECT');
   await article(owner,'DRAFT',7,'WIKI_DRAFT_REVERTED');await article(owner,'PUBLISHED',8,'WIKI_ACCEPT',90000000);await article(owner,'RETURNED',9,'WIKI_RETURN',1000,8);await article(optedOut,'REJECTED',4,'WIKI_REJECT');await article(disabled,'REJECTED',4,'WIKI_REJECT');await article(staff,'REJECTED',4,'WIKI_REJECT');
   const selected=await newWikiDecisions(db,now);expect(selected.filter(r=>articles.includes(r.id)).map(r=>r.id).sort()).toEqual([accepted,returned,rejected].sort());
   const transport={configured:()=>true,send:async(subscription:any,payload:any)=>{expect(JSON.stringify(payload)).not.toContain('PRIVATE');sent.push(subscription.endpoint);return 201;}} as unknown as PushTransport;
   const svc=new PushService(db,transport,new AuditService(db));await Promise.all([svc.scheduleWikiDecisions(),svc.scheduleWikiDecisions()]);
   const messages=await db.pushMessage.findMany({where:{eventKey:{in:eventKeys}},include:{deliveries:{include:{subscription:true}}}});
   expect(messages).toHaveLength(3);expect(messages.every(m=>m.deliveries.length===1&&m.deliveries[0].subscription?.userId===owner&&m.path===wikiDecisionPath)).toBe(true);
   expect(await newWikiDecisions(db,new Date())).toEqual(expect.not.arrayContaining([{id:accepted,revision:4,userId:owner}]));
   const m=messages.find(x=>x.eventKey===wikiDecisionEventKey(accepted,4))!;
   expect(await wikiDecisionStillCurrent(db,m,owner)).toBe(true);expect(await wikiDecisionStillCurrent(db,m,other)).toBe(false);
   await db.user.update({where:{id:owner},data:{role:'ADMIN'}});expect(await wikiDecisionStillCurrent(db,m,owner)).toBe(false);await db.user.update({where:{id:owner},data:{role:'PARTICIPANT'}});
   await db.wikiContribution.update({where:{id:returned},data:{revision:6,state:'DRAFT'}});
   await db.wikiContribution.update({where:{id:rejected},data:{authorUserId:other}});
   await svc.processQueue();expect(sent.filter(x=>x==='https://fixture.invalid/'+owner)).toHaveLength(1);
   await db.siteSettings.update({where:{id:'default'},data:{navigation:{featureControls:{wiki:false}}}});expect(await wikiDecisionStillCurrent(db,m,owner)).toBe(false);expect(await newWikiDecisions(db,new Date())).toEqual([]);
  }finally{
   await db.pushMessage.deleteMany({where:{eventKey:{in:eventKeys}}});await db.auditLog.deleteMany({where:{entity:'WikiContribution',entityId:{in:articles}}});await db.wikiContribution.deleteMany({where:{id:{in:articles}}});await db.pushSubscription.deleteMany({where:{userId:{in:users}}});await db.user.deleteMany({where:{id:{in:users}}});
   if(settings)await db.siteSettings.update({where:{id:'default'},data:{navigation:settings.navigation as any,registration:settings.registration as any}});else await db.siteSettings.deleteMany({where:{id:'default'}});
   await db.$disconnect();
  }
 });
});
