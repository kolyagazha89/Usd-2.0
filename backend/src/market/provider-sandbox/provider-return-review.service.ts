import {ConflictException,ForbiddenException,Injectable,NotFoundException,ServiceUnavailableException} from '@nestjs/common';
import {isDeepStrictEqual} from 'node:util';
import type {AuthenticatedRequest} from '../../auth/authenticated-request';
import {Prisma} from '../../generated/prisma/client';
import {PrismaService} from '../../prisma/prisma.service';
import {activeCancellationAdmin} from '../market-paid-cancellation.service';
import {marketKey,requireMarketPilot} from '../market-reservation.service';
import {handoffEvidence,handoffPlan,providerHandoffAllowed} from './provider-test-handoff';
import {providerTestEnabled} from './provider-test.policy';
import {verifiedRefundConfig} from './provider-test-refund.service';
import {issuedRows,fullIssueBatches} from './post-issue-order';
import {testShop,type LedgerInput,type LedgerResult} from './sandbox-provider.mjs';
import type {Quote} from './contract.mjs';

type Actor=AuthenticatedRequest['user'];
type Db=Prisma.TransactionClient;
export const reviewEnabled=()=>providerTestEnabled()&&process.env.USD_MARKET_PROVIDER_TEST_FULFILLMENT_ENABLED==='true'&&
 process.env.USD_MARKET_PROVIDER_TEST_RETURN_INTAKE_ENABLED==='true'&&process.env.USD_MARKET_PROVIDER_TEST_RETURN_REVIEW_ENABLED==='true';
