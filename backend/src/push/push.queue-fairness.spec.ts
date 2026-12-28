import {jest} from '@jest/globals';
import {PushService} from './push.service';

describe('PUSH queue fairness under category-specific failures',()=>{
  it('continues ordinary delivery when 50 older sport deliveries cannot be revalidated',async()=>{
    const now=new Date();
    const message={id:'ordinary-message',eventKey:'announcement:ordinary',category:'announcements',
      title:'ordinary',body:'body',path:'/',createdAt:now};
    const ordinary={id:'ordinary',subscriptionId:'s1',status:'PENDING',attempts:0,message};
    const sports=Array.from({length:50},(_,i)=>({...ordinary,id:'sport'+i,message:{...message,eventKey:'sport:'+i}}));
    const findMany=jest.fn<(...args:any[])=>Promise<any>>().mockResolvedValueOnce(sports).mockResolvedValueOnce([ordinary]);
    const updateMany=jest.fn<(...args:any[])=>Promise<any>>().mockResolvedValue({count:1});
    const send=jest.fn<(...args:any[])=>Promise<number>>().mockResolvedValue(201);
    const db:any={pushDelivery:{findMany,updateMany},
      pushSubscription:{findUnique:async()=>({id:'s1',endpoint:'https://synthetic.example',p256dh:'key',auth:'key',
        announcements:true,user:{isActive:true,emailVerifiedAt:now}})}};
    const service=new PushService(db,{configured:()=>true,send} as any,{} as any);
    jest.spyOn(service as any,'sportRecipients').mockResolvedValue(null);
    await service.processQueue();
    expect(findMany).toHaveBeenCalledTimes(2);
    expect(findMany.mock.calls[1][0].where.message.eventKey).toEqual({not:{startsWith:'sport:'}});
    expect(updateMany.mock.calls.filter(([call])=>call.data.status==='SENDING')).toHaveLength(1);
    expect(updateMany.mock.calls[0][0].where.id).toBe('ordinary');
    expect(send).toHaveBeenCalledTimes(1);
    expect(updateMany).toHaveBeenCalledWith(expect.objectContaining({where:expect.objectContaining({id:'ordinary',status:'SENDING',attempts:1,leaseUntil:expect.any(Date)}),data:expect.objectContaining({status:'PROVIDER_ACCEPTED'})}));
  });
});
