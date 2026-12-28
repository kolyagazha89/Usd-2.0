import {jest} from '@jest/globals';
import {Prisma} from '../generated/prisma/client';
import {PushService} from './push.service';
import {safePushPath} from './push-endpoint';
import {wikiDecisionCategory,wikiDecisionPath,wikiDecisionEventKey,parseWikiDecisionKey,newWikiDecisions,wikiDecisionStillCurrent} from './wiki-push-events';
const id='7e6f6204-a8af-4829-9db0-0302c2764837',owner='owner-private',key=wikiDecisionEventKey(id,4);
function fixture(){
 const messages=new Map<string,any>(),now=new Date(),calls:{text:string;values:unknown[]}[]=[];
 let enabled=true,current=true,announcements=true,recipient=owner,device=true,role='PARTICIPANT';
 const db:any={siteSettings:{findUnique:jest.fn(async()=>({navigation:{featureControls:{wiki:enabled}},registration:{}}))},
  pushSubscription:{findMany:jest.fn(async()=>announcements&&device?[{id:'dev'}]:[]),findUnique:async()=>device?{userId:recipient,announcements,user:{isActive:true,emailVerifiedAt:now,role}}:null},
  pushMessage:{findUnique:jest.fn(async({where}:any)=>messages.get(where.eventKey)),create:jest.fn(async({data}:any)=>{messages.set(data.eventKey,data);return data})},
  $queryRaw:jest.fn(async(parts:TemplateStringsArray,...values:unknown[])=>{const sql=Prisma.sql(parts as any,...values as any);calls.push({text:sql.text,values:sql.values});
    expect(sql.text).toContain("u.role='PARTICIPANT'");
    if(sql.text.includes('AS "userId"'))return role==='PARTICIPANT'&&current&&!messages.has(key)?[{id,revision:4,userId:owner}]:[];
    return role==='PARTICIPANT'&&current&&recipient===owner&&values.includes(owner)?[{id}]:[];
  }),
  pushDelivery:{findMany:async()=>[{id:'delivery',subscriptionId:'dev',status:'PENDING',attempts:0,message:{id:'message',eventKey:key,category:wikiDecisionCategory,path:wikiDecisionPath,createdAt:now,title:'USD · Решение редакции',body:'Откройте мои статьи'}}],updateMany:jest.fn(async()=>({count:1}))},
  $transaction:async(fn:any)=>fn(db)};
 const transport:any={configured:()=>true,send:jest.fn(async()=>201)};
 return {db,now,calls,transport,service:new PushService(db,transport,{} as never),change:(v:{enabled?:boolean;current?:boolean;announcements?:boolean;recipient?:string;device?:boolean;role?:string})=>{enabled=v.enabled??enabled;current=v.current??current;announcements=v.announcements??announcements;recipient=v.recipient??recipient;device=v.device??device;role=v.role??role}};
}
describe('private Wiki author decision push',()=>{
 it('queues one neutral exact-revision receipt, only to the actual opted-in owner',async()=>{
  const {db,service,transport,now,calls}=fixture();await service.scheduleWikiDecisions(now);await service.scheduleWikiDecisions(now);
  expect(db.pushMessage.create).toHaveBeenCalledTimes(1);expect(transport.send).not.toHaveBeenCalled();
  const data=db.pushMessage.create.mock.calls[0][0].data;
  expect(data).toMatchObject({eventKey:key,category:wikiDecisionCategory,path:wikiDecisionPath,deliveries:{create:[{subscriptionId:'dev'}]}});
  expect(data.title+' '+data.body).not.toMatch(/owner-private|7e6f6204|REJECT|reason/i);
  expect(db.pushSubscription.findMany).toHaveBeenCalledWith({where:{announcements:true,user:{isActive:true,emailVerifiedAt:{not:null}},userId:{in:[owner]}},select:{id:true}});
  expect(calls[0].text).toContain('a.metadata->\'revision\'=to_jsonb(c.revision)');expect(calls[0].text).toContain('WIKI_WITHDRAWN');expect(calls[0].text).toContain('NOT EXISTS');expect(calls[0].text).toContain('LIMIT 100');
  expect(safePushPath(wikiDecisionPath)).toBe(wikiDecisionPath);
 });
 it('does not queue authors whose permanent role cannot use the author cabinet',async()=>{const {db,service,now,change}=fixture();change({role:'ADMIN'});await service.scheduleWikiDecisions(now);expect(db.pushMessage.create).not.toHaveBeenCalled();});
 it('never consumes a decision if no current opted-in device exists',async()=>{
  const {db,service,now,change}=fixture();change({announcements:false});await service.scheduleWikiDecisions(now);expect(db.pushMessage.create).not.toHaveBeenCalled();
  change({announcements:true});await service.scheduleWikiDecisions(now);expect(db.pushMessage.create).toHaveBeenCalledTimes(1);
 });
 it.each([{enabled:false},{current:false},{announcements:false},{recipient:'other'},{device:false},{role:'ADMIN'}])('worker skips stale/private/disabled decision when %j',async(change)=>{
  const {db,service,transport,change:set}=fixture();set(change);await service.processQueue();expect(transport.send).not.toHaveBeenCalled();expect(db.pushDelivery.updateMany).toHaveBeenCalledWith(expect.objectContaining({data:{status:'SKIPPED',leaseUntil:null}}));
 });
 it('worker sends only the neutral notice after exact current source and recipient check',async()=>{
  const {service,transport,calls}=fixture();await service.processQueue();expect(transport.send).toHaveBeenCalledTimes(1);
  const query=calls.find(c=>c.text.includes('SELECT c.id FROM "WikiContribution"'))!;expect(query.values).toContain(owner);expect(query.values).toContain(4);expect(query.text).toContain('a.metadata->\'revision\'=to_jsonb(c.revision)');
  expect(transport.send.mock.calls[0][1]).toMatchObject({title:'USD · Решение редакции',path:wikiDecisionPath});
 });
 it('rejects forged key, noncanonical path and expired message before database scan',async()=>{
  const {db,now,change}=fixture();const message={category:wikiDecisionCategory,eventKey:key,path:wikiDecisionPath,createdAt:now};
  for(const fake of [{eventKey:key+':private'},{eventKey:wikiDecisionEventKey(id,2147483648)},{path:wikiDecisionPath+'&article='+id},{createdAt:new Date(+now-86400001)}])
   expect(await wikiDecisionStillCurrent(db,{...message,...fake},owner,now)).toBe(false);
  expect(parseWikiDecisionKey(key)).toEqual({id,revision:4});expect(db.$queryRaw).not.toHaveBeenCalled();change({enabled:false});expect(await newWikiDecisions(db,now)).toEqual([]);expect(db.$queryRaw).not.toHaveBeenCalled();
 });
});
