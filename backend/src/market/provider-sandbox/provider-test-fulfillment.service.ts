import {acceptedCdekForCheckout} from '../delivery/accepted-delivery';
import {BadRequestException, ConflictException, Injectable, NotFoundException, ServiceUnavailableException} from '@nestjs/common';
import {isDeepStrictEqual} from 'node:util';
import {Prisma} from '../../generated/prisma/client';
import {PrismaService} from '../../prisma/prisma.service';
import {marketKey, requireMarketPilot} from '../market-reservation.service';
import {marketConnectionUsesUtc} from '../market-connection-clock';
import {sandboxPickupEvent} from '../market-sandbox-event';
import {lockMarketStorefront, requireMarketStorefrontOpen} from '../market-storefront-policy';
import {snapshot, type Quote} from './contract.mjs';
import {providerTestEnabled, testReturnOrigin} from './provider-test.policy';

const hidden = () => new NotFoundException('Тестовое подтверждение недоступно');
const conflict = (message: string) => new ConflictException(message);
const immutableEvent = {id:true, checkoutId:true, requestKey:true, outcome:true, totalMinor:true, currency:true} as const;
const changed = () => conflict('Условия заказа изменились. Подтверждение не проведено.');

/** This explicit projection only consumes the local server-verified evidence. No provider client, callback or browser payment claim. */
@Injectable()
export class MarketProviderTestFulfillmentService {
 constructor(private readonly db: PrismaService) {}

