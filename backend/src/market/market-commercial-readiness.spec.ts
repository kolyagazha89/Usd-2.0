import {jest} from '@jest/globals';
import {MarketCommercialReadinessController} from './market-commercial-readiness.controller';

test('setup is redacted, verified admin-only and never opens sales from static configuration',async()=>{
 const old={...process.env};
 try{
  Object.assign(process.env,{NODE_ENV:'production',USD_MARKET_STOCK_OPERATIONS_ENABLED:'true',USD_YK_LIVE_SECRET:'live_PRIVATE_fixture',USD_CDEK_LIVE_CLIENT_SECRET:'fixture-private-secret'});
  delete process.env.USD_MARKET_COMMERCIAL_ENABLED;
  const db={user:{findFirst:jest.fn<any>().mockResolvedValue(null)}},catalog={status:jest.fn<any>().mockResolvedValue({storefrontOpen:false})};
  const controller=new MarketCommercialReadinessController(db as any,catalog as any);
  await expect(controller.status({user:{role:'PARTICIPANT',sub:'buyer'}} as any)).rejects.toMatchObject({status:403});
  await expect(controller.status({user:{role:'ADMIN',sub:'inactive'}} as any)).rejects.toMatchObject({status:403});
  expect(catalog.status).not.toHaveBeenCalled();
  db.user.findFirst.mockResolvedValueOnce({id:'admin'});
  const result=await controller.status({user:{role:'ADMIN',sub:'admin'}} as any);
  expect(result).toMatchObject({acceptedContract:false,storefrontOpen:false,externalVerified:false});
  expect(JSON.stringify(result)).not.toMatch(/PRIVATE_fixture|fixture-private-secret/);
 }finally{for(const key of Object.keys(process.env))if(!(key in old))delete process.env[key];Object.assign(process.env,old);}
});
