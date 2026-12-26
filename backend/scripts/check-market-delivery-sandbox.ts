/** Explicit operator gate. Never imports the USD application, database or production credentials. */
import { readFileSync } from 'node:fs';
import { sandboxTokenSource } from '../src/market/delivery/cdek-sandbox-http';
import { CdekSandboxReader } from '../src/market/delivery/cdek-sandbox.adapter';
import {
  DeliveryError,
  type QuoteInput,
  type ShipmentBinding,
} from '../src/market/delivery/delivery-contract';

async function run() {
  const [, , gate, operation] = process.argv;
  if (
    gate !== '--sandbox' ||
    !['points', 'quote', 'tracking'].includes(operation)
  )
    throw new Error(
      'Usage: --sandbox points|quote|tracking < synthetic-request.json',
    );
  const token = process.env.USD_CDEK_SANDBOX_TOKEN;
  const id = process.env.USD_CDEK_SANDBOX_CLIENT_ID,
    secret = process.env.USD_CDEK_SANDBOX_CLIENT_SECRET;
  if (!token && !(id && secret))
    throw new Error(
      'Sandbox-only token or client ID/secret required; no network request sent',
    );
  const tariffs = JSON.parse(process.env.USD_CDEK_SANDBOX_TARIFFS || '[]');
  const reader = new CdekSandboxReader(
    tariffs,
    token ? async () => token : sandboxTokenSource(id!, secret!),
  );
  const input = JSON.parse(readFileSync(0, 'utf8'));
  if (operation === 'points')
    return reader.pickupPoints(input.city, input.page);
  if (operation === 'tracking') return reader.observe(input as ShipmentBinding);
  const quote = await reader.quote(input as QuoteInput);
  return {
    environment: quote.scope.environment,
    currency: quote.currency,
    totalKopecks: quote.totalKopecks,
    workingDays: quote.workingDays,
    pointCode: quote.point?.code,
    validThrough: new Date(quote.expiresAt).toISOString(),
  };
}
run()
  .then((output) =>
    process.stdout.write(JSON.stringify(output, null, 2) + '\n'),
  )
  .catch((e) => {
    process.stderr.write(
      (e instanceof DeliveryError
        ? e.reason
        : e instanceof Error &&
            (e.message.startsWith('Usage:') ||
              e.message.startsWith('Sandbox-only token'))
          ? e.message
          : 'Invalid input/configuration or provider unavailable') + '\n',
    );
    process.exitCode = 1;
  });
