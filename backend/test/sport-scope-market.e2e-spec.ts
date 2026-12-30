import {BadRequestException} from '@nestjs/common';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import type {Prisma} from '../src/generated/prisma/client';
import {PrismaService} from '../src/prisma/prisma.service';
import {sandboxPickupEvent} from '../src/market/market-sandbox-event';
import {activeEventPickupScope} from '../src/market/market-event-pickup.policy';
import {MarketSandboxService} from '../src/market/market-sandbox.service';
import {MarketDeskService} from '../src/market/market-desk.service';
import {readMarketStorefront} from '../src/market/market-storefront-policy';
import {SiteSettingsService} from '../src/site-settings/site-settings.service';

const suite=process.env.USD_SPORT_SCOPE_TEST==='1'?describe:describe.skip;
suite('Market event series scope on disposable PostgreSQL 18',()=>{
 const flags={
  USD_MARKET_PILOT_ENABLED:'true',USD_MARKET_SANDBOX_CHECKOUT_ENABLED:'true',USD_SYNTHETIC_CANDIDATE:'true',
  USD_MARKET_SYNTHETIC_PICKUP_PROOF_ENABLED:'true',USD_MARKET_SYNTHETIC_PICKUP_STAGE_ID:'',
  USD_MARKET_STOCK_OPERATIONS_ENABLED:'false',USD_VENUE_LAN_MODE:'false',
 };
 const previous=Object.fromEntries(Object.keys(flags).map(key=>[key,process.env[key]]));
 let db:PrismaService;
 const warehouseId='market-scope-warehouse',ownerId='market-scope-owner',adminId='market-scope-admin';

 beforeAll(async()=>{
  const url=new URL(process.env.DATABASE_URL??'');
  if(!['postgresql:','postgres:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)
     ||url.pathname!=='/usd_country_scope_test'||url.search||url.hash)
   throw new Error('Empty loopback usd_country_scope_test database required');
  db=new PrismaService();
  const [version]=await db.$queryRaw<{number:string}[]>`SELECT current_setting('server_version_num') AS number`;
  if(Number(version.number)<180000||Number(version.number)>=190000||
    await db.user.count()||await db.participant.count()||await db.stage.count()||await db.season.count()||
    await db.marketWarehouse.count()||await db.marketOrder.count()||await db.marketCommercialOrder.count()||
    await db.marketInventory.count()||await db.marketStockMovement.count())
   throw new Error('Empty PostgreSQL 18 fixture required');
  Object.assign(process.env,flags);
 },30000);
 afterAll(async()=>{
  try{if(db)await db.$disconnect()}finally{
   for(const [key,value] of Object.entries(previous)){
    if(value===undefined)delete process.env[key];else process.env[key]=value;
   }
  }
 });

 // The locked SQL templates are checked directly against the migrated database.
 // The test executes the exact static text from source with bound synthetic values;
 // no SQL copied into this fixture and no arbitrary input accepted.
 function sourceQuery(file:string,marker:string,bindings:Record<string,string|Date|boolean>){
  const source=readFileSync(resolve(process.cwd(),'src','market',file),'utf8');
  const chunks=[...source.matchAll(/`([^`]*)`/g)].map(m=>m[1]).filter(x=>x.trim().startsWith('SELECT')&&x.includes(marker));
  if(chunks.length!==1)throw new Error('Expected exactly one static SQL template in '+file);
  const values:(string|Date|boolean)[]=[];
  const sql=chunks[0].replace(/\$\{([^}]+)\}/g,(_,name:string)=>{
   if(!Object.hasOwn(bindings,name))throw new Error('Unexpected SQL interpolation '+name+' in '+file);
   values.push(bindings[name]);return '$'+values.length;
  });
  return {sql,values};
 }
 async function exactSQL(tx:Prisma.TransactionClient,file:string,marker:string,bindings:Record<string,string|Date|boolean>){
  const {sql,values}=sourceQuery(file,marker,bindings);
  return tx.$queryRawUnsafe<Record<string,unknown>[]>(sql,...values);
 }

 it('allows only RU/legacy event offers and locks; preserves already paid orders and warehouse pickup',async()=>{
  // All fixture rows, flags, and settings writes roll back, including failed assertions.
  const rollback=new Error('Rollback synthetic fixture');
  const stageIds={legacy:'market-scope-legacy',ru:'market-scope-ru',kz:'market-scope-kz',int:'market-scope-int',cancelled:'market-scope-cancelled',deleted:'market-scope-deleted',completed:'market-scope-completed'};
  try{
   await db.$transaction(async tx=>{
    const scopes=[null,'RU','KZ','INT'] as const;
    const keys=['legacy','ru','kz','int'] as const;
    const now=new Date('2099-06-01T00:00:00Z');
    await tx.marketWarehouse.create({data:{id:warehouseId,name:'Synthetic warehouse',isActive:true}});
    await tx.user.createMany({data:[
     {id:ownerId,email:'market-scope-owner@example.invalid',passwordHash:'synthetic-fixture',emailVerifiedAt:now,role:'PARTICIPANT'},
     {id:adminId,email:'market-scope-admin@example.invalid',passwordHash:'synthetic-fixture',emailVerifiedAt:now,role:'ADMIN'},
    ]});
    for(const [i,key] of keys.entries()){
     const season=await tx.season.create({data:{name:'Synthetic Market scope '+key,year:2190+i,seriesCode:scopes[i]}});
     await tx.stage.create({data:{id:stageIds[key],name:'Synthetic '+key,seasonId:season.id,stageNumber:1,date:now,status:'PUBLISHED',
      hostCountryCode:key==='ru'?'KZ':'RU'}});
     if(key==='ru'){
      await tx.stage.createMany({data:[
       {id:stageIds.cancelled,name:'Synthetic cancelled',seasonId:season.id,stageNumber:2,date:now,status:'CANCELLED'},
       {id:stageIds.deleted,name:'Synthetic deleted',seasonId:season.id,stageNumber:3,date:now,status:'PUBLISHED',isDeleted:true},
       {id:stageIds.completed,name:'Synthetic completed',seasonId:season.id,stageNumber:4,date:now,status:'COMPLETED'},
      ]});
     }
    }
    await tx.competitionSeries.updateMany({where:{code:{in:['KZ','INT']}},data:{isEnabled:true}});
    const freshMarket={eventPickup:{stageId:stageIds.legacy,warehouseId}};
    await tx.siteSettings.upsert({where:{id:'default'},update:{navigation:{featureControls:{marketPilot:true}},market:freshMarket},create:{
     id:'default',branding:{},homepage:{},stream:{},liveResults:{},navigation:{featureControls:{marketPilot:true}},contacts:{},
     social:{},seo:{},legal:{},footer:{},registration:{},market:freshMarket,
    }});
    const buyer={sub:ownerId,role:'PARTICIPANT'} as const,admin={sub:adminId,role:'ADMIN'} as const;
    const stageDb=tx as unknown as PrismaService;
    const sandbox=new MarketSandboxService(stageDb);
    const desk=new MarketDeskService(stageDb);
    // The CMS service's transaction callback uses the already-open real fixture transaction,
    // keeping all database writes behind the outer rollback rather than faking ORM results.
    const cms=new SiteSettingsService({$transaction:(fn:(client:Prisma.TransactionClient)=>unknown)=>fn(tx)} as unknown as PrismaService);
    await tx.marketIssueGrant.createMany({data:keys.map(key=>({userId:ownerId,warehouseId,method:'EVENT',eventRef:stageIds[key],expiresAt:new Date('2099-07-01')}))});
    for(const [key,stageId] of Object.entries(stageIds)){
     const allowed=key==='legacy'||key==='ru';
     // Legacy desk administration supports completed RU stages, independently
     // of the PUBLISHED-only CMS/QR/provider admission rule. The fixture has
     // no completed-stage grant, so buyer eligibility still remains false.
     const deskAvailable=allowed||key==='completed';
     const check=(gate:string,actual:unknown,expected:unknown)=>expect({stage:key,gate,value:actual}).toEqual({stage:key,gate,value:expected});
     const selection={stageId,warehouseId};
     const config=readMarketStorefront({eventPickup:selection});
     process.env.USD_MARKET_SYNTHETIC_PICKUP_STAGE_ID=stageId;
     await tx.siteSettings.update({where:{id:'default'},data:{market:{eventPickup:selection}}});
     // Real service calls exercise preview and write-admission with actual Prisma and PostgreSQL.
     for(const mode of ['simulation','simulation-write','provider-preview','provider-write'] as const){
      const event=await sandboxPickupEvent(tx,config,warehouseId,mode);check(mode,event?.id??null,allowed?stageId:null);
     }
     for(const locked of [false,true])check('active pickup locked='+locked,(await activeEventPickupScope(tx,locked))?.stageId??null,allowed?stageId:null);
     check('buyer desk grant',(await desk.eligibility(buyer)).enabled,allowed);
     check('admin desk availability',(await desk.list(admin)).eventAvailable,deskAvailable);
     const deskRows=await exactSQL(tx,'market-desk.service.ts',"g.status IN ('PUBLISHED','COMPLETED')",{eventRef:stageId});
     check('desk grant stage lock',deskRows.length,deskAvailable?1:0);
     // Real database query text for the remaining private admission helpers, without authorizing any payment or stock action.
     const cases=[
      ['market-sandbox-event.ts',{stageId,warehouseId},'CROSS JOIN "MarketWarehouse" w'],
      ['market-reservation.service.ts',{receivingStageId:stageId},'FROM "Stage"'],
      ['market-event-pickup.policy.ts',{'scope.stageId':stageId},'FROM "Stage"'],
      ['market-commercial-order.service.ts',{stageId},'FROM "Stage"'],
      ['market-commercial-fulfillment.service.ts',{'scope.stageId':stageId},'FROM "Stage"'],
     ] as const;
     for(const [file,bindings,marker] of cases){
      const rows=await exactSQL(tx,file,marker,bindings as Record<string,string>);
      check(file,rows.length,allowed?1:0);
     }
     // The new simulation-write SQL has its own exact marker/bindings.
     // An environment-only legacy completed stage is deliberately allowed,
     // but configured CMS and all provider requests stay PUBLISHED-only.
     for(const fallback of [false,true]){
      const eligible=allowed||(fallback&&key==='completed');
      const rows=await exactSQL(tx,'market-sandbox-event.ts',"g.status='COMPLETED'",{stageId,'!pickup':fallback});
      check('simulation-write SQL fallback='+fallback,rows.length,eligible?1:0);
      const cfg=fallback?readMarketStorefront({}):config;
      for(const mode of ['simulation','simulation-write'] as const)
       check(mode+' fallback='+fallback,(await sandboxPickupEvent(tx,cfg,warehouseId,mode))?.id??null,eligible?stageId:null);
     }
     check('provider no CMS',await sandboxPickupEvent(tx,readMarketStorefront({}),warehouseId,'provider-write'),null);
     check('simulation explicit disable',await sandboxPickupEvent(tx,readMarketStorefront({eventPickup:null}),warehouseId,'simulation-write'),null);
    }
    expect((await sandbox.pickupSettingsOptions()).stages.map(row=>row.id).sort()).toEqual([stageIds.legacy,stageIds.ru].sort());
    await tx.siteSettings.update({where:{id:'default'},data:{market:freshMarket}});
    for(const key of ['kz','int'] as const){
     const settings=(await cms.getAdmin()).settings as any;
     await expect(cms.update({market:{...settings.market,eventPickup:{stageId:stageIds[key],warehouseId}},_marketRevision:settings._marketRevision} as any,adminId)).rejects.toBeInstanceOf(BadRequestException);
     expect((await tx.siteSettings.findUniqueOrThrow({where:{id:'default'}})).market).toMatchObject(freshMarket);
    }
    const settings=(await cms.getAdmin()).settings as any;
    await cms.update({market:{...settings.market,eventPickup:{stageId:stageIds.ru,warehouseId}},_marketRevision:settings._marketRevision} as any,adminId);
    expect((await tx.siteSettings.findUniqueOrThrow({where:{id:'default'}})).market).toMatchObject({eventPickup:{stageId:stageIds.ru,warehouseId}});

    // Inert paid rows solely for the scope-selection SQL. No merchant/payment dispatch,
    // no stock movement, and no fabricated provider evidence outside this rolled-back fixture.
    for(const [i,key] of [...keys,'pickup'].entries()){
     const stageId=key==='pickup'?null:stageIds[key];
     const orderId='market-scope-paid-'+key,receiptId='market-scope-receipt-'+key;
     await tx.marketCommercialOrder.create({data:{
      id:orderId,ownerId,warehouseId,warehouseLabel:'Synthetic warehouse',receivingMethod:stageId?'EVENT':'PICKUP',stageId,
      locationLabel:'Synthetic event',requestKey:randomUUID(),requestDigest:'0'.repeat(64),state:'FUNDS_CONFIRMED',
      goodsMinor:1000,feeMinor:0,totalMinor:1000,createdAt:now,expiresAt:new Date('2099-06-02'),paidAt:now,
     }});
     await tx.marketCommercialFiscalReceipt.create({data:{
      id:receiptId,orderId,kind:'PREPAYMENT',shopId:'synthetic',paymentId:orderId,providerReceiptId:receiptId,
      snapshotDigest:'0'.repeat(64),amountMinor:1000,registeredAt:now,fiscalStorageNumber:'1000',
      fiscalDocumentNumber:String(i+1),fiscalAttribute:'1',
     }});
     await tx.marketCommercialFulfillment.create({data:{orderId,prepaymentReceiptId:receiptId,prepaymentState:'REGISTERED',checkedAt:now,assembledAt:now}});
    }
    const before=await tx.marketCommercialOrder.findMany({select:{id:true,state:true,stageId:true,totalMinor:true},orderBy:{id:'asc'}});
    const candidates=await exactSQL(tx,'market-commercial-fulfillment.service.ts','SELECT o."warehouseId",o."stageId" FROM "MarketCommercialOrder" o',{'actor.sub':ownerId,now:new Date('2099-06-03')});
    expect(candidates.map(row=>row.stageId).sort()).toEqual([null,stageIds.legacy,stageIds.ru].sort());
    expect(await tx.marketCommercialOrder.findMany({select:{id:true,state:true,stageId:true,totalMinor:true},orderBy:{id:'asc'}})).toEqual(before);
    expect(before).toHaveLength(5);expect(await tx.marketStockMovement.count()).toBe(0);
    throw rollback;
   },{maxWait:10000,timeout:60000});
   throw new Error('Expected disposable fixture rollback');
  }catch(error){if(error!==rollback)throw error}
  expect(await db.season.count()).toBe(0);expect(await db.marketCommercialOrder.count()).toBe(0);expect(await db.marketStockMovement.count()).toBe(0);
 },90000);
});
