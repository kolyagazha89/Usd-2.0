import {jest} from '@jest/globals';
import {randomUUID} from 'node:crypto';
import {PushService} from './push.service';
import {PrismaService} from '../prisma/prisma.service';
import {AuditService} from '../common/audit/audit.service';
import {StudioApplicationsService} from '../site-settings/studio-applications.service';
import {openFixtureProfile,publicStudioFixtureLegal} from '../../test/studio-public-owner-fixture';
import type {PushTransport} from './push.transport';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {studioAdminCategory,studioDecisionCategory,studioBacklog,studioRequestPrefix,studioDecisionPrefix,
 studioAdminPath,studioAcceptedPath,studioDeclinedPath} from './studio-push-events';

const testUrl=process.env.PUSH_TEST_DATABASE_URL;
if(testUrl){const url=new URL(testUrl);if(!['127.0.0.1','localhost'].includes(url.hostname)||!/^\/usd_push_test(?:_[a-z0-9]+)?$/.test(url.pathname)||url.search)throw Error('Studio push test requires disposable loopback PG');}
const suite=testUrl?describe:describe.skip;
suite('Studio application notification outbox (PostgreSQL 18, mocked transport)',()=>{
 const actor=(id:string,role:'ADMIN'|'PARTICIPANT')=>({sub:id,role}) as AuthenticatedRequest['user'];
 it('deduplicates committed submit/decision, gates recipients, rechecks pending state, never replays old decisions',async()=>{
  process.env.DATABASE_URL=testUrl!;
  const db=new PrismaService();await db.$connect();
  const ids:string[]=[],participants:string[]=[],sent:any[]=[];
  const transport={configured:()=>true,send:async(subscription:any,payload:any)=>{sent.push({endpoint:subscription.endpoint,...payload});return 201;}} as unknown as PushTransport;
  const push=new PushService(db,transport,new AuditService(db)),studio=new StudioApplicationsService(db);
  const marker=randomUUID(),oldDate=new Date(Date.now()-80*86400000);
  const that=(name:string)=>({name:marker+' '+name,city:'Учебный город',services:['Установка'],contactUrl:'https://fixture.invalid/contact',description:'PRIVATE DESCRIPTION',acknowledged:true as const});
  const settings=await db.siteSettings.findUnique({where:{id:'default'}});
  const user=async(role:'ADMIN'|'PARTICIPANT',active=true,verified=true)=>{
   const u=await db.user.create({data:{email:randomUUID()+'@fixture.invalid',passwordHash:'fixture',role,isActive:active,emailVerifiedAt:verified?new Date():null}});
   ids.push(u.id);return u.id;
  };
  const subscribe=async(userId:string,announcements:boolean)=>{
   const endpoint='https://fcm.googleapis.com/' + userId;
   return db.pushSubscription.create({data:{userId,endpoint,p256dh:'fake',auth:'fake',consentVersion:'web-push-v1',announcements}});
  };
  const studioMessages=()=>db.pushMessage.findMany({where:{category:{in:[studioAdminCategory,studioDecisionCategory]}},include:{deliveries:{include:{subscription:true}}}});
  try{
   expect(Number((await db.$queryRaw<{server_version_num:string}[]>`SHOW server_version_num`)[0].server_version_num)).toBeGreaterThanOrEqual(180000);
   await db.siteSettings.upsert({where:{id:'default'},create:{id:'default',branding:{},homepage:{},stream:{},liveResults:{},navigation:{featureControls:{usdPro:true}},contacts:{},social:{},seo:{},legal:publicStudioFixtureLegal,footer:{},registration:{},partners:[]},update:{navigation:{featureControls:{usdPro:true}},registration:{},partners:[],legal:publicStudioFixtureLegal}});
   const admin=await user('ADMIN'),adminTwo=await user('ADMIN'),disabledAdmin=await user('ADMIN',false),unverifiedAdmin=await user('ADMIN',true,false);
   const applicant=await user('PARTICIPANT'),declinedOwner=await user('PARTICIPANT'),optedOut=await user('PARTICIPANT'),nonAdmin=await user('PARTICIPANT');
   for(const id of [applicant,declinedOwner,optedOut])participants.push(await openFixtureProfile(db,id));
   await subscribe(disabledAdmin,true);await subscribe(unverifiedAdmin,true);await subscribe(nonAdmin,true);
   const appSub=await subscribe(applicant,true),declinedSub=await subscribe(declinedOwner,true);
   await subscribe(optedOut,false);const adminOff=await subscribe(admin,false);const adminTwoSub=await subscribe(adminTwo,false);
   const aOld=await db.studioApplication.create({data:{userId:applicant,name:marker+' old1',nameKey:marker+' old1',profile:{},createdAt:oldDate}});
   await db.studioApplication.create({data:{userId:declinedOwner,name:marker+' old2',nameKey:marker+' old2',profile:{},createdAt:oldDate}});
   await db.studioApplication.create({data:{userId:applicant,name:marker+' old resolved',nameKey:marker+' old resolved',profile:{},state:'DECLINED',resolvedAt:oldDate,createdAt:oldDate}});
   await push.scheduleStudioApplications();expect(await studioMessages()).toHaveLength(0);
   await db.pushSubscription.updateMany({where:{id:{in:[adminOff.id,adminTwoSub.id]}},data:{announcements:true}});
   await Promise.all([push.scheduleStudioApplications(),push.scheduleStudioApplications()]);
   const initial=await studioMessages();expect(initial).toHaveLength(1);expect(initial[0].eventKey).toBe(studioBacklog);expect(initial[0].path).toBe(studioAdminPath);
   expect(initial[0].deliveries.map(x=>x.subscription?.userId).sort()).toEqual([admin,adminTwo].sort());
   // Demotion after enqueue must be checked at dispatch, not just snapshot creation.
   await db.user.update({where:{id:adminTwo},data:{role:'PARTICIPANT'}});
   await push.processQueue();
   expect(sent.filter(x=>x.path===studioAdminPath).map(x=>x.endpoint)).toEqual([adminOff.endpoint]);
   await new Promise(resolve=>setTimeout(resolve,10));
   const [first,retry]=await Promise.all([studio.submit(actor(applicant,'PARTICIPANT'),that('accepted')),studio.submit(actor(applicant,'PARTICIPANT'),that('accepted'))]);
   expect(first.id).toBe(retry.id);
   const refused=await studio.submit(actor(declinedOwner,'PARTICIPANT'),that('declined'));
   const silent=await studio.submit(actor(optedOut,'PARTICIPANT'),that('silent'));
   const stale=await studio.submit(actor(applicant,'PARTICIPANT'),that('stale'));
   await Promise.all([push.scheduleStudioApplications(),push.scheduleStudioApplications()]);
   for(const app of [first,refused,silent,stale]){
    const messages=(await studioMessages()).filter(m=>m.eventKey===studioRequestPrefix+app.id);
    expect(messages).toHaveLength(1);expect(messages[0].deliveries).toHaveLength(1);
   }
   const race=await Promise.allSettled([studio.decide(actor(admin,'ADMIN'),first.id,{action:'ACCEPT',reason:'PRIVATE REASON'}),
    studio.decide(actor(admin,'ADMIN'),first.id,{action:'ACCEPT',reason:'PRIVATE REASON OTHER'})]);
   expect(race.filter(x=>x.status==='fulfilled')).toHaveLength(1);
   await studio.decide(actor(admin,'ADMIN'),refused.id,{action:'DECLINE',reason:'PRIVATE REJECTION'});
   await studio.decide(actor(admin,'ADMIN'),silent.id,{action:'DECLINE',reason:'PRIVATE SILENT'});
   await studio.decide(actor(admin,'ADMIN'),stale.id,{action:'DECLINE',reason:'PRIVATE STALE'});
   await Promise.all([push.scheduleStudioApplications(),push.scheduleStudioApplications()]);
   const decisions=(await studioMessages()).filter(m=>m.category===studioDecisionCategory);
   expect(decisions.map(m=>m.eventKey).sort()).toEqual([
    studioDecisionPrefix+'accepted:'+first.id,studioDecisionPrefix+'declined:'+refused.id,studioDecisionPrefix+'declined:'+stale.id].sort());
   expect(decisions.find(m=>m.eventKey.endsWith(first.id))?.deliveries.map(d=>d.subscription?.userId)).toEqual([applicant]);
   expect(decisions.find(m=>m.eventKey.endsWith(refused.id))?.deliveries.map(d=>d.subscription?.userId)).toEqual([declinedOwner]);
   // Decision source ownership changes are impossible through product API. Defend even against a re-assigned source row.
   await db.studioApplication.update({where:{id:stale.id},data:{userId:optedOut}});
   const before=sent.length;await push.processQueue();const receipts=sent.slice(before);
   expect(receipts.filter(x=>x.path===studioAdminPath)).toEqual([]); // four formerly pending apps now decided
   expect(receipts.map(x=>[x.endpoint,x.path]).sort()).toEqual([[appSub.endpoint,studioAcceptedPath],[declinedSub.endpoint,studioDeclinedPath]].sort());
   for(const r of receipts){expect(JSON.stringify(r)).not.toContain('PRIVATE');expect(JSON.stringify(r)).not.toContain(marker);}
   await push.scheduleStudioApplications();await push.processQueue();expect(sent.length).toBe(before+2);
   const optedLate=await studio.submit(actor(declinedOwner,'PARTICIPANT'),that('revoked consent'));
   await studio.decide(actor(admin,'ADMIN'),optedLate.id,{action:'DECLINE',reason:'PRIVATE'});
   await push.scheduleStudioApplications();
   await db.pushSubscription.update({where:{id:declinedSub.id},data:{announcements:false}});
   const sentBefore=sent.length;await push.processQueue();expect(sent.length).toBe(sentBefore);
   const history=await push.history(applicant,false);
   expect(history.some(row=>row.category===studioDecisionCategory&&row.path===studioAcceptedPath)).toBe(true);
   expect(history.some(row=>row.category===studioAdminCategory)).toBe(false);
   expect((await push.history(admin,true)).some(row=>row.category===studioAdminCategory)).toBe(true);
   // Disabled template must suppress an already queued delivery; offline venue never schedules a studio event.
   await db.pushSubscription.update({where:{id:declinedSub.id},data:{announcements:true}});
   const disabled=await studio.submit(actor(declinedOwner,'PARTICIPANT'),that('disabled template'));
   await studio.decide(actor(admin,'ADMIN'),disabled.id,{action:'DECLINE',reason:'PRIVATE'});
   const previousLan=process.env.USD_VENUE_LAN_MODE;
   process.env.USD_VENUE_LAN_MODE='true';
   try{await push.scheduleStudioApplications();expect((await studioMessages()).some(m=>m.eventKey.endsWith(disabled.id))).toBe(false);}
   finally{if(previousLan===undefined)delete process.env.USD_VENUE_LAN_MODE;else process.env.USD_VENUE_LAN_MODE=previousLan;}
   await push.scheduleStudioApplications();
   const templates=(await push.listTemplates()).templates.map(t=>t.key==='studioApplicationDeclined'?{...t,enabled:false}:t);
   await db.siteSettings.update({where:{id:'default'},data:{registration:{pushTemplates:templates}}});
   await push.processQueue();expect(sent.length).toBe(sentBefore);
   expect((await db.studioApplication.findUniqueOrThrow({where:{id:aOld.id}})).state).toBe('PENDING');

   // Reopening must deliver source-bound decisions already queued before OFF
   // and those committed by admins during OFF, without replaying older history.
   await db.siteSettings.update({where:{id:'default'},data:{registration:{},navigation:{featureControls:{usdPro:true}}}});
   const flip=(on:boolean)=>db.siteSettings.update({where:{id:'default'},data:{navigation:{featureControls:{usdPro:on}}}});
   const pausedAccept=await studio.submit(actor(applicant,'PARTICIPANT'),that('before pause'));
   const pausedDecline=await studio.submit(actor(declinedOwner,'PARTICIPANT'),that('during pause'));
   const adminPending=await studio.submit(actor(optedOut,'PARTICIPANT'),that('admin pending while paused'));
   await studio.decide(actor(admin,'ADMIN'),pausedAccept.id,{action:'ACCEPT',reason:'PRIVATE'});
   await push.scheduleStudioApplications();
   const acceptedKey=studioDecisionPrefix+'accepted:'+pausedAccept.id;
   const declinedKey=studioDecisionPrefix+'declined:'+pausedDecline.id;
   await flip(false);
   await studio.decide(actor(admin,'ADMIN'),pausedDecline.id,{action:'DECLINE',reason:'PRIVATE'});
   await push.scheduleStudioApplications();
   const held=async()=>await db.pushMessage.findMany({where:{eventKey:{in:[acceptedKey,declinedKey]}},include:{deliveries:true}});
   expect(await held()).toHaveLength(2); // OFF does not consume/discard newly committed source events.
   const beforePause=sent.length;await push.processQueue();
   expect(sent.slice(beforePause).map(r=>r.path)).toEqual([studioAdminPath]); // unaffected admin queue
   expect((await held()).every(m=>m.deliveries.every(d=>d.status==='PENDING'&&d.attempts===0))).toBe(true);
   // Coherently age already queued fixture evidence beyond history retention.
   // Source resolution must predate the durable message; no real records touched.
   const staleMessageTime=new Date(Date.now()-100*86400000);
   await db.studioApplication.update({where:{id:pausedAccept.id},data:{resolvedAt:new Date(+staleMessageTime-1000)}});
   await db.pushMessage.update({where:{eventKey:acceptedKey},data:{createdAt:staleMessageTime}});
   const internal=push as unknown as {pruneHistory:(now?:Date)=>Promise<void>;studioDecisionDeliveryAllowed:()=>Promise<boolean>};
   await internal.pruneHistory();
   expect(await held()).toHaveLength(2);
   await flip(true);
   // Flip OFF at the last preflight, after a durable SENDING lease was claimed.
   const realGate=internal.studioDecisionDeliveryAllowed.bind(push);let checks=0;
   const gate=jest.spyOn(internal,'studioDecisionDeliveryAllowed').mockImplementation(async()=>{
    if(++checks===3)await flip(false);return realGate();
   });
   const afterAdmin=sent.length;
   try{await push.processQueue();}finally{gate.mockRestore();}
   expect(sent.length).toBe(afterAdmin);
   expect((await held()).every(m=>m.deliveries.every(d=>['PENDING','RETRY'].includes(d.status)&&d.attempts===0))).toBe(true);
   await flip(true);
   await Promise.all([push.scheduleStudioApplications(),push.scheduleStudioApplications()]);
   await Promise.all([push.processQueue(),push.processQueue()]);
   expect(sent.slice(afterAdmin).map(r=>[r.endpoint,r.path]).sort()).toEqual([[appSub.endpoint,studioAcceptedPath],[declinedSub.endpoint,studioDeclinedPath]].sort());
   expect((await held()).every(m=>m.deliveries.every(d=>d.status==='PROVIDER_ACCEPTED'&&d.attempts===1))).toBe(true);
   await internal.pruneHistory(); // the aged, now completed receipt is eligible for ordinary cleanup
   expect((await held()).map(m=>m.eventKey)).toEqual([declinedKey]);
   const final=sent.length;await push.scheduleStudioApplications();await push.processQueue();expect(sent.length).toBe(final);
   expect((await db.studioApplication.findUniqueOrThrow({where:{id:adminPending.id}})).state).toBe('PENDING');
  }finally{
   await db.pushMessage.deleteMany({where:{category:{in:[studioAdminCategory,studioDecisionCategory]}}});
   await db.studioApplication.deleteMany({where:{userId:{in:ids}}});
   await db.user.deleteMany({where:{id:{in:ids}}});
   await db.participant.deleteMany({where:{id:{in:participants}}});
   if(settings)await db.siteSettings.update({where:{id:'default'},data:{navigation:settings.navigation as any,registration:settings.registration as any,partners:settings.partners as any,legal:settings.legal as any}});
   else await db.siteSettings.deleteMany({where:{id:'default'}});
   await db.$disconnect();
  }
 },90000);
});
