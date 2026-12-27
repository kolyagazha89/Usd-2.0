/** Fresh PostgreSQL 18 + compiled backend Nest route/auth/DTO. No provider or production calls. */
import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import {createRequire} from 'node:module';

const uri=new URL(process.env.USD_MARKET_ADMIN_CLASSIFICATION_TEST_DATABASE_URL??'postgresql://invalid/');
assert.equal(uri.protocol,'postgresql:');assert.equal(uri.hostname,'127.0.0.1');assert.ok(['5432','55268'].includes(uri.port));
assert.equal(uri.pathname,'/usd_market_admin_classification_test');assert.equal(uri.search,'');
Object.assign(process.env,{DATABASE_URL:uri.href,NODE_ENV:'production',USD_MARKET_STOCK_OPERATIONS_ENABLED:'true',USD_MARKET_COMMERCIAL_ENABLED:'false',USD_YK_LIVE_ENABLED:'false'});
for(const key of ['USD_VENUE_LAN_MODE','USD_SYNTHETIC_CANDIDATE','USD_MARKET_SANDBOX_CHECKOUT_ENABLED','USD_MARKET_SYNTHETIC_OFFLINE_ENABLED',
 'USD_MARKET_SYNTHETIC_PICKUP_PROOF_ENABLED','USD_MARKET_SYNTHETIC_TRANSFER_DOCUMENTS_ENABLED','USD_YK_LIVE_SHOP_ID','USD_YK_LIVE_SECRET',
 'USD_YK_LIVE_FISCAL_PROVIDER','USD_YK_LIVE_TAX_SYSTEM_CODE','USD_YK_LIVE_POLICY_VERSION','USD_YK_LIVE_RETURN_ORIGIN','USD_YK_LIVE_BASE_URL'])delete process.env[key];
