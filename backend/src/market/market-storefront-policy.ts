import { BadRequestException, ConflictException } from '@nestjs/common';

import {readDeliverySetup, type MarketDeliverySetup} from './market-delivery-policy';
import type { Prisma } from '../generated/prisma/client';

export type PaymentProvider = 'NONE' | 'YOOKASSA';
export const storefrontDefaults = {
  catalogTitle: 'Собственный мерч USD',
  catalogIntro: '',
  reserveMinutes: 15,
  storefrontPaused: false,
  paymentProvider: 'NONE' as PaymentProvider,
};
export type EventPickup={stageId:string;warehouseId:string};
export type MarketStorefront = typeof storefrontDefaults & {eventPickup?:EventPickup|null;eventPickups?:EventPickup[];deliverySetup?:MarketDeliverySetup|null};
export const maxMarketEventPickups=20;
const pickupKey=(value:unknown):value is string=>typeof value==='string'&&/^[a-z0-9_-]{1,128}$/i.test(value);
export const pickupStageStatus=['PUBLISHED'] as const;
function readEventPickup(raw:unknown):EventPickup|null{
 const value=record(raw);
 return Object.keys(value).length===2&&pickupKey(value.stageId)&&pickupKey(value.warehouseId)
   ?{stageId:value.stageId,warehouseId:value.warehouseId}:null;
}
function readEventPickups(raw:unknown):EventPickup[]|null {
 const parsed=Array.isArray(raw)&&raw.length<=maxMarketEventPickups?raw.map(readEventPickup):null;
 if(!parsed||!parsed.every((row):row is EventPickup=>row!==null)||new Set(parsed.map(row=>row.stageId)).size!==parsed.length)return null;
 return parsed;
}

/** An explicit list (including []) overrides the legacy single assignment. */
export function marketEventPickups(settings:MarketStorefront):EventPickup[] {
 return settings.eventPickups??(settings.eventPickup?[settings.eventPickup]:[]);
}
export function eventPickupOnWarehouse(settings:MarketStorefront,warehouseId:string,eventId:string|null){
 return marketEventPickups(settings).find(row=>row.stageId===eventId&&row.warehouseId===warehouseId);
}
export function readMarketEventStage(db:Pick<Prisma.TransactionClient,'stage'>,stageId:string,fixture=false) {
 return db.stage.findFirst({where:{id:stageId,isDeleted:false,status:{in:fixture?['PUBLISHED','COMPLETED']:[...pickupStageStatus]}},
  select:{id:true,name:true}});
}
const validMinutes = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 5 && value <= 60;
const record = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
const text = (value: unknown, limit: number): value is string =>
  typeof value === 'string' && value.trim().length <= limit && !/[\u0000-\u0008\u000e-\u001f\u007f]/u.test(value);

export function readMarketStorefront(raw: unknown): MarketStorefront {
  const { catalogTitle, catalogIntro, reserveMinutes, storefrontPaused, paymentProvider, eventPickup, eventPickups, deliverySetup } = record(raw);
  return {
    catalogTitle: text(catalogTitle, 100) && catalogTitle.trim() ? catalogTitle.trim() : storefrontDefaults.catalogTitle,
    catalogIntro: text(catalogIntro, 500) ? catalogIntro.trim() : storefrontDefaults.catalogIntro,
    reserveMinutes: validMinutes(reserveMinutes) ? reserveMinutes : storefrontDefaults.reserveMinutes,
    storefrontPaused: storefrontPaused === true,
    paymentProvider: paymentProvider === 'YOOKASSA' ? paymentProvider : 'NONE',
    ...(eventPickup===undefined?{}:{eventPickup:readEventPickup(eventPickup)}),
    ...(eventPickups===undefined?{}:{eventPickups:readEventPickups(eventPickups)??[]}),
    ...(deliverySetup===undefined?{}:{deliverySetup:readDeliverySetup(deliverySetup)}),
  };
}

export function parseMarketStorefront(raw: unknown, current:MarketStorefront = storefrontDefaults): MarketStorefront {
  const value = record(raw);
  const { catalogTitle, catalogIntro, reserveMinutes, storefrontPaused = current.storefrontPaused, paymentProvider = current.paymentProvider } = value;
  if (Object.keys(value).some(key => !Object.hasOwn(storefrontDefaults, key)&&key!=='eventPickup'&&key!=='eventPickups'&&key!=='deliverySetup') || !text(catalogTitle, 100) || !catalogTitle.trim()
    || /[\r\n\t]/.test(catalogTitle) || !text(catalogIntro, 500) || !validMinutes(reserveMinutes) || typeof storefrontPaused !== 'boolean' || (paymentProvider !== 'NONE' && paymentProvider !== 'YOOKASSA')) {
    throw new BadRequestException('Укажите заголовок до 100 символов, описание до 500 и срок резерва от 5 до 60 минут.');
  }
  const rawPickup=Object.hasOwn(value,'eventPickup')?value.eventPickup:current.eventPickup;
  const eventPickup=readEventPickup(rawPickup);
  if(rawPickup!==undefined&&rawPickup!==null&&!eventPickup)
    throw new BadRequestException('Укажите опубликованный этап и точку выдачи магазина.');
  const rawPickups=Object.hasOwn(value,'eventPickups')?value.eventPickups:current.eventPickups;
  const eventPickups=readEventPickups(rawPickups);
  if(rawPickups!==undefined&&!eventPickups)
    throw new BadRequestException('Укажите до 20 опубликованных этапов без повторов и точку выдачи для каждого.');
  const rawDelivery=Object.hasOwn(value,'deliverySetup')?value.deliverySetup:current.deliverySetup;
  const deliverySetup=readDeliverySetup(rawDelivery);
  if(rawDelivery!==undefined&&rawDelivery!==null&&!deliverySetup)
    throw new BadRequestException('Укажите код города отправления и корректные параметры упаковки для каждого артикула без повторов.');
  return { catalogTitle: catalogTitle.trim(), catalogIntro: catalogIntro.trim(), reserveMinutes, storefrontPaused, paymentProvider,
    ...(eventPickups?{eventPickup:null,eventPickups}:rawPickup===undefined?{}:{eventPickup}),...(rawDelivery===undefined?{}:{deliverySetup}) };
}

export async function getMarketStorefront(db: Pick<Prisma.TransactionClient,'siteSettings'>) {
  const row=await db.siteSettings.findUnique({where:{id:'default'},select:{market:true}});
  return readMarketStorefront(row?.market);
}

// Admission shares the existing CMS lock with other buyers, while settings
// saves are exclusive. Once the pause save returns, no later write can start
// using stale settings. Always lock before any order/account rows.
export async function lockMarketStorefront(tx: Prisma.TransactionClient) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtext('usd-site-settings'))`;
  return getMarketStorefront(tx);
}

export function requireMarketStorefrontOpen(settings: MarketStorefront) {
  if(settings.storefrontPaused)throw new ConflictException('USD Market временно закрыт. Новые заказы и оплата недоступны.');
}
