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
import {issuedRows,singleFullIssue} from './post-issue-order';
import {testShop,type LedgerInput,type LedgerResult} from './sandbox-provider.mjs';
import type {Quote} from './contract.mjs';

type Actor=AuthenticatedRequest['user'];
type Db=Prisma.TransactionClient;
export const reviewEnabled=()=>providerTestEnabled()&&process.env.USD_MARKET_PROVIDER_TEST_FULFILLMENT_ENABLED==='true'&&
 process.env.USD_MARKET_PROVIDER_TEST_RETURN_INTAKE_ENABLED==='true'&&process.env.USD_MARKET_PROVIDER_TEST_RETURN_REVIEW_ENABLED==='true';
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
  providerTestAttempt:{include:{refund:{select:{id:true}},fulfillment:{include:{event:true}}}},
  sandboxReturns:{where:{state:'QUARANTINED'},orderBy:{id:'asc'},take:101,select:{id:true,lineId:true,quantity:true,creditMinor:true,providerIntakeAttemptId:true,fiscalEvidence:{select:proofFields}}},
 }});
 const a=o.providerTestAttempt,p=o.checkout;
 if(!a?.providerId||!p||!providerHandoffAllowed(o)||o.state!=='TEST_PAID'||o.paidCancellation||!singleFullIssue(o)||
  o.sandboxReturns.length>100||!o.sandboxReturns.some(c=>c.id===id)||!['PICKUP','EVENT'].includes(p.method))throw changed();
 const quote=a.quote as unknown as Quote & {method:string;goodsMinor:number};
 const expected=o.lines.map(l=>({skuId:l.inventory.skuId,qty:l.quantity,unitMinor:l.priceMinor})).sort((x,y)=>x.skuId<y.skuId?-1:1);
 if(quote.orderId!==o.id||quote.warehouseId!==o.warehouseId||p.warehouseId!==o.warehouseId||quote.version!==p.version||
  quote.currency!=='RUB'||o.currency!==quote.currency||quote.method!==p.method||quote.feeMinor!==0||p.feeMinor!==0||
  p.totalMinor!==quote.totalMinor||p.goodsMinor!==o.totalMinor||quote.goodsMinor!==o.totalMinor||quote.totalMinor!==o.totalMinor||
  !isDeepStrictEqual(quote.lines,expected)||o.lines.some(l=>l.priceMinor*l.quantity!==l.subtotalMinor||l.inventory.warehouseId!==o.warehouseId))throw changed();
 const qty=new Map<string,number>();
 const cases=o.sandboxReturns.map(c=>{
  const l=o.lines.find(l=>l.id===c.lineId);
  if(!l||c.providerIntakeAttemptId!==a.id||c.quantity<1||c.creditMinor!==c.quantity*l.priceMinor)throw changed();
  const sum=(qty.get(l.id)??0)+c.quantity;if(sum>l.issuedQuantity)throw changed();qty.set(l.id,sum);
  return {id:c.id,skuId:l.inventory.skuId,quantity:c.quantity,unitMinor:l.priceMinor,creditMinor:c.creditMinor,prior:c.fiscalEvidence};
 });
 const cfg=verifiedRefundConfig(a);
 return {input:{quote,paymentId:a.providerId,attemptId:a.id,targetId:id,cases} satisfies LedgerInput,cfg};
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
  const {state:_,...proof}=result;
  return this.db.$transaction(async tx=>{
   const fresh=await load(tx,actor,id,true);
   const item=fresh.input.cases.find(c=>c.id===id)!;
   // Other concurrent claims/evidence or a changed configuration invalidate this GET snapshot.
   // An identical replay for this return is the only allowed difference.
   const expected=snapshot.input.cases.find(c=>c.id===id)!;
   if(item.prior&&!isDeepStrictEqual(item.prior,proof))throw changed();
   const normalized={...fresh.input,cases:fresh.input.cases.map(c=>c.id===id?{...c,prior:expected.prior}:c)};
   if(!isDeepStrictEqual(fresh.cfg,snapshot.cfg)||!isDeepStrictEqual(normalized,snapshot.input))throw retry();
   if(!item.prior){
    await tx.marketProviderReturnEvidence.create({data:{returnId:id,shopId:fresh.cfg.shopId,creditMinor:item.creditMinor,quantity:item.quantity,...proof}});
    await tx.auditLog.create({data:{userId:actor.sub,action:'MARKET_PROVIDER_RETURN_VERIFIED',entity:'MarketSandboxReturn',entityId:id,
     metadata:{quantity:item.quantity,creditMinor:item.creditMinor}}});
   }
   return {test:true,state:'VERIFIED',quantity:item.quantity,creditMinor:item.creditMinor};
  }).catch((e:unknown)=>{if((e as {code?:string})?.code==='P2002')throw changed();throw e;});
 }
}
