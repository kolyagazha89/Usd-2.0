import { BadRequestException, ConflictException } from '@nestjs/common';

import type { Prisma } from '../generated/prisma/client';
import {commercialHistoryAllowed,commercialModeConfigured} from './market-commercial-config';

export type PaymentProvider = 'NONE' | 'YOOKASSA';
export const storefrontDefaults = {
  catalogTitle: 'Собственный мерч USD',
  catalogIntro: '',
  reserveMinutes: 15,
  storefrontPaused: false,
  paymentProvider: 'NONE' as PaymentProvider,
};
export type EventPickup={stageId:string;warehouseId:string};
export type MarketStorefront = typeof storefrontDefaults & {eventPickup?:EventPickup|null};
const pickupKey=(value:unknown):value is string=>typeof value==='string'&&/^[a-z0-9_-]{1,128}$/i.test(value);
export const pickupStageStatus=['PUBLISHED'] as const;
function readEventPickup(raw:unknown):EventPickup|null{
 const value=record(raw);
 return Object.keys(value).length===2&&pickupKey(value.stageId)&&pickupKey(value.warehouseId)
   ?{stageId:value.stageId,warehouseId:value.warehouseId}:null;
}
const validMinutes = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 5 && value <= 60;
const record = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
const text = (value: unknown, limit: number): value is string =>
  typeof value === 'string' && value.trim().length <= limit && !/[\u0000-\u0008\u000e-\u001f\u007f]/u.test(value);

export function readMarketStorefront(raw: unknown): MarketStorefront {
  const { catalogTitle, catalogIntro, reserveMinutes, storefrontPaused, paymentProvider, eventPickup } = record(raw);
  return {
    catalogTitle: text(catalogTitle, 100) && catalogTitle.trim() ? catalogTitle.trim() : storefrontDefaults.catalogTitle,
    catalogIntro: text(catalogIntro, 500) ? catalogIntro.trim() : storefrontDefaults.catalogIntro,
    reserveMinutes: validMinutes(reserveMinutes) ? reserveMinutes : storefrontDefaults.reserveMinutes,
    storefrontPaused: storefrontPaused === true,
    paymentProvider: paymentProvider === 'YOOKASSA' ? paymentProvider : 'NONE',
    ...(eventPickup===undefined?{}:{eventPickup:readEventPickup(eventPickup)}),
  };
}

export function parseMarketStorefront(raw: unknown, current:MarketStorefront = storefrontDefaults): MarketStorefront {
  const value = record(raw);
  const { catalogTitle, catalogIntro, reserveMinutes, storefrontPaused = current.storefrontPaused, paymentProvider = current.paymentProvider } = value;
  if (Object.keys(value).some(key => !Object.hasOwn(storefrontDefaults, key)&&key!=='eventPickup') || !text(catalogTitle, 100) || !catalogTitle.trim()
    || /[\r\n\t]/.test(catalogTitle) || !text(catalogIntro, 500) || !validMinutes(reserveMinutes) || typeof storefrontPaused !== 'boolean' || (paymentProvider !== 'NONE' && paymentProvider !== 'YOOKASSA')) {
    throw new BadRequestException('Укажите заголовок до 100 символов, описание до 500 и срок резерва от 5 до 60 минут.');
  }
  const rawPickup=Object.hasOwn(value,'eventPickup')?value.eventPickup:current.eventPickup;
  const eventPickup=readEventPickup(rawPickup);
  if(rawPickup!==undefined&&rawPickup!==null&&!eventPickup)
    throw new BadRequestException('Укажите опубликованный этап и точку выдачи магазина.');
  return { catalogTitle: catalogTitle.trim(), catalogIntro: catalogIntro.trim(), reserveMinutes, storefrontPaused, paymentProvider,
    ...(rawPickup===undefined?{}:{eventPickup}) };
}

// Inventory preparation is a hard pause, independent of the public CMS switch.
// Keep raw CMS settings untouched, including when a conflicting synthetic flag
// denies warehouse access. Existing owner receipts and expiry are not admissions.
/** Preserve real-history mode even if all optional feature flags were removed.
 * Probe only one row, never expose an identifier; absence of the DB must fail closed. */
export async function commercialModePresent(db:Pick<Prisma.TransactionClient,'marketCommercialOrder'>,env:Record<string,string|undefined>=process.env){
 if(!commercialHistoryAllowed(env))return false;
 if(commercialModeConfigured(env))return true;
 return !!await db.marketCommercialOrder.findFirst({select:{id:true}});
}

export function customerStorefrontPaused(settings: Pick<MarketStorefront,'storefrontPaused'>, env:Record<string,string|undefined>=process.env) {
  return settings.storefrontPaused || env.USD_MARKET_STOCK_OPERATIONS_ENABLED==='true'||commercialModeConfigured(env);
}

export async function getMarketStorefront(db: Pick<Prisma.TransactionClient,'siteSettings'|'marketCommercialOrder'>) {
  const row=await db.siteSettings.findUnique({where:{id:'default'},select:{market:true}});
  const settings=readMarketStorefront(row?.market);
  return {...settings,storefrontPaused:customerStorefrontPaused(settings)||await commercialModePresent(db)};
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
