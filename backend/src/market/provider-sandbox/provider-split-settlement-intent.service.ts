import {BadRequestException,ConflictException,ForbiddenException,Injectable,NotFoundException,ServiceUnavailableException} from '@nestjs/common';
import {randomUUID,createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import type {AuthenticatedRequest} from '../../auth/authenticated-request';
import {Prisma} from '../../generated/prisma/client';
import type {MarketProviderSplitSettlementIntent} from '../../generated/prisma/client';
import {PrismaService} from '../../prisma/prisma.service';
import {getMarketStorefront} from '../market-storefront-policy';
import {marketKey} from '../market-reservation.service';
import {bindReceipts,lockWriteAdmission} from './provider-post-issue-intent.service';
import {loadProviderIssuedOrder,reviewEnabled} from './provider-return-review.service';
import {providerId} from './contract.mjs';
import {testShop,type SplitSettlementProof,type IssueBatch} from './sandbox-provider.mjs';

type Actor=AuthenticatedRequest['user'];type Db=Prisma.TransactionClient;
type Intent=MarketProviderSplitSettlementIntent & {hint:{providerId:string}|null};
type Confirm={confirmed:boolean;version:number;expectedTotalMinor:number};
const changed=()=>new ConflictException('Раздельная выдача или чек не подтверждены. Новая операция не отправлена.');
const retry=()=>new ServiceUnavailableException('Ответ тестового магазина не подтверждён. Повторите сверку, не создавая новый чек.');
const digest=(batch:IssueBatch)=>createHash('sha256').update(JSON.stringify([batch.quote.lines,batch.quote.totalMinor])).digest('hex');
function scope(actor:Actor){
 if(!reviewEnabled()||process.env.USD_MARKET_PROVIDER_TEST_POST_ISSUE_WRITE_ENABLED!=='true'||process.env.USD_MARKET_PROVIDER_TEST_SPLIT_SETTLEMENT_ENABLED!=='true')throw new NotFoundException();
 if(actor?.role!=='ADMIN')throw new ForbiddenException();
}
function operation(raw:string){const op=marketKey(raw);if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(op))throw new BadRequestException('Неверная операция выдачи.');return op;}
async function source(tx:Db,actor:Actor,orderId:string,lock=false){
 scope(actor);const {issued,cfg,intentBindings}=await loadProviderIssuedOrder(tx,actor,orderId,lock);
 if(issued.batches.length<2||issued.batches.some(b=>b.quote.totalMinor<100||b.quote.totalMinor>=issued.quote.totalMinor))throw changed();
 const slots=await tx.marketProviderSplitSettlementIntent.findMany({where:{attemptId:issued.attemptId},include:{hint:{select:{providerId:true}}},orderBy:{operationKey:'asc'}});
 const settlementBindings=intentBindings.filter(b=>b.kind==='SETTLEMENT');
 if(settlementBindings.length!==slots.length||settlementBindings.some(b=>!slots.some(s=>s.operationKey===b.operationKey)))throw changed();
 const hints=slots.flatMap(s=>s.hint?[s.hint.providerId]:[]);if(new Set(hints).size!==hints.length)throw changed();
 for(const row of issued.priorSettlements){const batch=issued.batches.find(b=>b.operationKey===row.operationKey);if(!batch||row.scopeDigest!==digest(batch))throw changed();}
 for(const row of slots){const batch=issued.batches.find(b=>b.operationKey===row.operationKey);if(!batch||row.shopId!==cfg.shopId||row.paymentId!==issued.paymentId||row.scopeDigest!==digest(batch)||row.totalMinor!==batch.quote.totalMinor||!isDeepStrictEqual(row.quote,batch.quote))throw changed();
  const proof=issued.priorSettlements.find(p=>p.operationKey===row.operationKey);if(proof&&(row.prepaymentReceiptId!==proof.paymentReceiptId||row.hint&&row.hint.providerId!==proof.receiptId))throw changed();}
 return {issued,cfg,slots,intentBindings};
}
type Source=Awaited<ReturnType<typeof source>>;
function selected(s:Source,op:string){const batch=s.issued.batches.find(b=>b.operationKey===op);if(!batch)throw new NotFoundException();return {batch,intent:s.slots.find(i=>i.operationKey===op),proof:s.issued.priorSettlements.find(p=>p.operationKey===op)};}
function unchanged(a:Source,b:Source,op:string){
 return isDeepStrictEqual(a.issued,b.issued)&&isDeepStrictEqual(a.cfg,b.cfg)&&
  isDeepStrictEqual(a.slots.filter(i=>i.operationKey!==op),b.slots.filter(i=>i.operationKey!==op))&&
  isDeepStrictEqual(a.intentBindings.filter(i=>i.kind!=='SETTLEMENT'||i.operationKey!==op),b.intentBindings.filter(i=>i.kind!=='SETTLEMENT'||i.operationKey!==op));
}
function canSend(s:Source,op:string){return !s.slots.some(i=>i.operationKey!==op&&!s.issued.priorSettlements.some(p=>p.operationKey===i.operationKey))&&
 !s.intentBindings.some(b=>b.kind==='PARTIAL_REFUND')&&!s.issued.cases.some(c=>!!c.prior);}
