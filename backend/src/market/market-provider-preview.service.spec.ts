import { validate } from 'class-validator';
import { MarketProviderPreviewStartDto } from './market-provider-preview.dto';
import { marketProviderPreviewEnabled } from './market-provider-preview.service';

const lab = {
  USD_MARKET_PILOT_ENABLED: 'true', USD_MARKET_SANDBOX_CHECKOUT_ENABLED: 'true',
  USD_SYNTHETIC_CANDIDATE: 'true', USD_MARKET_PROVIDER_PREVIEW: 'true',
};

test('provider preview requires explicit isolated Market enablement and never runs on LAN', () => {
  expect(marketProviderPreviewEnabled(lab)).toBe(true);
  for (const flag of Object.keys(lab)) expect(marketProviderPreviewEnabled({ ...lab, [flag]: undefined })).toBe(false);
  expect(marketProviderPreviewEnabled({ ...lab, USD_VENUE_LAN_MODE: 'true' })).toBe(false);
});

test('preview checkout DTO accepts only exact integer amount, known methods and an explicit pickup or stage ID', async () => {
  const valid = { method: 'PICKUP', eventId: null, expectedTotalMinor: 17501 };
  expect(await validate(Object.assign(new MarketProviderPreviewStartDto(), valid))).toHaveLength(0);
  for (const patch of [{ method: 'COURIER' }, { eventId: '' }, { eventId: undefined }, { eventId: '../other' }, { expectedTotalMinor: 1.5 }]) {
    expect((await validate(Object.assign(new MarketProviderPreviewStartDto(), valid, patch))).length).toBeGreaterThan(0);
  }
});
