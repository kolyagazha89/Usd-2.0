import {BadRequestException,ConflictException,ForbiddenException,Injectable,NotFoundException,ServiceUnavailableException} from '@nestjs/common';
import {randomUUID,createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import type {AuthenticatedRequest} from '../../auth/authenticated-request';
import {Prisma} from '../../generated/prisma/client';
import type {MarketProviderPostIssueIntent,MarketProviderAdditionalRefundIntent,MarketProviderSplitRefundIntent} from '../../generated/prisma/client';
import {PrismaService} from '../../prisma/prisma.service';
import {activeCancellationAdmin} from '../market-paid-cancellation.service';
import {getMarketStorefront,lockMarketStorefront} from '../market-storefront-policy';
import {marketKey,requireMarketPilot} from '../market-reservation.service';
import {loadProviderIssuedOrder,MarketProviderReturnReviewService,reviewEnabled} from './provider-return-review.service';
import {assertKnownSplitHints} from './split-hint-ownership';
import {providerId,verifyRead,type Quote} from './contract.mjs';
import {testShop,type SingleIssueResult,type TestConfig} from './sandbox-provider.mjs';

type Actor=AuthenticatedRequest['user'];
type Kind='SETTLEMENT'|'PARTIAL_REFUND';
type Db=Prisma.TransactionClient;
type Confirm={confirmed:boolean;version:number;expectedTotalMinor:number};
type Intent=(MarketProviderPostIssueIntent|MarketProviderAdditionalRefundIntent|MarketProviderSplitRefundIntent) & {hint:{providerId:string}|null};
const multiEnabled=()=>process.env.USD_MARKET_PROVIDER_TEST_MULTI_REFUNDS_ENABLED==='true';
const splitRefundEnabled=()=>process.env.USD_MARKET_PROVIDER_TEST_SPLIT_REFUNDS_ENABLED==='true';
const unavailable=()=>new ServiceUnavailableException('Ответ тестового магазина не подтверждён. Не создавайте новую операцию; повторите сверку.');
const changed=()=>new ConflictException('Состав заказа, выдачи или финансовое подтверждение изменились. Новая операция не отправлена.');
function scope(actor:Actor,kind:Kind){
 if(!reviewEnabled()||process.env.USD_MARKET_PROVIDER_TEST_POST_ISSUE_WRITE_ENABLED!=='true'||
  kind==='PARTIAL_REFUND'&&process.env.USD_MARKET_PROVIDER_TEST_REFUNDS_ENABLED!=='true')throw new NotFoundException();
 if(actor?.role!=='ADMIN')throw new ForbiddenException();
}
async function source(tx:Db,actor:Actor,kind:Kind,id:string,lock=false,allowClosed=false){
 scope(actor,kind);await activeCancellationAdmin(tx,actor);
 const claim=kind==='PARTIAL_REFUND'?await tx.marketSandboxReturn.findUnique({where:{id},select:{orderId:true}}):null;
 if(kind==='PARTIAL_REFUND'&&!claim)throw new NotFoundException();
 const orderId=claim?.orderId??id;
 const {issued,cfg,quarantined,intentBindings}=await loadProviderIssuedOrder(tx,actor,orderId,lock);
 const split=issued.batches.length>1;
 if(split&&kind==='SETTLEMENT')throw new ConflictException('Раздельные выдачи используют отдельные операции зачёта.');
 const batch=issued.batches[0],item=issued.cases.find(c=>c.id===id);
 if(kind==='PARTIAL_REFUND'&&(!item||(!quarantined.includes(id)&&!(allowClosed&&item.prior))||item.creditMinor<100||
  issued.quote.totalMinor-item.creditMinor<100))throw changed();
 const quote:Quote=kind==='PARTIAL_REFUND'?{...issued.quote,feeMinor:0,totalMinor:item!.creditMinor,lines:[{skuId:item!.skuId,qty:item!.quantity,unitMinor:item!.unitMinor}]}:batch.quote;
 if(!Number.isSafeInteger(quote.totalMinor)||quote.totalMinor<100||quote.totalMinor>100000000)throw changed();
 if(issued.priorSettlements.some(p=>{const b=issued.batches.find(x=>x.operationKey===p.operationKey);return !b||p.scopeDigest!==createHash('sha256').update(JSON.stringify([b.quote.lines,b.quote.totalMinor])).digest('hex');}))throw changed();
 const bound={attemptId:issued.attemptId,kind,returnId:kind==='PARTIAL_REFUND'?id:null,operationKey:split?null:batch.operationKey,
  shopId:cfg.shopId,paymentId:issued.paymentId,quote,totalMinor:quote.totalMinor};
 const legacy=await tx.marketProviderPostIssueIntent.findUnique({where:{attemptId_kind:{attemptId:bound.attemptId,kind}},include:{hint:{select:{providerId:true}}}});
 const added=kind==='PARTIAL_REFUND'?await tx.marketProviderAdditionalRefundIntent.findUnique({where:{returnId:id},include:{hint:{select:{providerId:true}}}}):null;
 const splitRow=kind==='PARTIAL_REFUND'?await tx.marketProviderSplitRefundIntent.findUnique({where:{returnId:id},include:{hint:{select:{providerId:true}}}}):null;
 if(added&&legacy?.returnId===id||split&&(legacy||added)||!split&&splitRow)throw changed();
 const existing:Intent|null=splitRow??added??(kind==='SETTLEMENT'||legacy?.returnId===id?legacy:null);
 const partialIntent=intentBindings.some(b=>b.kind==='PARTIAL_REFUND');
 const additional=kind==='PARTIAL_REFUND'&&!!legacy&&legacy.returnId!==id;
 const priorReturnedMinor=issued.cases.reduce((sum,c)=>sum+(c.id!==id&&c.prior?c.creditMinor:0),0);
 const otherIncomplete=intentBindings.some(b=>b.kind==='PARTIAL_REFUND'&&b.returnId!==id&&!issued.cases.some(c=>c.id===b.returnId&&!!c.prior));
 return {bound,cfg,split,orderQuote:issued.quote,priorSettlements:issued.priorSettlements,item,existing,partialIntent,additional,priorReturnedMinor,otherIncomplete,issued,intentBindings,targetOpen:kind==='SETTLEMENT'||quarantined.includes(id)};
}
type Source=Awaited<ReturnType<typeof source>>;
function exact(s:Source,i:Intent){
 const {bound:b}=s;
 if(i.attemptId!==b.attemptId||i.kind!==b.kind||i.returnId!==b.returnId||i.operationKey!==b.operationKey||
  i.shopId!==b.shopId||i.paymentId!==b.paymentId||i.totalMinor!==b.totalMinor||!isDeepStrictEqual(i.quote,b.quote)||s.split&&(!('settlementScope' in i)||i.settlementReceiptId!==null||!isDeepStrictEqual(i.settlementScope,s.priorSettlements)))throw changed();
}
function projection(s:Source){
 const {bound,cfg,orderQuote,priorSettlements,issued,intentBindings,priorReturnedMinor}=s;
 // Ignore the just-allocated slot for this exact target, but bind every other claim/hint.
 return {bound,cfg,orderQuote,priorSettlements,issued,priorReturnedMinor,intentBindings:intentBindings.filter(b=>!(b.kind===bound.kind&&b.returnId===bound.returnId))};
}
async function attested(cfg:TestConfig){try{const shop=testShop(cfg);await shop.attest();return shop;}catch{throw unavailable();}}
function view(i:Intent,targetId:string){return {test:true,state:'SUBMITTED',kind:i.kind,targetId,totalMinor:i.totalMinor,currency:'RUB',hintReceived:!!i.hint};}
function canStartRefund(s:Source){
 const common=!s.item?.prior&&!s.otherIncomplete&&s.priorSettlements.length===s.issued.batches.length&&s.orderQuote.totalMinor-s.priorReturnedMinor-s.bound.totalMinor>=100;
 if(!common)return false;
 if(s.split)return splitRefundEnabled()&&(s.priorReturnedMinor===0||multiEnabled()&&s.priorReturnedMinor>=100)&&
  !s.intentBindings.some(b=>b.kind==='SETTLEMENT'&&b.hint&&b.hint.providerId!==s.priorSettlements.find(p=>p.operationKey===b.operationKey)?.receiptId);
 return !s.additional?s.priorReturnedMinor===0:multiEnabled()&&s.priorReturnedMinor>=100;
}
function current(s:Source,i:Intent,targetId:string){
 const receipt=s.priorSettlements[0]?.receiptId;
 if(i.kind==='SETTLEMENT'&&receipt&&i.hint&&i.hint.providerId!==receipt)throw changed();
 const state=i.kind==='PARTIAL_REFUND'&&s.item?.prior?'VERIFIED':i.kind==='SETTLEMENT'&&receipt?
  (i.hint?.providerId===receipt?'REGISTERED':'OBSERVED'):'SUBMITTED';
 return {...view(i,targetId),state};
}
type Shop=Awaited<ReturnType<typeof attested>>;
async function inspect(s:Source,shop:Shop,mode:'SETTLEMENT'|'REFUND'|'OBSERVE'){
 if(mode==='REFUND'&&(s.additional||s.split)){
  let r;try{r=await shop.refundPreflight({...s.issued,targetId:s.bound.returnId!});}catch{throw unavailable();}
  if(r.state==='AWAITING')throw unavailable();
  if(r.state!=='CONFIRMED'||!('refundedMinor' in r)||r.refundedMinor!==s.priorReturnedMinor||r.settlements.length!==s.issued.batches.length||
    !isDeepStrictEqual(r.settlements,s.priorSettlements))throw changed();
  for(const binding of s.intentBindings){
   if(binding.prepaymentReceiptId!==r.prepaymentReceiptId||binding.kind==='SETTLEMENT'&&binding.hint&&binding.hint.providerId!==r.settlements.find(p=>p.operationKey===binding.operationKey)?.receiptId||
    binding.kind==='PARTIAL_REFUND'&&(binding.settlementReceiptId!==r.settlementReceiptId||binding.settlementScope!==null&&!isDeepStrictEqual(binding.settlementScope,r.settlements)||binding.hint&&!r.observedRefunds.some(o=>o.caseId===binding.returnId&&o.refundId===binding.hint?.providerId)))throw changed();
  }
  return r;
 }
 let r:SingleIssueResult;
 try{r=await shop.singleIssue({quote:s.orderQuote,paymentId:s.bound.paymentId,attemptId:s.bound.attemptId,mode});}
 catch{throw unavailable();}
 if(r.state==='AWAITING')throw unavailable();
 if(r.state!=='CONFIRMED')throw changed();
 if(s.priorSettlements.length&&(s.priorSettlements.length!==1||s.priorSettlements[0].operationKey!==s.bound.operationKey||
  s.priorSettlements[0].paymentReceiptId!==r.prepaymentReceiptId||s.priorSettlements[0].receiptId!==r.settlementReceiptId))throw changed();
 return r;
}
export async function bindReceipts(tx:Db,s:{bound:{attemptId:string;shopId:string}},r:Extract<SingleIssueResult,{state:'CONFIRMED'}>|import('./sandbox-provider.mjs').RefundPreflight|import('./sandbox-provider.mjs').SplitSettlementProof){
 const {attemptId,shopId}=s.bound;
 const roles='receiptRoles' in r?r.receiptRoles:[{receiptId:r.prepaymentReceiptId,kind:'PREPAYMENT',refundId:null},...(r.settlementReceiptId?[{receiptId:r.settlementReceiptId,kind:'SETTLEMENT',refundId:null}]:[])];
 await assertKnownSplitHints(tx,attemptId,shopId,roles,'settlements' in r?r.settlements:[]);
 await tx.marketProviderReceiptIdentity.createMany({data:[...roles].sort((a,b)=>a.receiptId<b.receiptId?-1:1).map(role=>({...role,attemptId,shopId})),skipDuplicates:true});
 const rows=await tx.marketProviderReceiptIdentity.findMany({where:{shopId,receiptId:{in:roles.map(x=>x.receiptId)}}});
 if(rows.length!==roles.length||roles.some(role=>!rows.some(r=>r.receiptId===role.receiptId&&r.kind===role.kind&&r.attemptId===attemptId&&r.refundId===role.refundId)))throw changed();
 const observed=new Map(r.documents.map(d=>[d.receiptId,d]));
 const known=await tx.marketProviderFiscalDocumentEvidence.findMany({where:{shopId,receiptId:{in:roles.map(role=>role.receiptId)}},
  select:{receiptId:true,storageNumber:true,documentNumber:true}});
 for(const d of known){const next=observed.get(d.receiptId);if(!next)throw unavailable();if(!isDeepStrictEqual(next,d))throw changed();}
 for(const document of [...r.documents].sort((a,b)=>{const x=a.storageNumber+'|'+a.documentNumber,y=b.storageNumber+'|'+b.documentNumber;return x<y?-1:x>y?1:0;})){
  const same=await tx.marketProviderFiscalDocumentEvidence.findUnique({where:{shopId_storageNumber_documentNumber:{shopId,storageNumber:document.storageNumber,documentNumber:document.documentNumber}},select:{receiptId:true}});
  if(same&&same.receiptId!==document.receiptId)throw changed();
  if(!known.some(d=>d.receiptId===document.receiptId))
   await tx.marketProviderFiscalDocumentEvidence.create({data:{shopId,...document}});
 }
}
export async function lockWriteAdmission(tx:Db){
 await lockMarketStorefront(tx);
 // Established CMS writers hold the advisory lock exclusively. Also lock the row
 // against a direct settings update, then re-read under both locks.
 await tx.$queryRaw`SELECT id FROM "SiteSettings" WHERE id='default' FOR SHARE`;
 await requireMarketPilot(tx);
 if((await getMarketStorefront(tx)).paymentProvider!=='YOOKASSA')throw changed();
}
@Injectable()
export class MarketProviderPostIssueIntentService{
 constructor(private readonly db:PrismaService,private readonly reviews:MarketProviderReturnReviewService){}
 async read(actor:Actor,kind:Kind,raw:string){
  scope(actor,kind);const id=marketKey(raw),s=await this.db.$transaction(tx=>source(tx,actor,kind,id,false,true));
  if(!s.existing)throw new NotFoundException();exact(s,s.existing);return current(s,s.existing,id);
 }
 /** Local capability only: deliberately no merchant attestation or external GET/POST on render. */
 async availability(actor:Actor,kind:Kind,raw:string){
  scope(actor,kind);const id=marketKey(raw);
  const blocked={test:true,kind,targetId:id,state:'BLOCKED',eligible:false,existing:false,canReconcile:false,externalVerified:false};
  try{
   return await this.db.$transaction(async tx=>{
    const s=await source(tx,actor,kind,id,false,true);
    const terms={...blocked,version:s.orderQuote.version,totalMinor:s.bound.totalMinor,currency:'RUB'};
    if(s.existing){exact(s,s.existing);
     return {...terms,...current(s,s.existing,id),existing:true,canReconcile:s.targetOpen};
    }
    if(kind==='SETTLEMENT'&&s.priorSettlements.length)return {...terms,state:'OBSERVED',canReconcile:true,hintReceived:false};
    if(kind==='PARTIAL_REFUND'&&s.item?.prior)return {...terms,state:'VERIFIED',hintReceived:false};
    if(!s.targetOpen||kind==='SETTLEMENT'&&s.partialIntent||kind==='PARTIAL_REFUND'&&!canStartRefund(s)||(await getMarketStorefront(tx)).paymentProvider!=='YOOKASSA')return terms;
    try{testShop(s.cfg);}catch{return terms;}
    return {...terms,state:'READY',eligible:true};
   },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
  }catch(e){if(e instanceof ConflictException)return blocked;throw e;}
 }
 async start(actor:Actor,kind:Kind,raw:string,i:Confirm){
  scope(actor,kind);const id=marketKey(raw);
  if(i.confirmed!==true)throw new BadRequestException('Подтвердите тестовую операцию.');
  const s=await this.db.$transaction(tx=>source(tx,actor,kind,id),{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
  if(i.version!==s.orderQuote.version||i.expectedTotalMinor!==s.bound.totalMinor)throw changed();
  if(s.existing){exact(s,s.existing);return current(s,s.existing,id);}
  if(kind==='PARTIAL_REFUND'&&!canStartRefund(s)||kind==='SETTLEMENT'&&s.partialIntent)throw changed();
  const shop=await attested(s.cfg),proof=await inspect(s,shop,kind==='SETTLEMENT'?'SETTLEMENT':'REFUND');
  if(kind==='SETTLEMENT'&&proof.settlementReceiptId)
   return this.reconcile(actor,kind,id);
  const slot=await this.db.$transaction(async tx=>{
   await lockWriteAdmission(tx);
   const live=await source(tx,actor,kind,id,true);
   if(live.existing){exact(live,live.existing);return {intent:live.existing,dispatch:false};}
   if(!isDeepStrictEqual(projection(live),projection(s))||kind==='PARTIAL_REFUND'&&!canStartRefund(live))throw changed();
   await bindReceipts(tx,live,proof);
   const data={...live.bound,id:randomUUID(),actorId:actor.sub,prepaymentReceiptId:proof.prepaymentReceiptId,settlementReceiptId:proof.settlementReceiptId,
    quote:live.bound.quote as unknown as Prisma.InputJsonValue};
   const intent=live.split?await tx.marketProviderSplitRefundIntent.create({data:{...data,returnId:data.returnId!,operationKey:null,settlementReceiptId:null,
     settlementScope:live.priorSettlements as unknown as Prisma.InputJsonValue,priorReturnedMinor:live.priorReturnedMinor},include:{hint:{select:{providerId:true}}}}):
    live.additional?await tx.marketProviderAdditionalRefundIntent.create({data:{...data,operationKey:data.operationKey!,returnId:data.returnId!,settlementReceiptId:data.settlementReceiptId!,priorReturnedMinor:live.priorReturnedMinor},include:{hint:{select:{providerId:true}}}}):
    await tx.marketProviderPostIssueIntent.create({data:{...data,operationKey:data.operationKey!},include:{hint:{select:{providerId:true}}}});
   return {intent,dispatch:true};
  }).catch((e:unknown)=>{if((e as {code?:string})?.code==='P2002')throw changed();throw e;});
  if(!slot.dispatch)return view(slot.intent,id);
  // Only the writer of the durable intent ever dispatches. A failed second preflight, lost
  // response, rollback or process crash leaves a permanent reconciliation slot, not a retry.
  try{
   return await this.db.$transaction(async tx=>{
    await lockWriteAdmission(tx);
    const f=await source(tx,actor,kind,id,true),intent=f.existing;
    if(!intent||intent.id!==slot.intent.id||intent.hint)throw changed();
    exact(f,intent);
    if(!isDeepStrictEqual(projection(f),projection(s))||kind==='PARTIAL_REFUND'&&!canStartRefund(f))throw changed();
    const merchant=await attested(f.cfg),fresh=await inspect(f,merchant,kind==='SETTLEMENT'?'SETTLEMENT':'REFUND');
    if(fresh.prepaymentReceiptId!==intent.prepaymentReceiptId||fresh.settlementReceiptId!==intent.settlementReceiptId)throw changed();
    await bindReceipts(tx,f,fresh);
    const reply=await merchant.dispatchPostIssue({kind,key:intent.id,paymentId:intent.paymentId,quote:f.bound.quote,returnId:intent.returnId,originalTotalMinor:f.orderQuote.totalMinor-f.priorReturnedMinor,additional:f.additional||f.split&&f.priorReturnedMinor>0,splitRefund:f.split});
    const hd={intentId:intent.id,providerId:providerId(reply.id)};
    const hint=f.split?await tx.marketProviderSplitRefundHint.create({data:hd,select:{providerId:true}}):f.additional?await tx.marketProviderAdditionalRefundHint.create({data:hd,select:{providerId:true}}):await tx.marketProviderPostIssueHint.create({data:hd,select:{providerId:true}});
    return view({...intent,hint},id);
   },{timeout:45000});
  }catch{return view(slot.intent,id);}
 }
 async reconcile(actor:Actor,kind:Kind,raw:string){
  scope(actor,kind);const id=marketKey(raw);
  const s=await this.db.$transaction(tx=>source(tx,actor,kind,id),{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
  const intent=s.existing;if(intent)exact(s,intent);
  if(kind==='PARTIAL_REFUND'&&!intent)throw new NotFoundException();
  const shop=await attested(s.cfg);
  if(kind==='SETTLEMENT'){
   const observed=await inspect(s,shop,'OBSERVE');
   if(intent&&(intent.prepaymentReceiptId!==observed.prepaymentReceiptId||intent.hint&&intent.hint.providerId!==observed.settlementReceiptId&&observed.settlementReceiptId))throw changed();
   // If the POST response was lost, there is no provider-side handover marker. Do not claim authorship.
   const state=observed.settlementReceiptId?(intent?.hint?'REGISTERED':'OBSERVED'):'AWAITING';
   await this.db.$transaction(async tx=>{
    const live=await source(tx,actor,kind,id,true);
    if(!isDeepStrictEqual(projection(live),projection(s))||!isDeepStrictEqual(live.existing,intent))throw unavailable();
    await bindReceipts(tx,live,observed);
    if(observed.settlementReceiptId&&!live.priorSettlements.length){
     const scopeDigest=createHash('sha256').update(JSON.stringify([live.bound.quote.lines,live.bound.quote.totalMinor])).digest('hex');
     await tx.marketProviderSettlementEvidence.create({data:{scopeDigest,attemptId:live.bound.attemptId,operationKey:live.bound.operationKey!,
      shopId:live.bound.shopId,receiptId:observed.settlementReceiptId,paymentReceiptId:observed.prepaymentReceiptId}});
    }
   });
   return {test:true,state,kind,targetId:id,totalMinor:s.bound.totalMinor,currency:'RUB',hintReceived:!!intent?.hint};
  }
  let hint:string|null,state:string;
  try{
   hint=intent!.hint?.providerId??await shop.findRefund(intent!.paymentId,id);
   if(!hint)return {...view(intent!,id),state:'AWAITING'};
   const refund=await shop.exchange({method:'GET',path:'/v3/refunds/'+providerId(hint)});
   state=verifyRead({kind:'refund',key:id,provider_id:hint},s.bound.quote,s.bound.shopId,refund,s.bound.paymentId);
  }catch{throw unavailable();}
  if(state==='PENDING')return {...view(intent!,id),state:'AWAITING'};
  if(state!=='SUCCEEDED')throw changed();
  // Reuse the independent aggregate and registered fiscal proof. It must observe the same
  // refund ID; neither this service nor the review endpoint releases quarantine or stock.
  const proof=await this.reviews.check(actor,id,hint,{paymentReceiptId:intent!.prepaymentReceiptId,settlementReceiptId:intent!.settlementReceiptId});
  return {...proof,kind,targetId:id,totalMinor:proof.creditMinor,currency:'RUB',hintReceived:!!intent!.hint};
 }
}
