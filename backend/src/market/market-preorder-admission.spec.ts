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

test('list by remaining preorder quota before paging; the cursor is exclusive and no physical stock is required',async()=>{
 const env={...process.env};
 try{
  Object.assign(process.env,{USD_MARKET_PILOT_ENABLED:'true',USD_MARKET_SANDBOX_CHECKOUT_ENABLED:'true',USD_SYNTHETIC_CANDIDATE:'true'});
  const limitField={},all=Array.from({length:82},(_,i)=>({id:'offer'+i,skuId:'sku'+String(i).padStart(3,'0'),isActive:true,
   claimed:i<40?5:1,limit:5,plannedOn:'2099-12-01',closesOn:'2099-11-01',sku:{variant:'Тестовый вариант'}}));
  const findMany=jest.fn<any>().mockImplementation(async(args:any)=>{
   expect(args.where).toMatchObject({sku:{productId:'shirt',isActive:true,currency:'RUB',product:{isActive:true}},claimed:{lt:limitField},isActive:true});
   expect(args.where.sku.inventory).toBeUndefined();expect(args.take).toBe(41);expect(args.orderBy).toEqual({skuId:'asc'});
   return all.filter(row=>row.claimed<row.limit&&(!args.where.skuId||row.skuId>args.where.skuId.gt)).slice(0,args.take);
  });
  const db={siteSettings:{findUnique:jest.fn<any>().mockResolvedValue({navigation:{featureControls:{marketPilot:true}}})},marketPreorderOffer:{fields:{limit:limitField},findMany}};
  const service=new MarketPreorderService(db as never);
  const a=await service.publicOffers('shirt');expect(a.items).toHaveLength(40);expect(a.items[0].skuId).toBe('sku040');expect(a.nextAfter).toBe('sku079');
  // Removed cursor row does not invalidate later pages.
  all.splice(79,1);
  const b=await service.publicOffers('shirt',a.nextAfter);expect(b.items.map(row=>row.skuId)).toEqual(['sku080','sku081']);expect(b.nextAfter).toBeUndefined();
  await expect(service.publicOffers('shirt','bad/cursor')).rejects.toMatchObject({status:404});expect(findMany).toHaveBeenCalledTimes(2);
 }finally{process.env=env}
});
