import { Module } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import {
  featureEnabled,
  featureControlsFromNavigation,
} from '../../site-settings/feature-controls';
import { readMarketStorefront } from '../market-storefront-policy';
import { marketSandboxEnabled } from '../market-sandbox-policy';
import { CdekSandboxReader } from './cdek-sandbox.adapter';
import { sandboxTokenSource } from './cdek-sandbox-http';
import { clean } from './delivery-contract';
import { previewConfig } from './preview-settings';
export { previewConfig } from './preview-settings';
import { OrderDeliveryPreview, PreviewError } from './order-preview';
import { readOwnedHeldOrder } from './owned-held-order';
import { MarketAcceptedDeliveryService } from './accepted-delivery';
import { MarketAcceptedDeliveryController } from './accepted-delivery.controller';
import { MarketDeliveryPreviewController } from './order-preview.controller';

export function createOrderPreview(
  db: Pick<PrismaService, 'marketOrder' | 'siteSettings'>,
  env: Record<string, string | undefined> = process.env,
  http: typeof fetch = fetch,
) {
  const cfg = previewConfig(env);
  const token = env.USD_CDEK_SANDBOX_TOKEN,
    id = env.USD_CDEK_SANDBOX_CLIENT_ID,
    secret = env.USD_CDEK_SANDBOX_CLIENT_SECRET;
  // Same CMS row and policy as checkout, read afresh: a runtime pause overrides valid old holds.
  const requireOpen = async () => {
    if (!marketSandboxEnabled(env) || env.USD_CDEK_ORDER_PREVIEW !== 'true')
      throw new PreviewError('HIDDEN');
    const row = await db.siteSettings.findUnique({
      where: { id: 'default' },
      select: { navigation: true, market: true },
    });
    if (
      !row ||
      !featureEnabled(
        'marketPilot',
        featureControlsFromNavigation(row.navigation),
        env,
      )
    )
      throw new PreviewError('HIDDEN');
    if (readMarketStorefront(row.market).storefrontPaused)
      throw new PreviewError('PAUSED');
  };
  // Includes token grants and every step of PVZ -> tariff, rather than only the original request.
  const gatedHttp: typeof fetch = async (...args) => {
    await requireOpen();
    return http(...args);
  };
  let getToken: (() => Promise<string>) | undefined;
  if (cfg) {
    if (clean(token, 8192)) getToken = async () => token;
    else if (clean(id, 256) && clean(secret, 1024))
      getToken = sandboxTokenSource(id, secret, gatedHttp);
  }
  const reader = new CdekSandboxReader(
    cfg
      ? [
          { code: cfg.tariffs.COURIER, kind: 'COURIER' },
          { code: cfg.tariffs.PICKUP_POINT, kind: 'PICKUP_POINT' },
        ]
      : [],
    getToken ?? (() => Promise.reject(new Error('Sandbox disabled'))),
    gatedHttp,
  );
  return new OrderDeliveryPreview(
    {
      requireOpen,
      owned: (userId, orderId) => readOwnedHeldOrder(db, userId, orderId),
    },
    () => (getToken && cfg ? cfg : null),
    reader,
  );
}
// Integrator can import this module once in MarketModule; absent gates there is no reachable external provider.
@Module({
  controllers: [
    MarketDeliveryPreviewController,
    MarketAcceptedDeliveryController,
  ],
  providers: [
    MarketAcceptedDeliveryService,
    {
      provide: OrderDeliveryPreview,
      useFactory: (db: PrismaService) => createOrderPreview(db),
      inject: [PrismaService],
    },
  ],
})
export class MarketDeliverySandboxPreviewModule {}