function view(s:Source,op:string,allowed:boolean){
 const {batch,intent,proof}=selected(s,op);const state=proof?intent?.hint?'REGISTERED':'OBSERVED':intent?'SUBMITTED':allowed&&canSend(s,op)?'READY':'BLOCKED';
 return {test:true,targetId:s.issued.quote.orderId,kind:'SETTLEMENT',operationKey:op,version:batch.quote.version,totalMinor:batch.quote.totalMinor,quantity:batch.quote.lines.reduce((n,l)=>n+l.qty,0),currency:'RUB',
 state,eligible:state==='READY',existing:!!intent,canReconcile:true,externalVerified:false,hintReceived:!!intent?.hint};
}
async function inspect(s:Source,op:string,mode:'SETTLEMENT_PREFLIGHT'|'SETTLEMENT_OBSERVE'){
 let shop:ReturnType<typeof testShop>,proof;
 try{shop=testShop(s.cfg);await shop.attest();proof=await shop.splitSettlement({...s.issued,targetId:op,mode});}catch{throw retry();}
 if(proof.state==='AWAITING')throw retry();
 if(proof.state!=='CONFIRMED'||!('settlements' in proof))throw changed();
 for(const slot of s.slots){const match=proof.settlements.find(p=>p.operationKey===slot.operationKey);
  if(slot.prepaymentReceiptId!==proof.prepaymentReceiptId||slot.hint&&(match&&slot.hint.providerId!==match.receiptId||
   proof.receiptRoles.some(r=>r.receiptId===slot.hint?.providerId)&&match?.receiptId!==slot.hint.providerId))throw changed();}
 return {shop,proof};
}
async function bind(tx:Db,s:Source,p:SplitSettlementProof){await bindReceipts(tx,{bound:{attemptId:s.issued.attemptId,shopId:s.cfg.shopId}},p);}
async function persist(tx:Db,s:Source,p:SplitSettlementProof){
 await bind(tx,s,p);const missing=p.settlements.filter(x=>!s.issued.priorSettlements.some(old=>old.operationKey===x.operationKey));
 if(missing.length)await tx.marketProviderSettlementEvidence.createMany({data:missing.map(m=>({...m,attemptId:s.issued.attemptId,shopId:s.cfg.shopId}))});
}
@Injectable()
export class MarketProviderSplitSettlementIntentService{
 constructor(private readonly db:PrismaService){}
 async availability(actor:Actor,raw:string){
  scope(actor);const id=marketKey(raw);
  try{return await this.db.$transaction(async tx=>{
   const s=await source(tx,actor,id);let allowed=(await getMarketStorefront(tx)).paymentProvider==='YOOKASSA';try{testShop(s.cfg);}catch{allowed=false;}
   return {test:true,targetId:id,externalVerified:false,items:s.issued.batches.map(b=>view(s,b.operationKey,allowed))};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});}catch(e){if(e instanceof ConflictException)return {test:true,targetId:id,externalVerified:false,items:[]};throw e;}
 }
 async read(actor:Actor,raw:string,key:string){scope(actor);const id=marketKey(raw),op=operation(key),s=await this.db.$transaction(tx=>source(tx,actor,id));
  const {intent,proof}=selected(s,op);if(!intent&&!proof)throw new NotFoundException();return view(s,op,false);}
 async start(actor:Actor,raw:string,key:string,i:Confirm){
  scope(actor);const id=marketKey(raw),op=operation(key);if(i.confirmed!==true)throw new BadRequestException('Подтвердите тестовую операцию.');
  const s=await this.db.$transaction(tx=>source(tx,actor,id),{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
  const {batch,intent,proof}=selected(s,op);if(batch.quote.version!==i.version||batch.quote.totalMinor!==i.expectedTotalMinor)throw changed();
  if(intent||proof)return view(s,op,false);if(!canSend(s,op))throw changed();
  const first=(await inspect(s,op,'SETTLEMENT_PREFLIGHT')).proof;
  if(first.settlementReceiptId)return this.reconcile(actor,id,op);
  // Observe any other externally registered operation before another POST; do not make a new
  // dispatch compete with evidence that was not present in the caller's locked local snapshot.
  if(!isDeepStrictEqual(first.settlements,s.issued.priorSettlements))throw changed();
  const allocated=await this.db.$transaction(async tx=>{
   await lockWriteAdmission(tx);const live=await source(tx,actor,id,true);const target=selected(live,op);
   if(target.intent||target.proof)return {slot:target.intent,dispatch:false,state:view(live,op,false)};
   if(!unchanged(s,live,op)||!canSend(live,op))throw changed();await bind(tx,live,first);
   const slot=await tx.marketProviderSplitSettlementIntent.create({data:{id:randomUUID(),attemptId:s.issued.attemptId,operationKey:op,
    actorId:actor.sub,shopId:s.cfg.shopId,paymentId:s.issued.paymentId,prepaymentReceiptId:first.prepaymentReceiptId,
    quote:target.batch.quote as unknown as Prisma.InputJsonValue,scopeDigest:digest(target.batch),totalMinor:target.batch.quote.totalMinor},include:{hint:{select:{providerId:true}}}});
   return {slot,dispatch:true,state:{...view(live,op,false),state:'SUBMITTED',eligible:false,existing:true}};
  }).catch((e:unknown)=>{if((e as {code?:string})?.code==='P2002')throw changed();throw e;});
  if(!allocated.dispatch)return allocated.state;
  try{return await this.db.$transaction(async tx=>{
   await lockWriteAdmission(tx);const live=await source(tx,actor,id,true),t=selected(live,op);
   if(!t.intent||t.intent.id!==allocated.slot?.id||t.intent.hint||t.proof||!canSend(live,op)||!unchanged(s,live,op))throw changed();
   const {shop,proof:fresh}=await inspect(live,op,'SETTLEMENT_PREFLIGHT');
   if(fresh.settlementReceiptId||fresh.prepaymentReceiptId!==t.intent.prepaymentReceiptId||!isDeepStrictEqual(fresh.settlements,first.settlements))throw changed();
   await bind(tx,live,fresh);
   const result=await shop.dispatchPostIssue({kind:'SETTLEMENT',key:t.intent.id,paymentId:t.intent.paymentId,quote:t.batch.quote,returnId:null,originalTotalMinor:live.issued.quote.totalMinor,splitSettlement:true});
   await tx.marketProviderSplitSettlementHint.create({data:{intentId:t.intent.id,providerId:providerId(result.id)}});return {...allocated.state,hintReceived:true};
  },{timeout:45000});}catch{return allocated.state;}
 }
 async reconcile(actor:Actor,raw:string,key:string){
  scope(actor);const id=marketKey(raw),op=operation(key);
  const s=await this.db.$transaction(tx=>source(tx,actor,id),{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
  const {intent}=selected(s,op),{proof}=await inspect(s,op,'SETTLEMENT_OBSERVE');
  await this.db.$transaction(async tx=>{
   const live=await source(tx,actor,id,true);if(!unchanged(s,live,op)||!isDeepStrictEqual(selected(live,op).intent,intent))throw retry();await persist(tx,live,proof);
  });
  // Exact content proves observation, not causal origin of a lost receipt POST.
  return {...view(s,op,false),state:proof.settlementReceiptId?(intent?.hint?'REGISTERED':'OBSERVED'):'AWAITING'};
 }
}
