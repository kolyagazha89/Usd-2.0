import { ServiceUnavailableException } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client';

// Deliberately limited to an isolated loopback database. A reader-first
// release must install compatible central/LAN readers before changing this
// gate; an env flag alone cannot authorize production or venue writes.
export function pendingEquipmentRehearsalRequested(): boolean {
  return process.env.USD_PENDING_EQUIPMENT_REHEARSAL === 'true';
}

export async function assertPendingEquipmentRehearsal(
  db: Pick<Prisma.TransactionClient, '$queryRaw' | '$executeRaw'>,
) {
  const unavailable = () =>
    new ServiceUnavailableException('Формат без конфигурации пока доступен только на изолированном стенде');
  if (
    !pendingEquipmentRehearsalRequested() ||
    process.env.NODE_ENV !== 'test' ||
    process.env.USD_VENUE_LAN_MODE === 'true'
  )
    throw unavailable();
  const rows = await db.$queryRaw<{ allowed: boolean }[]>`
    SELECT current_database() = 'usd_return_ci'
      AND inet_server_addr() IN ('127.0.0.1'::inet,'::1'::inet)
      AND current_setting('server_version_num')::integer / 10000 = 18 AS allowed
  `;
  if (rows.length !== 1 || rows[0].allowed !== true) throw unavailable();
  // Prisma PG can encode Date as a timestamp without an offset. Pin this
  // transaction to UTC so authoritative grant dates match the signed ISO
  // values even when the disposable server uses a non-UTC timezone.
  await db.$executeRaw`SET LOCAL TIME ZONE 'UTC'`;
}
