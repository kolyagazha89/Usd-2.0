import {jest} from '@jest/globals';
import {MarketPreorderService} from './market-preorder.service';

test('closed Market hides preorder offers and rejects stale submissions after the settings lock',async()=>{
 const env={...process.env};
 try{
  Object.assign(process.env,{USD_MARKET_PILOT_ENABLED:'true',USD_MARKET_SANDBOX_CHECKOUT_ENABLED:'true',USD_SYNTHETIC_CANDIDATE:'true'});
  let enabled=true;
  const tx={
   $executeRaw:jest.fn<any>().mockImplementation(async(parts:TemplateStringsArray)=>{
    expect(parts.join('?')).toContain("pg_advisory_xact_lock_shared(hashtext('usd-site-settings'))");enabled=false;return 0;
   }),
   siteSettings:{findUnique:jest.fn<any>().mockImplementation(async()=>({navigation:{featureControls:{marketPilot:enabled}}}))},
   $queryRaw:jest.fn<any>(),marketPreorderOffer:{findMany:jest.fn<any>(),updateMany:jest.fn<any>()},
   marketPreorderRequest:{create:jest.fn<any>()},
  };
  const db={...tx,$transaction:jest.fn<any>().mockImplementation(async run=>run(tx))};
  const service=new MarketPreorderService(db as never);
  await expect(service.request({sub:'buyer',role:'PARTICIPANT'} as never,{offerId:'offer',quantity:1,requestKey:'a'})).rejects.toMatchObject({status:404});
  expect(tx.$queryRaw).not.toHaveBeenCalled();expect(tx.marketPreorderRequest.create).not.toHaveBeenCalled();
  await expect(service.publicOffers('product')).resolves.toEqual({simulation:true,items:[]});
  expect(tx.marketPreorderOffer.findMany).not.toHaveBeenCalled();expect(tx.marketPreorderOffer.updateMany).not.toHaveBeenCalled();
 }finally{process.env=env}
});