const require=createRequire(new URL('../backend/package.json',import.meta.url));
const {Test}=require('@nestjs/testing'),{JwtService}=require('@nestjs/jwt'),{ValidationPipe}=require('@nestjs/common'),supertest=require('supertest');
const {Reflector}=require('@nestjs/core'),{JwtAuthGuard}=require('./dist/auth/jwt-auth.guard.js'),{RolesGuard}=require('./dist/auth/roles.guard.js');
const {PrismaService}=require('./dist/prisma/prisma.service.js'),{MarketAdminClassificationService}=require('./dist/market/market-admin-classification.service.js');
const {MarketAdminClassificationController}=require('./dist/market/market-admin-classification.controller.js');
const db=new PrismaService();
let app,providerCalls=0;
const originalFetch=globalThis.fetch;globalThis.fetch=async()=>{providerCalls++;throw Error('No external network in classification fixture');};
const admin='classification-admin',other='classification-other',disabled='classification-disabled',unverified='classification-unverified',delegated='classification-delegated';
const headers=new Map();
try{
 assert.equal(Number((await db.$queryRaw`SHOW server_version_num`)[0].server_version_num)>=180000,true);
 assert.equal(await db.marketSku.count(),0);assert.equal(await db.marketSkuMarkingApproval.count(),0);assert.equal(await db.marketSkuFiscalApproval.count(),0);
 await db.role.create({data:{id:'broad-custom',key:'broad-custom',name:'Broad fixture role',permissions:{market_admin_classification:['*']}}});
 const jwt=new JwtService({secret:randomBytes(32).toString('base64url')});
 for(const principal of [admin,other,disabled,unverified,delegated]){
  await db.user.create({data:{id:principal,email:principal+'@example.invalid',passwordHash:'never used',role:principal===delegated?'PARTICIPANT':'ADMIN',
   isActive:principal!==disabled,emailVerifiedAt:principal===unverified?null:new Date(),...(principal===delegated?{customRoleId:'broad-custom'}:{})}});
  const fid=randomUUID();await db.refreshSession.create({data:{userId:principal,familyId:fid,tokenHash:randomUUID(),expiresAt:new Date(Date.now()+3600_000)}});
  headers.set(principal,'Bearer '+jwt.sign({sub:principal,fid},{expiresIn:'15m',issuer:process.env.JWT_ISSUER??'usd-2.0-api',audience:process.env.JWT_AUDIENCE??'usd-2.0-client'}));
 }
 await db.marketProduct.create({data:{id:'sample-product',title:'Товар',category:'ACCESSORIES',isActive:true}});
 for(const id of ['sample-sku','other-sku','marked-sku'])await db.marketSku.create({data:{id,productId:'sample-product',code:'FIXTURE-'+id,variant:'Один вариант',priceMinor:10000,isActive:true}});
 const module=await Test.createTestingModule({controllers:[MarketAdminClassificationController],
  providers:[MarketAdminClassificationService,{provide:PrismaService,useValue:db}]}).compile();
 app=module.createNestApplication({logger:false});
 app.useGlobalGuards(new JwtAuthGuard(jwt,new Reflector(),db),new RolesGuard(new Reflector(),db));
 app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));
 await app.listen(0,'127.0.0.1');
 const request=supertest(app.getHttpServer()),base='/market/admin/stock/skus/sample-sku/classification';
 const get=(principal=admin,sub='')=>request.get(base+sub).set('Authorization',headers.get(principal));
 const post=(principal,kind,body)=>request.post(base+'/'+kind).set('Authorization',headers.get(principal)).send(body);
 const createMark=(expectedRevision=0)=>({requestKey:randomUUID(),expectedRevision,decision:'NOT_REQUIRED',tnVed:'6912000000',evidenceRef:'УПД-2026-01'});
 const createFiscal=(markId,expectedRevision=0)=>({requestKey:randomUUID(),expectedRevision,expectedMarkingApprovalId:markId,vatCode:1,evidenceRef:'УЧЕТ-2026-01'});
 await request.get(base).expect(401);
 await get(disabled).expect(401);await get(unverified).expect(401);await get(delegated).expect(403);
 await post(delegated,'marking',createMark()).expect(403);
 const blank=(await get().expect(200).expect('Cache-Control','private, no-store')).body;
 assert.deepEqual(blank,{skuId:'sample-sku',policyAvailable:false,marking:{state:'MISSING',latest:null},fiscal:{state:'POLICY_UNAVAILABLE',latest:null},commercialState:'DOCUMENTS_MISSING'});
 await post(admin,'fiscal',createFiscal('missing')).expect(503);
 await post(admin,'marking',{...createMark(),tnVed:'6109100000'}).expect(409);
 await post(admin,'marking',{...createMark(),skuId:'other-sku'}).expect(400);
 await post(admin,'marking',{...createMark(),okpd2:null}).expect(400);
 const first=createMark(),saved=(await post(admin,'marking',first).expect(200)).body;
 assert.deepEqual((await post(admin,'marking',first).expect(200)).body,saved);
 assert.deepEqual((await get(admin,'/marking/submitted/'+first.requestKey).expect(200)).body,saved);
 await get(other,'/marking/submitted/'+first.requestKey).expect(404);
 await post(admin,'marking',{...first,evidenceRef:'Другой документ'}).expect(409);
 await post(admin,'marking',{...first,expectedRevision:1}).expect(409);
 assert.equal(await db.auditLog.count({where:{action:'MARKET_MARKING_APPROVAL_POSTED'}}),1);
 // Account values are synthetic env config; classification must not connect to a merchant.
 Object.assign(process.env,{USD_YK_LIVE_SHOP_ID:'0000',USD_YK_LIVE_SECRET:'live_classification_fixture_never_used',
  USD_YK_LIVE_FISCAL_PROVIDER:'yoo_receipt',USD_YK_LIVE_TAX_SYSTEM_CODE:'1',USD_YK_LIVE_POLICY_VERSION:'fixture-approved-v1'});
 const f=createFiscal(saved.id);
 await post(admin,'fiscal',{...f,policyVersion:'different'}).expect(400);
 await post(admin,'fiscal',{...f,vatCode:'1'}).expect(400);
 await post(admin,'fiscal',{...f,expectedMarkingApprovalId:'another'}).expect(409);
 const written=(await post(admin,'fiscal',f).expect(200)).body;
 assert.deepEqual((await post(admin,'fiscal',f).expect(200)).body,written);
 assert.deepEqual((await get(admin,'/fiscal/submitted/'+f.requestKey).expect(200)).body,written);
 await get(other,'/fiscal/submitted/'+f.requestKey).expect(404);
 const active=(await get().expect(200)).body;
 assert.equal(active.fiscal.state,'APPROVED');assert.equal(active.commercialState,'DOCUMENTS_READY');assert.ok(!JSON.stringify(active).includes('fixture-approved-v1'));
 // Both submit the previously visible revision, only one append can commit.
 const race=await Promise.all([post(admin,'marking',createMark(1)),post(other,'marking',createMark(1))]);
 assert.deepEqual(race.map(r=>r.status).sort(),[200,409]);
 assert.equal((await get().expect(200)).body.fiscal.state,'STALE');
 const history=(await get(admin,'/history').expect(200)).body;
 assert.deepEqual(history.marking.map(x=>x.revision),[2,1]);assert.deepEqual(history.fiscal.map(x=>x.revision),[1]);
 await db.marketProduct.update({where:{id:'sample-product'},data:{title:'Новые сведения о товаре'}});
 assert.equal((await get().expect(200)).body.marking.state,'STALE');
 // Required mark documented for separate SKU stays unavailable for commercial activation, even with fiscal.
 const marked='/market/admin/stock/skus/marked-sku/classification';
 const raw=await request.post(marked+'/marking').set('Authorization',headers.get(admin)).send({requestKey:randomUUID(),expectedRevision:0,
  decision:'REQUIRED',tnVed:'6109100000',gtin:'00000000000017',evidenceRef:'УПД-МАРК-1'}).expect(200);
 await request.post(marked+'/fiscal').set('Authorization',headers.get(admin)).send(createFiscal(raw.body.id)).expect(200);
 const snapshot=(await request.get(marked).set('Authorization',headers.get(admin)).expect(200)).body;
 assert.equal(snapshot.marking.state,'REQUIRED');assert.equal(snapshot.fiscal.state,'APPROVED');assert.equal(snapshot.commercialState,'MARKED_SALE_UNAVAILABLE');
 const audits=await db.auditLog.findMany({where:{entity:'MarketSku'}});
 assert.equal(audits.length,5);assert.ok(audits.every(row=>!JSON.stringify(row.metadata).includes('УПД')&&!JSON.stringify(row.metadata).includes('fixture-approved')));
 assert.equal(await db.marketCommercialOrder.count(),0);assert.equal(await db.marketStockMovement.count(),0);assert.equal(providerCalls,0);
 process.env.USD_SYNTHETIC_CANDIDATE='true';await get().expect(404);await post(admin,'marking',createMark(2)).expect(404);
 console.log('Market classification verified via real JWT and Nest HTTP: custom/inactive/anonymous blocked, both documentary revisions audited, repeat-safe, no activation or provider calls');
}finally{globalThis.fetch=originalFetch;await app?.close();await db.$disconnect();}
