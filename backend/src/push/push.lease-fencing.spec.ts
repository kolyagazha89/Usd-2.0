import {jest} from '@jest/globals';
import {PushService} from './push.service';

function deferred<T>(){
  let resolve!: (value:T)=>void;
  let reject!: (error:unknown)=>void;
  const promise=new Promise<T>((res,rej)=>{resolve=res;reject=rej;});
  return {promise,resolve,reject};
}
const same=(a:any,b:any)=>a instanceof Date&&b instanceof Date?+a===+b:a===b;
function matches(value:any,filter:any):boolean{
  if(filter&&typeof filter==='object'&&!(filter instanceof Date)){
    return Object.entries(filter).every(([op,v])=>op==='equals'?same(value,v):
      op==='lt'?value!=null&&value<v!:op==='lte'?value!=null&&value<=v!:false);
  }
  return same(value,filter);
}
function fixture(){
  const time=new Date();
  const subscription:any={id:'device',userId:'user',endpoint:'https://synthetic.example',p256dh:'key',auth:'auth',
    announcements:true,updatedAt:time,user:{isActive:true,emailVerifiedAt:time}};
  let activeSubscription:any={...subscription};
  const row:any={id:'delivery',subscriptionId:subscription.id,status:'PENDING',attempts:0,leaseUntil:null,nextAttemptAt:time,
    message:{id:'message',eventKey:'announcement:fixture',category:'announcements',title:'USD',body:'fixture',path:'/',createdAt:time}};
  const updateMany=jest.fn(async({where,data}:any)=>{
    if(!Object.entries(where).every(([key,filter])=>matches(row[key],filter)))return {count:0};
    for(const [key,value] of Object.entries(data) as any[]){
      row[key]=typeof value==='object'&&value!==null&&'increment' in value?row[key]+value.increment:
        typeof value==='object'&&value!==null&&'decrement' in value?row[key]-value.decrement:value;
    }
    return {count:1};
  });
  const deleteMany=jest.fn(async({where}:any)=>{
    if(!activeSubscription||!Object.entries(where).every(([key,value])=>same(activeSubscription[key],value)))return {count:0};
    activeSubscription=null;return {count:1};
  });
  const db:any={
    pushDelivery:{findMany:async()=>['PENDING','RETRY'].includes(row.status)&&row.nextAttemptAt<=new Date()||row.status==='SENDING'&&row.leaseUntil<new Date()?[{...row}]:[],updateMany},
    pushSubscription:{findUnique:jest.fn(async()=>activeSubscription?{...activeSubscription}:null),deleteMany},
    $queryRaw:jest.fn(async(_template:TemplateStringsArray,id:string)=>activeSubscription?.id===id?[{id}]:[]),
  };
  db.$transaction=async(fn:any)=>fn(db);
  const service=(send:any)=>new PushService(db,{configured:()=>true,send} as any,{} as any);
  return {row,db,service,updateMany,deleteMany,refresh:()=>{activeSubscription={...subscription,updatedAt:new Date()};},subscription:()=>activeSubscription,remove:()=>{activeSubscription=null;}};
}
describe('PUSH queue leased attempt fencing',()=>{
  beforeEach(()=>{jest.useFakeTimers();jest.setSystemTime(new Date('2026-12-26T14:00:00Z'));});
  afterEach(()=>jest.useRealTimers());

  it.each(['accepted','expired','retry'])('does not let a stale worker overwrite the new owner with %s or revoke its subscription',async(outcome)=>{
    const f=fixture(),pending=deferred<number>(),entered=deferred<void>();
    const oldSend=jest.fn(async()=>{entered.resolve();return pending.promise;});
    const oldWork=f.service(oldSend).processQueue();
    await entered.promise;
    expect(f.row.attempts).toBe(1);
    jest.setSystemTime(new Date(Date.now()+121000));
    const newSend=jest.fn(async()=>201);
    await f.service(newSend).processQueue();
    expect(f.row).toMatchObject({status:'PROVIDER_ACCEPTED',attempts:2,lastStatusCode:201});
    if(outcome==='accepted')pending.resolve(202);
    else pending.reject(Object.assign(new Error('provider'),{statusCode:outcome==='expired'?410:429}));
    await oldWork;
    expect(f.row).toMatchObject({status:'PROVIDER_ACCEPTED',attempts:2,lastStatusCode:201});
    expect(f.deleteMany).not.toHaveBeenCalled();
    expect(f.subscription()).not.toBeNull();
    expect(f.updateMany.mock.calls.some(([call])=>call.where.attempts===1&&call.where.status==='SENDING'&&call.data.status!==undefined)).toBe(true);
  });

  it('does not contact the provider if ownership changed during a slow eligibility read',async()=>{
    const f=fixture(),entered=deferred<void>(),eligibility=deferred<any>();
    f.db.pushSubscription.findUnique.mockImplementationOnce(async()=>{entered.resolve();return eligibility.promise;});
    const oldSend=jest.fn(async()=>201);
    const oldWork=f.service(oldSend).processQueue();
    await entered.promise;
    jest.setSystemTime(new Date(Date.now()+121000));
    const newSend=jest.fn(async()=>201);
    await f.service(newSend).processQueue();
    eligibility.resolve(f.subscription());
    await oldWork;
    expect(newSend).toHaveBeenCalledTimes(1);
    expect(oldSend).not.toHaveBeenCalled();
    expect(f.row.attempts).toBe(2);
  });

  it('preserves a refreshed subscription even when the current leased device attempt returns 410',async()=>{
    const f=fixture(),entered=deferred<void>(),pending=deferred<number>();
    const work=f.service(async()=>{entered.resolve();return pending.promise;}).processQueue();
    await entered.promise;
    jest.setSystemTime(new Date(Date.now()+1000));f.refresh();
    pending.reject(Object.assign(new Error('expired'),{statusCode:410}));
    await work;
    expect(f.row.status).toBe('EXPIRED');
    expect(f.deleteMany).toHaveBeenCalledTimes(1);
    expect(f.subscription()).not.toBeNull();
  });

  it('revokes an unchanged expired subscription only on successful leased completion',async()=>{
    const f=fixture();
    await f.service(async()=>{throw Object.assign(new Error('expired'),{statusCode:410});}).processQueue();
    expect(f.row.status).toBe('EXPIRED');
    expect(f.subscription()).toBeNull();
    expect(f.db.$queryRaw).toHaveBeenCalledTimes(1);
    expect(f.db.$queryRaw.mock.calls[0][0].join('?')).toContain('SELECT id FROM "PushSubscription" WHERE id=? FOR UPDATE');
    expect(f.db.$queryRaw.mock.calls[0][1]).toBe('device');
    const terminalCall=f.updateMany.mock.calls.findIndex(([call])=>call.data.status==='EXPIRED');
    expect(f.db.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(f.updateMany.mock.invocationCallOrder[terminalCall]);
    expect(f.updateMany.mock.invocationCallOrder[terminalCall]).toBeLessThan(f.deleteMany.mock.invocationCallOrder[0]);
  });

  it('does not revoke anything if the subscription vanished before acquiring the expiration lock',async()=>{
    const f=fixture(),entered=deferred<void>(),pending=deferred<number>();
    const work=f.service(async()=>{entered.resolve();return pending.promise;}).processQueue();
    await entered.promise;
    f.remove();
    pending.reject(Object.assign(new Error('expired'),{statusCode:410}));
    await work;
    expect(f.row.status).toBe('EXPIRED');
    expect(f.db.$queryRaw).toHaveBeenCalledTimes(1);
    expect(f.deleteMany).not.toHaveBeenCalled();
  });

  it('does not misclassify a database write failure after accepted provider delivery as a provider retry',async()=>{
    const f=fixture();
    const update=f.updateMany.getMockImplementation()!;
    f.updateMany.mockImplementation(async(call:any)=>{
      if(call.data.status==='PROVIDER_ACCEPTED')throw new Error('database unavailable');
      return update(call);
    });
    const send=jest.fn(async()=>201);
    await expect(f.service(send).processQueue()).rejects.toThrow('database unavailable');
    expect(send).toHaveBeenCalledTimes(1);
    expect(f.row.status).toBe('SENDING');
    expect(f.updateMany.mock.calls.some(([call])=>call.data.status==='RETRY')).toBe(false);
  });
});
