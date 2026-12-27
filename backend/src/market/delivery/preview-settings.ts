import { marketSandboxEnabled } from '../market-sandbox-policy';
import { clean, integer } from './delivery-contract';
import type { PreviewSettings } from './order-preview';

export function previewConfig(
  env: Record<string, string | undefined>,
): PreviewSettings | null {
  // No network access on boot or by default. Keep production, site LAN and real addresses out of the sandbox.
  if (env.NODE_ENV === 'production' && env.USD_SYNTHETIC_CANDIDATE !== 'true')
    return null;
  if (!marketSandboxEnabled(env) || env.USD_CDEK_ORDER_PREVIEW !== 'true')
    return null;
  const raw = env.USD_CDEK_ORDER_PREVIEW_CONFIG;
  if (!raw || raw.length > 262144) return null;
  try {
    const c = JSON.parse(raw);
    if (
      !Array.isArray(c?.orderIds) ||
      !c.orderIds.length ||
      c.orderIds.length > 256 ||
      !c.orderIds.every(
        (id: unknown) =>
          typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id),
      ) ||
      !c.originCities ||
      typeof c.originCities !== 'object' ||
      Array.isArray(c.originCities) ||
      !c.packagesBySku ||
      typeof c.packagesBySku !== 'object' ||
      Array.isArray(c.packagesBySku) ||
      !integer(c.tariffs?.COURIER, 1, 2147483647) ||
      !integer(c.tariffs?.PICKUP_POINT, 1, 2147483647) ||
      c.tariffs.PICKUP_POINT === c.tariffs.COURIER ||
      !integer(c.destinationCity, 1, 2147483647) ||
      !clean(c.syntheticStreet, 250)
    )
      return null;
    return c as PreviewSettings;
  } catch {
    return null;
  }
}
