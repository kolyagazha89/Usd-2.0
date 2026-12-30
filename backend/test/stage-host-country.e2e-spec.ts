import {describe,it,expect} from '@jest/globals';
import {PrismaService} from '../src/prisma/prisma.service';
import {CompetitionContextsService} from '../src/competition-contexts/competition-contexts.service';

const suite=process.env.USD_SPORT_SCOPE_TEST==='1'?describe:describe.skip;
suite('explicit stage host configuration on disposable PostgreSQL 18',()=>{
 it('assigns exact RU and disabled national draft host, audits once, rejects an exported stage, and never enables a country',async()=>{
  const url=new URL(process.env.DATABASE_URL??'');
  if(!['postgresql:','postgres:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)||url.pathname!=='/usd_country_scope_test'||url.search||url.hash)throw Error('Use an empty disposable loopback database');
  const db=new PrismaService(),rollback=new Error('Synthetic host country rollback'),originalLan=process.env.USD_VENUE_LAN_MODE;
  try{
   await db.$connect();const [version]=await db.$queryRaw<{version:string}[]>`SELECT current_setting('server_version_num') AS version`;
   if(!version.version.startsWith('18')||await db.season.count()||await db.stage.count()||await db.participant.count())throw Error('Empty PostgreSQL 18 fixture required');
   delete process.env.USD_VENUE_LAN_MODE;
   try{
    await db.$transaction(async tx=>{
     const fixtureDb=new Proxy(tx as object,{get(target,key){if(key==='$transaction')return (fn:(inner:typeof tx)=>unknown)=>fn(tx);return Reflect.get(target,key,target);}}) as unknown as PrismaService;
     const svc=new CompetitionContextsService(fixtureDb),prefix='host-country-native';
     const admin=await tx.user.create({data:{id:prefix+'-admin',email:'host-native@example.invalid',passwordHash:'synthetic-fixture-only',role:'ADMIN',emailVerifiedAt:new Date()}});
     const actor={sub:admin.id,role:'ADMIN' as const,sportAuthorityMode:'LEGACY_RU' as const};
     const ru=await tx.season.create({data:{id:prefix+'-ru',name:'Synthetic RU',year:2194,seriesCode:'RU'}});
     const stage=await tx.stage.create({data:{id:prefix+'-stage',seasonId:ru.id,name:'Synthetic stage',stageNumber:1,date:new Date('2194-01-01'),status:'DRAFT'}});
     const input={expectedSeasonId:ru.id,expectedSeriesCode:'RU',expectedHostCountryCode:null,hostCountryCode:'RU'};
     await expect(svc.getStageHostCountry(actor,stage.id)).resolves.toMatchObject({canChange:true,hostCountryCode:null,eligibleCountry:{code:'RU'}});
     await expect(svc.setStageHostCountry(actor,stage.id,input)).resolves.toMatchObject({stageId:stage.id,hostCountryCode:'RU'});
     await expect(svc.setStageHostCountry(actor,stage.id,input)).rejects.toMatchObject({response:{code:'STAGE_HOST_CONTEXT_CHANGED'}});
     await expect(svc.setStageHostCountry(actor,stage.id,{...input,expectedHostCountryCode:'RU'})).resolves.toMatchObject({hostCountryCode:'RU'});
     await expect(svc.getStageHostCountry(actor,stage.id)).resolves.toMatchObject({canChange:false,hostCountryCode:'RU',reasonCode:'STAGE_HOST_ALREADY_CONFIGURED'});
     expect(await tx.auditLog.count({where:{entityId:stage.id,action:'STAGE_HOST_COUNTRY_CONFIGURED'}})).toBe(1);
     const exported=await tx.stage.create({data:{id:prefix+'-exported',seasonId:ru.id,name:'Synthetic exported stage',stageNumber:2,date:new Date('2194-01-02'),status:'DRAFT'}});
     await tx.venueSyncAuthorization.create({data:{stageId:exported.id,baselineSha256:'a'.repeat(64),tokenHash:'b'.repeat(64),expiresAt:new Date('2194-01-03')}});
     await expect(svc.setStageHostCountry(actor,exported.id,input)).rejects.toMatchObject({response:{code:'STAGE_HOST_HISTORY_PROTECTED'}});
     expect((await tx.stage.findUniqueOrThrow({where:{id:exported.id}})).hostCountryCode).toBeNull();
     // Three independently stored commercial/sandbox links, all without
     // a MarketOrder.receivingStageId for the related stage.
     const buyer=await tx.user.create({data:{id:prefix+'-buyer',email:'host-native-buyer@example.invalid',passwordHash:'synthetic-fixture-only',role:'PARTICIPANT',emailVerifiedAt:new Date()}});
     const warehouse=await tx.marketWarehouse.create({data:{id:prefix+'-warehouse',name:'Synthetic warehouse',isActive:true}});
     const linked=await Promise.all(['checkout','commercial-proof','operator-grant'].map((suffix,index)=>tx.stage.create({data:{id:prefix+'-'+suffix,seasonId:ru.id,name:'Synthetic '+suffix,stageNumber:index+3,date:new Date('2194-01-03'),status:'DRAFT'}})));
     const marketOrder=await tx.marketOrder.create({data:{id:prefix+'-order',userId:buyer.id,warehouseId:warehouse.id,requestKey:'a4633588-91fe-4820-80d5-107c568b7d46',state:'HELD',receivingMethod:'PICKUP',receivingStageId:null,currency:'RUB',totalMinor:100,expiresAt:new Date('2194-01-04')}});
     await tx.marketSandboxCheckout.create({data:{orderId:marketOrder.id,method:'EVENT',eventId:linked[0].id,warehouseId:warehouse.id,locationLabel:'Synthetic event',goodsMinor:100,feeMinor:0,totalMinor:100,currency:'RUB'}});
     // Even expired proofs and revoked grants are retained stage history.
     // Use actual two-minute proof lifetime and coherent grant timestamps.
     const historyAt=new Date(Date.now()-120_000);
     await tx.marketCommercialPickupProof.create({data:{ownerId:buyer.id,warehouseId:warehouse.id,stageId:linked[1].id,digest:'c'.repeat(64),createdAt:historyAt,expiresAt:new Date(historyAt.getTime()+60_000)}});
     await tx.marketIssueGrant.create({data:{userId:buyer.id,warehouseId:warehouse.id,method:'EVENT',eventRef:linked[2].id,createdAt:historyAt,expiresAt:new Date(historyAt.getTime()+86_400_000),revokedAt:new Date()}});
     for(const bound of linked){
      await expect(svc.getStageHostCountry(actor,bound.id)).resolves.toMatchObject({canChange:false,reasonCode:'STAGE_HOST_HISTORY_PROTECTED'});
      await expect(svc.setStageHostCountry(actor,bound.id,input)).rejects.toMatchObject({response:{code:'STAGE_HOST_HISTORY_PROTECTED'}});
      expect((await tx.stage.findUniqueOrThrow({where:{id:bound.id}})).hostCountryCode).toBeNull();
     }
     await svc.createDraft(actor,{countryCode:'JP',countryName:'Synthetic Japan',currencyCode:'JPY',locales:['ja-JP'],seriesCode:'USD_JP_NATIVE',seriesName:'Synthetic Japan series'});
     const jp=await tx.season.create({data:{id:prefix+'-jp',name:'Synthetic JP',year:2195,seriesCode:'USD_JP_NATIVE'}});
     const jpStage=await tx.stage.create({data:{id:prefix+'-jp-stage',seasonId:jp.id,name:'Synthetic JP stage',stageNumber:1,date:new Date('2195-01-01'),status:'DRAFT'}});
     await expect(svc.setStageHostCountry(actor,jpStage.id,{expectedSeasonId:jp.id,expectedSeriesCode:'USD_JP_NATIVE',expectedHostCountryCode:null,hostCountryCode:'JP'})).resolves.toMatchObject({seriesCode:'USD_JP_NATIVE',hostCountryCode:'JP'});
     expect((await tx.country.findUniqueOrThrow({where:{code:'JP'}})).isEnabled).toBe(false);
     expect((await tx.competitionSeries.findUniqueOrThrow({where:{code:'USD_JP_NATIVE'}})).isEnabled).toBe(false);
     expect((await svc.publicCatalog()).scopes.map(x=>x.code)).toEqual(['RU']);
     throw rollback;
    },{timeout:25000});throw Error('Expected rollback');
   }catch(error){if(error!==rollback)throw error}
   expect(await db.stage.count()).toBe(0);
  }finally{if(originalLan===undefined)delete process.env.USD_VENUE_LAN_MODE;else process.env.USD_VENUE_LAN_MODE=originalLan;await db.$disconnect()}
 },30000);
});