 async confirm(ownerId: string, orderId: string, version: number, confirmed: boolean) {
  if(!providerTestEnabled() || process.env.USD_MARKET_PROVIDER_TEST_FULFILLMENT_ENABLED !== 'true' || !ownerId) throw hidden();
  if(confirmed !== true) throw new BadRequestException('Подтвердите передачу тестового заказа на выдачу');
  const id = marketKey(orderId);
  return this.db.$transaction(async tx => {
   const storefront = await lockMarketStorefront(tx);
   await requireMarketPilot(tx);
   if(!await marketConnectionUsesUtc(tx)) throw new ServiceUnavailableException({
    code:'MARKET_FULFILLMENT_CLOCK_UNAVAILABLE',message:'Подтверждение временно недоступно: подключению склада требуется UTC.'});
   const [orderLock] = await tx.$queryRaw<{expiryMs:bigint}[]>`SELECT
    (extract(epoch from "expiresAt")*1000)::bigint AS "expiryMs" FROM "MarketOrder"
    WHERE id=${id} AND "userId"=${ownerId} FOR UPDATE`;
   if(!orderLock) throw hidden();
   const [attemptLock] = await tx.$queryRaw<{id:string}[]>`SELECT id FROM "MarketProviderTestAttempt"
    WHERE "orderId"=${id} AND "ownerId"=${ownerId} FOR UPDATE`;
   if(!attemptLock) throw hidden();
   const attempt = await tx.marketProviderTestAttempt.findUniqueOrThrow({where:{id:attemptLock.id},
    include:{fulfillment:{select:{event:{select:immutableEvent}}}}});
   const order = await tx.marketOrder.findUniqueOrThrow({where:{id},select:{
    id:true, state:true, currency:true, totalMinor:true, warehouseId:true, receivingMethod:true, receivingStageId:true,
    checkout:{include:{events:{select:{id:true},take:1}}}, offlineLocks:{where:{state:'HELD'},select:{batchId:true},take:1},
   }});
   const plan = order.checkout;
   if(!plan || version !== attempt.quoteVersion || version !== plan.version || plan.id !== attempt.checkoutId) throw changed();
   const prior = attempt.fulfillment?.event;
   if(prior) {
    // A replay reports a receipt for the original operation, not a fresh state transition.
    // In particular it cannot re-open a subsequently cancelled or issued order.
    if(prior.requestKey !== attempt.id || prior.checkoutId !== plan.id || prior.totalMinor !== plan.totalMinor || prior.currency !== plan.currency ||
       prior.outcome !== 'APPROVED' || order.state==='HELD') throw changed();
    return {test:true, orderId:id, eventId:prior.id, state:order.state, replay:true};
   }
   requireMarketStorefrontOpen(storefront);
   if(storefront.paymentProvider !== 'YOOKASSA' || attempt.state !== 'SUCCEEDED' || attempt.fiscalState !== 'REGISTERED' ||
      !attempt.providerId || !testReturnOrigin() || attempt.shopId !== process.env.USD_YK_TEST_SHOP_ID ||
      !isDeepStrictEqual(attempt.fiscalPolicy,{wire:1,returnOrigin:testReturnOrigin(),email:process.env.USD_YK_TEST_RECEIPT_EMAIL,
        vat:Number(process.env.USD_YK_TEST_VAT),tax:Number(process.env.USD_YK_TEST_TAX_SYSTEM)}))
    throw conflict('Нужны сверенный тестовый платёж и зарегистрированный чек этого магазина');
   if(order.state !== 'HELD' || plan.events.length || order.offlineLocks.length ||
      order.receivingMethod !== plan.method || order.receivingStageId !== plan.eventId) throw changed();
   if(plan.method === 'EVENT' && (await sandboxPickupEvent(tx,storefront,order.warehouseId,'provider-write'))?.id !== plan.eventId)
    throw conflict('Выдача на этом этапе больше недоступна');
   const [warehouse] = await tx.$queryRaw<{id:string}[]>`SELECT id FROM "MarketWarehouse" WHERE id=${order.warehouseId} AND "isActive" FOR SHARE`;
   if(!warehouse) throw changed();
   // Freeze inventories in the same SKU order as reserve/release and check the ledger for this particular order;
   // an aggregate held for some other customer is insufficient.
   const rows = await tx.$queryRaw<{inventoryId:string;skuId:string;warehouseId:string;reserved:number;onHand:number;
     quantity:number;issuedQuantity:number;priceMinor:number;subtotalMinor:number}[]>`
    SELECT l."inventoryId", i."skuId", i."warehouseId", i.reserved, i."onHand",
     l.quantity, l."issuedQuantity", l."priceMinor", l."subtotalMinor"
    FROM "MarketOrderLine" l JOIN "MarketInventory" i ON i.id=l."inventoryId"
    WHERE l."orderId"=${id} ORDER BY i."skuId" FOR SHARE OF i,l`;
   const moves = await tx.marketStockMovement.findMany({where:{orderId:id},select:{inventoryId:true,actorUserId:true,kind:true,reservedDelta:true,onHandDelta:true,quarantineDelta:true,reservedAfter:true,onHandAfter:true}});
   const byInventory = new Map(moves.map(m=>[m.inventoryId,m]));
   if(!rows.length || moves.length!==rows.length || byInventory.size!==rows.length || rows.some(l=>{
    const m=byInventory.get(l.inventoryId);
    return l.issuedQuantity!==0 || l.subtotalMinor!==l.quantity*l.priceMinor || l.warehouseId!==plan.warehouseId ||
      l.reserved<l.quantity || l.reserved>l.onHand || !m || m.kind!=='RESERVE' || m.actorUserId!==ownerId || m.reservedDelta!==l.quantity ||
      m.onHandDelta!==0 || m.quarantineDelta!==0 || m.reservedAfter<l.quantity || m.reservedAfter>m.onHandAfter;
   })) throw conflict('Складской резерв не подтверждён');
   const requiresCdek=plan.method==='COURIER'&&(plan.destination==='CDEK'||process.env.USD_CDEK_ORDER_PREVIEW==='true');
   const accepted=requiresCdek?await acceptedCdekForCheckout(tx,ownerId,id,plan,process.env,true):null;
   if(requiresCdek&&!accepted)throw changed();
   const expiryMs=accepted?Math.min(Number(orderLock.expiryMs),Date.parse(accepted.expiresAt)):Number(orderLock.expiryMs);
   let current:Quote;
   try {current=snapshot({...order,expiresAt:expiryMs,lines:rows.map(l=>({skuId:l.skuId,qty:l.quantity,unitMinor:l.priceMinor}))},plan);}
   catch {throw changed();}
   if(!isDeepStrictEqual(current,attempt.quote)) throw changed();
   // Database wall clock at the actual transition, after all potential lock waits.
   const updated = await tx.$executeRaw`UPDATE "MarketOrder" SET state='TEST_PAID' WHERE id=${id}
    AND "userId"=${ownerId} AND state='HELD' AND "expiresAt">clock_timestamp() AND to_timestamp(${expiryMs}::double precision / 1000)>clock_timestamp()`;
   if(updated!==1) throw conflict('Тестовый резерв истёк');
   const event = await tx.marketSandboxPaymentEvent.create({data:{requestKey:attempt.id,
    checkoutId:plan.id,outcome:'APPROVED',totalMinor:current.totalMinor,currency:current.currency},select:{id:true}});
   await tx.marketProviderTestFulfillment.create({data:{attemptId:attempt.id,eventId:event.id}});
   return {test:true,orderId:id,eventId:event.id,state:'TEST_PAID' as const,replay:false};
  }, {isolationLevel:Prisma.TransactionIsolationLevel.ReadCommitted,timeout:15_000});
 }
}