const settlementFields={operationKey:true,receiptId:true,paymentReceiptId:true,scopeDigest:true} as const;
const proofFields={refundId:true,receiptId:true,paymentReceiptId:true,settlementReceiptId:true} as const;
const changed=()=>new ConflictException('Состав выдачи или возврата не подтверждён. Деньги и товар не менялись.');
const retry=()=>new ServiceUnavailableException('Сверка не завершена. Повторите позже; новую операцию создавать не нужно.');
function scope(actor:Actor){if(!reviewEnabled())throw new NotFoundException();if(actor?.role!=='ADMIN')throw new ForbiddenException();}
async function load(tx:Db,actor:Actor,id:string,lock=false){
 scope(actor);await activeCancellationAdmin(tx,actor);await requireMarketPilot(tx);
 const claim=await tx.marketSandboxReturn.findUnique({where:{id},select:{orderId:true}});if(!claim)throw new NotFoundException();
 if(lock)await tx.$queryRaw`SELECT id FROM "MarketOrder" WHERE id=${claim.orderId} FOR UPDATE`;
 const o=await tx.marketOrder.findUniqueOrThrow({where:{id:claim.orderId},select:{
  ...handoffEvidence,...issuedRows,state:true,warehouseId:true,id:true,currency:true,totalMinor:true,paidCancellation:{select:{orderId:true}},
  checkout:{select:{...handoffPlan,method:true,warehouseId:true,goodsMinor:true,feeMinor:true}},
  lines:{select:{id:true,inventoryId:true,quantity:true,issuedQuantity:true,priceMinor:true,subtotalMinor:true,inventory:{select:{skuId:true,warehouseId:true}}}},
  providerTestAttempt:{include:{refund:{select:{id:true}},fulfillment:{include:{event:true}},settlementEvidence:{select:settlementFields,orderBy:{operationKey:'asc'}}}},
  sandboxReturns:{where:{OR:[{state:'QUARANTINED'},{state:'TEST_REFUNDED',fiscalEvidence:{isNot:null}}]},orderBy:{id:'asc'},take:101,select:{id:true,lineId:true,quantity:true,creditMinor:true,state:true,providerIntakeAttemptId:true,fiscalEvidence:{select:proofFields}}},
 }});
 const a=o.providerTestAttempt,p=o.checkout;
 if(!a?.providerId||!p||!providerHandoffAllowed(o)||o.state!=='TEST_PAID'||o.paidCancellation||
  o.sandboxReturns.length>100||!o.sandboxReturns.some(c=>c.id===id&&c.state==='QUARANTINED')||!['PICKUP','EVENT'].includes(p.method))throw changed();
 const issued=fullIssueBatches(o);
 if(!issued)throw changed();
 if(!issued.unambiguous)throw new ConflictException('Одинаковые выдачи нельзя однозначно связать с отдельными чеками ЮKassa. Нужна ручная проверка.');
 const quote=a.quote as unknown as Quote & {method:string;goodsMinor:number};
 const expected=o.lines.map(l=>({skuId:l.inventory.skuId,qty:l.quantity,unitMinor:l.priceMinor})).sort((x,y)=>x.skuId<y.skuId?-1:1);
 if(quote.orderId!==o.id||quote.warehouseId!==o.warehouseId||p.warehouseId!==o.warehouseId||quote.version!==p.version||
  quote.currency!=='RUB'||o.currency!==quote.currency||quote.method!==p.method||quote.feeMinor!==0||p.feeMinor!==0||
  p.totalMinor!==quote.totalMinor||p.goodsMinor!==o.totalMinor||quote.goodsMinor!==o.totalMinor||quote.totalMinor!==o.totalMinor||
  !isDeepStrictEqual(quote.lines,expected)||o.lines.some(l=>l.priceMinor*l.quantity!==l.subtotalMinor||l.inventory.warehouseId!==o.warehouseId))throw changed();
 const batches=issued.groups.map(g=>{
  const lines=g.items.map(m=>{
   const l=o.lines.find(l=>l.inventoryId===m.inventoryId)!;
   return {skuId:l.inventory.skuId,qty:m.quantity,unitMinor:l.priceMinor};
  }).sort((x,y)=>x.skuId<y.skuId?-1:1);
  return {operationKey:g.operationKey,quote:{...quote,feeMinor:0,totalMinor:lines.reduce((sum,l)=>sum+l.qty*l.unitMinor,0),lines}};
 });
 if(new Set(quote.lines.map(l=>('USD тест '+l.skuId).slice(0,128))).size!==quote.lines.length)throw changed();
 const qty=new Map<string,number>();
 const cases=o.sandboxReturns.map(c=>{
  const l=o.lines.find(l=>l.id===c.lineId);
  if(!l||c.providerIntakeAttemptId!==a.id||c.quantity<1||c.creditMinor!==c.quantity*l.priceMinor)throw changed();
  const sum=(qty.get(l.id)??0)+c.quantity;if(sum>l.issuedQuantity)throw changed();qty.set(l.id,sum);
  return {id:c.id,skuId:l.inventory.skuId,quantity:c.quantity,unitMinor:l.priceMinor,creditMinor:c.creditMinor,prior:c.fiscalEvidence};
 });
 const cfg=verifiedRefundConfig(a);
 return {input:{quote,paymentId:a.providerId,attemptId:a.id,targetId:id,cases,batches,priorSettlements:a.settlementEvidence} satisfies LedgerInput,cfg};
}
@Injectable()
export class MarketProviderReturnReviewService{
 constructor(private readonly db:PrismaService){}
 async check(actor:Actor,raw:string){
  scope(actor);const id=marketKey(raw);
  const snapshot=await this.db.$transaction(tx=>load(tx,actor,id),{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
  let result:LedgerResult;
  try{const shop=testShop(snapshot.cfg);await shop.attest();result=await shop.issuedLedger(snapshot.input);}
  catch{throw retry();}
  if(result.state==='AWAITING')throw retry();
  if(result.state!=='VERIFIED')throw new ConflictException('Данные тестового платежа, возвратов или чеков не совпали. Нужна ручная проверка.');
  const {state:_,settlements,documents,receiptRoles,...proof}=result;
  return this.db.$transaction(async tx=>{
   const fresh=await load(tx,actor,id,true);
   const item=fresh.input.cases.find(c=>c.id===id)!;
   // Other concurrent claims/evidence or a changed configuration invalidate this GET snapshot.
   // An identical replay for this return is the only allowed difference.
   const expected=snapshot.input.cases.find(c=>c.id===id)!;
   if(item.prior&&!isDeepStrictEqual(item.prior,proof))throw changed();
   if(fresh.input.priorSettlements.length&&!isDeepStrictEqual(fresh.input.priorSettlements,settlements))throw changed();
   const normalized={...fresh.input,priorSettlements:snapshot.input.priorSettlements,cases:fresh.input.cases.map(c=>c.id===id?{...c,prior:expected.prior}:c)};
   if(!isDeepStrictEqual(fresh.cfg,snapshot.cfg)||!isDeepStrictEqual(normalized,snapshot.input))throw retry();
   // All successful receipts participate in the aggregate proof, including refunds of other
   // physical claims. Bind ownership before certifying the target, but do not alter any other claim.
   await tx.marketProviderReceiptIdentity.createMany({data:receiptRoles.map(r=>({...r,shopId:fresh.cfg.shopId,attemptId:fresh.input.attemptId})),skipDuplicates:true});
   const identities=await tx.marketProviderReceiptIdentity.findMany({where:{shopId:fresh.cfg.shopId,receiptId:{in:receiptRoles.map(r=>r.receiptId)}},
    orderBy:{receiptId:'asc'},select:{receiptId:true,kind:true,refundId:true,attemptId:true}});
   // Sorting in PostgreSQL may follow a locale; match by ID rather than collation.
   if(identities.length!==receiptRoles.length||!receiptRoles.every(r=>identities.some(i=>i.receiptId===r.receiptId&&
     i.attemptId===fresh.input.attemptId&&i.kind===r.kind&&i.refundId===r.refundId)))throw changed();
   if(!fresh.input.priorSettlements.length){
    await tx.marketProviderSettlementEvidence.createMany({data:settlements.map(s=>({...s,attemptId:fresh.input.attemptId,shopId:fresh.cfg.shopId}))});
   }
   if(!item.prior){
    await tx.marketProviderReturnEvidence.create({data:{returnId:id,shopId:fresh.cfg.shopId,creditMinor:item.creditMinor,quantity:item.quantity,...proof}});
    await tx.auditLog.create({data:{userId:actor.sub,action:'MARKET_PROVIDER_RETURN_VERIFIED',entity:'MarketSandboxReturn',entityId:id,
     metadata:{quantity:item.quantity,creditMinor:item.creditMinor,settlementReceipts:settlements.length}}});
   }
   const observed=new Map(documents.map(d=>[d.receiptId,d]));
   const known=await tx.marketProviderFiscalDocumentEvidence.findMany({where:{shopId:fresh.cfg.shopId,receiptId:{in:receiptRoles.map(r=>r.receiptId)}},
    select:{receiptId:true,storageNumber:true,documentNumber:true}});
   // Optional fields may disappear in a provider snapshot. Don't certify that incomplete snapshot
   // over the stable fiscal identity already seen on this or another claim.
   for(const d of known){const next=observed.get(d.receiptId);if(!next)throw retry();if(!isDeepStrictEqual(next,d))throw changed();}
   const priorDocuments=new Set(known.map(d=>d.receiptId));
   for(const document of [...documents].sort((a,b)=>{const x=a.storageNumber+'|'+a.documentNumber,y=b.storageNumber+'|'+b.documentNumber;return x<y?-1:x>y?1:0;})){
    const sameNumber=await tx.marketProviderFiscalDocumentEvidence.findUnique({where:{shopId_storageNumber_documentNumber:{
     shopId:fresh.cfg.shopId,storageNumber:document.storageNumber,documentNumber:document.documentNumber}},select:{receiptId:true}});
    if(sameNumber&&sameNumber.receiptId!==document.receiptId)throw changed();
    if(!priorDocuments.has(document.receiptId))
     await tx.marketProviderFiscalDocumentEvidence.create({data:{shopId:fresh.cfg.shopId,...document}});
   }
   return {test:true,state:'VERIFIED',quantity:item.quantity,creditMinor:item.creditMinor};
  }).catch((e:unknown)=>{const known=e as {code?:string;meta?:{code?:string}};
   if(['P2034','P2028'].includes(known?.code??''))throw retry();
   if(['P2002','P2004'].includes(known?.code??'')||known?.code==='P2010'&&known.meta?.code==='23505')throw changed();throw e;});
 }
}
