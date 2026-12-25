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
import {assertKnownSplitHints} from './split-hint-ownership';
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
export async function loadProviderIssuedOrder(tx:Db,actor:Actor,orderId:string,lock=false){
 scope(actor);await activeCancellationAdmin(tx,actor);await requireMarketPilot(tx);
 if(lock){
  const found=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "MarketOrder" WHERE id=${orderId} FOR UPDATE`;
  if(!found.length)throw new NotFoundException();
 }
 const o=await tx.marketOrder.findUnique({where:{id:orderId},select:{
  ...handoffEvidence,...issuedRows,state:true,warehouseId:true,id:true,currency:true,totalMinor:true,paidCancellation:{select:{orderId:true}},
  checkout:{select:{...handoffPlan,method:true,warehouseId:true,goodsMinor:true,feeMinor:true}},
  lines:{select:{id:true,inventoryId:true,quantity:true,issuedQuantity:true,priceMinor:true,subtotalMinor:true,inventory:{select:{skuId:true,warehouseId:true}}}},
  providerTestAttempt:{include:{refund:{select:{id:true}},fulfillment:{include:{event:true}},settlementEvidence:{select:settlementFields,orderBy:{operationKey:'asc'}},
   postIssueIntents:{orderBy:{kind:'asc'},select:{kind:true,operationKey:true,returnId:true,prepaymentReceiptId:true,settlementReceiptId:true,hint:{select:{providerId:true}}}},
   additionalRefundIntents:{orderBy:{returnId:'asc'},select:{kind:true,operationKey:true,returnId:true,prepaymentReceiptId:true,settlementReceiptId:true,hint:{select:{providerId:true}}}},
   splitSettlementIntents:{orderBy:{operationKey:'asc'},select:{operationKey:true,prepaymentReceiptId:true,hint:{select:{providerId:true}}}},
   splitRefundIntents:{orderBy:{returnId:'asc'},select:{kind:true,operationKey:true,returnId:true,prepaymentReceiptId:true,settlementReceiptId:true,settlementScope:true,hint:{select:{providerId:true}}}}}},
  sandboxReturns:{where:{OR:[{state:'QUARANTINED'},{state:'TEST_REFUNDED',fiscalEvidence:{isNot:null}}]},orderBy:{id:'asc'},take:101,select:{id:true,lineId:true,quantity:true,creditMinor:true,state:true,providerIntakeAttemptId:true,fiscalEvidence:{select:proofFields}}},
 }});
 if(!o)throw new NotFoundException();
 const a=o.providerTestAttempt,p=o.checkout;
 if(!a?.providerId||!p||!providerHandoffAllowed(o)||o.state!=='TEST_PAID'||o.paidCancellation||
  o.sandboxReturns.length>100||!['PICKUP','EVENT'].includes(p.method))throw changed();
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
 return {issued:{quote,paymentId:a.providerId,attemptId:a.id,cases,batches,priorSettlements:a.settlementEvidence},cfg,
  intentBindings:[...a.postIssueIntents.map(i=>({...i,settlementScope:null})),...a.additionalRefundIntents.map(i=>({...i,settlementScope:null})),...a.splitSettlementIntents.map(i=>({...i,kind:'SETTLEMENT',returnId:null,settlementReceiptId:null,settlementScope:null})),...a.splitRefundIntents],quarantined:o.sandboxReturns.filter(c=>c.state==='QUARANTINED').map(c=>c.id)};
}
async function load(tx:Db,actor:Actor,id:string,lock=false){
 scope(actor);await activeCancellationAdmin(tx,actor);await requireMarketPilot(tx);
 const claim=await tx.marketSandboxReturn.findUnique({where:{id},select:{orderId:true}});if(!claim)throw new NotFoundException();
 const {issued,cfg,quarantined,intentBindings}=await loadProviderIssuedOrder(tx,actor,claim.orderId,lock);
 if(!quarantined.includes(id))throw changed();
 return {input:{...issued,targetId:id} satisfies LedgerInput,cfg,intentBindings};
}
@Injectable()
export class MarketProviderReturnReviewService{
 constructor(private readonly db:PrismaService){}
 async check(actor:Actor,raw:string,expectedRefundId?:string,expectedReceipts?:{paymentReceiptId:string;settlementReceiptId:string|null}){
  scope(actor);const id=marketKey(raw);
  const snapshot=await this.db.$transaction(tx=>load(tx,actor,id),{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
  let result:LedgerResult;
  try{const shop=testShop(snapshot.cfg);await shop.attest();result=await shop.issuedLedger(snapshot.input);}
  catch{throw retry();}
  if(result.state==='AWAITING')throw retry();
  if(result.state!=='VERIFIED')throw new ConflictException('Данные тестового платежа, возвратов или чеков не совпали. Нужна ручная проверка.');
  if(expectedRefundId!==undefined&&result.refundId!==expectedRefundId)throw changed();
  if(expectedReceipts&&(result.paymentReceiptId!==expectedReceipts.paymentReceiptId||result.settlementReceiptId!==expectedReceipts.settlementReceiptId))throw changed();
  // The older independent finance route cannot bypass the newer known dispatch hint.
  for(const binding of snapshot.intentBindings){
   if(binding.prepaymentReceiptId!==result.paymentReceiptId)throw changed();
   if(binding.kind==='SETTLEMENT'&&binding.hint&&binding.hint.providerId!==result.settlements.find(s=>s.operationKey===binding.operationKey)?.receiptId)throw changed();
   if(binding.kind==='PARTIAL_REFUND'){
    if(binding.settlementReceiptId!==result.settlementReceiptId||binding.settlementScope!==null&&!isDeepStrictEqual(binding.settlementScope,result.settlements))throw changed();
    if(binding.hint&&!result.observedRefunds.some(r=>r.caseId===binding.returnId&&r.refundId===binding.hint?.providerId))throw changed();
   }
  }
  const {state:_,settlements,documents,receiptRoles,observedRefunds:__,...proof}=result;
  return this.db.$transaction(async tx=>{
   const fresh=await load(tx,actor,id,true);
   if(!isDeepStrictEqual(snapshot.intentBindings,fresh.intentBindings))throw retry();
   const item=fresh.input.cases.find(c=>c.id===id)!;
   // Other concurrent claims/evidence or a changed configuration invalidate this GET snapshot.
   // An identical replay for this return is the only allowed difference.
   const expected=snapshot.input.cases.find(c=>c.id===id)!;
   if(item.prior&&!isDeepStrictEqual(item.prior,proof))throw changed();
   if(fresh.input.priorSettlements.some(s=>!settlements.some(next=>isDeepStrictEqual(s,next))))throw changed();
   const normalized={...fresh.input,priorSettlements:snapshot.input.priorSettlements,cases:fresh.input.cases.map(c=>c.id===id?{...c,prior:expected.prior}:c)};
   if(!isDeepStrictEqual(fresh.cfg,snapshot.cfg)||!isDeepStrictEqual(normalized,snapshot.input))throw retry();
   // All successful receipts participate in the aggregate proof, including refunds of other
   // physical claims. Bind ownership before certifying the target, but do not alter any other claim.
   await assertKnownSplitHints(tx,fresh.input.attemptId,fresh.cfg.shopId,receiptRoles,settlements);
   await tx.marketProviderReceiptIdentity.createMany({data:receiptRoles.map(r=>({...r,shopId:fresh.cfg.shopId,attemptId:fresh.input.attemptId})),skipDuplicates:true});
   const identities=await tx.marketProviderReceiptIdentity.findMany({where:{shopId:fresh.cfg.shopId,receiptId:{in:receiptRoles.map(r=>r.receiptId)}},
    orderBy:{receiptId:'asc'},select:{receiptId:true,kind:true,refundId:true,attemptId:true}});
   // Sorting in PostgreSQL may follow a locale; match by ID rather than collation.
   if(identities.length!==receiptRoles.length||!receiptRoles.every(r=>identities.some(i=>i.receiptId===r.receiptId&&
     i.attemptId===fresh.input.attemptId&&i.kind===r.kind&&i.refundId===r.refundId)))throw changed();
   const missing=settlements.filter(s=>!fresh.input.priorSettlements.some(old=>old.operationKey===s.operationKey));
   if(missing.length)await tx.marketProviderSettlementEvidence.createMany({data:missing.map(s=>({...s,attemptId:fresh.input.attemptId,shopId:fresh.cfg.shopId}))});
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
