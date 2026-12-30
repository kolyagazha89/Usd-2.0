import {russianStageWhere} from '../common/sporting-scope';
import {marketConnectionUsesUtc} from './market-connection-clock';
import {BadRequestException,NotFoundException,ServiceUnavailableException} from '@nestjs/common';
import {createHash,randomBytes} from 'node:crypto';
import type {Prisma} from '../generated/prisma/client';
import {marketPilotEnabled} from './market-reservation.service';
import {getMarketStorefront,lockMarketStorefront} from './market-storefront-policy';
import {marketSandboxEnabled} from './market-sandbox-policy';

export const eventPickupProofPattern=/^[A-Za-z0-9_-]{43}$/;
export const pickupProofLifetimeMs=120_000;
export const pickupProofRemintMs=5_000;
export const eventPickupProofEnabled=(env:Record<string,string|undefined>=process.env)=>
 marketSandboxEnabled(env)&&env.USD_MARKET_SYNTHETIC_PICKUP_PROOF_ENABLED==='true'&&!!env.USD_MARKET_SYNTHETIC_PICKUP_STAGE_ID;
export const unavailablePickupProof=()=>new NotFoundException('Нет доступной выдачи по USD ID. Проверьте этап или обновите QR.');
export function pickupProofDigest(value:unknown){
 if(typeof value!=='string'||!eventPickupProofPattern.test(value))throw new BadRequestException('Нужен действующий QR выдачи из USD ID.');
 return createHash('sha256').update('usd-market-event-pickup:v1:').update(value).digest('hex');
}
export function generatePickupProof(){return randomBytes(32).toString('base64url')}

export type ActiveEventPickupScope={stageId:string;warehouseId:string;stageName:string;warehouseName:string};
/** One canonical scope for the new QR and the legacy-PIN exclusion. Lock before any order row on writes. */
export async function activeEventPickupScope(tx:Prisma.TransactionClient,lock=false):Promise<ActiveEventPickupScope|null>{
 if(!eventPickupProofEnabled())return null;
 const settings=await (lock?lockMarketStorefront(tx):getMarketStorefront(tx));
 const scope=settings.eventPickup;
 if(!scope||scope.stageId!==process.env.USD_MARKET_SYNTHETIC_PICKUP_STAGE_ID||!await marketPilotEnabled(tx))return null;
 if(!lock){
  const [stage,warehouse]=await Promise.all([
   tx.stage.findFirst({where:{id:scope.stageId,...russianStageWhere(),isDeleted:false,status:'PUBLISHED'},select:{name:true}}),
   tx.marketWarehouse.findFirst({where:{id:scope.warehouseId,isActive:true},select:{name:true}}),
  ]);
  return stage&&warehouse?{...scope,stageName:stage.name,warehouseName:warehouse.name}:null;
 }
 const [stage]=await tx.$queryRaw<{name:string}[]>`
  SELECT g.name FROM "Stage" g JOIN "Season" s ON s.id=g."seasonId"
  WHERE g.id=${scope.stageId} AND g."isDeleted"=false AND g.status='PUBLISHED'
   AND (s."seriesCode" IS NULL OR s."seriesCode"='RU') FOR SHARE OF g`;
 const [warehouse]=await tx.$queryRaw<{name:string}[]>`
  SELECT name FROM "MarketWarehouse" WHERE id=${scope.warehouseId} AND "isActive"=true FOR SHARE`;
 return stage&&warehouse?{...scope,stageName:stage.name,warehouseName:warehouse.name}:null;
}

export async function requirePickupUtcConnection(tx:Prisma.TransactionClient) {
 if(!await marketConnectionUsesUtc(tx)){
  throw new ServiceUnavailableException({code:'MARKET_PICKUP_CLOCK_UNAVAILABLE',
   message:'Выдача по USD ID временно недоступна: для подключения склада требуется UTC.'});
 }
}

export function usesEventPickupProof(scope:ActiveEventPickupScope|null,order:{
 warehouseId:string;checkout:{method:string;warehouseId:string;eventId:string|null}|null;offlineLocks?:readonly unknown[];
}){
 return !!scope&&order.checkout?.method==='EVENT'&&order.warehouseId===scope.warehouseId&&
  order.checkout.warehouseId===scope.warehouseId&&order.checkout.eventId===scope.stageId&&!order.offlineLocks?.length;
}
