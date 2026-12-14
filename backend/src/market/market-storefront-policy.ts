import { BadRequestException } from '@nestjs/common';

export const storefrontDefaults = {
  catalogTitle: 'Собственный мерч USD',
  catalogIntro: '',
  reserveMinutes: 15,
};
export type MarketStorefront = typeof storefrontDefaults;
const validMinutes = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 5 && value <= 60;
const record = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
const text = (value: unknown, limit: number): value is string =>
  typeof value === 'string' && value.trim().length <= limit && !/[\u0000-\u0008\u000e-\u001f\u007f]/u.test(value);

export function readMarketStorefront(raw: unknown): MarketStorefront {
  const { catalogTitle, catalogIntro, reserveMinutes } = record(raw);
  return {
    catalogTitle: text(catalogTitle, 100) && catalogTitle.trim() ? catalogTitle.trim() : storefrontDefaults.catalogTitle,
    catalogIntro: text(catalogIntro, 500) ? catalogIntro.trim() : storefrontDefaults.catalogIntro,
    reserveMinutes: validMinutes(reserveMinutes) ? reserveMinutes : storefrontDefaults.reserveMinutes,
  };
}

export function parseMarketStorefront(raw: unknown): MarketStorefront {
  const value = record(raw);
  const { catalogTitle, catalogIntro, reserveMinutes } = value;
  if (Object.keys(value).length !== 3 || !text(catalogTitle, 100) || !catalogTitle.trim()
    || /[\r\n\t]/.test(catalogTitle) || !text(catalogIntro, 500) || !validMinutes(reserveMinutes)) {
    throw new BadRequestException('Укажите заголовок до 100 символов, описание до 500 и срок резерва от 5 до 60 минут.');
  }
  return { catalogTitle: catalogTitle.trim(), catalogIntro: catalogIntro.trim(), reserveMinutes };
}
