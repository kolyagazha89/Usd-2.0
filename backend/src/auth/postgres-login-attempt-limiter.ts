import { createHmac, randomUUID } from 'node:crypto';
import { ServiceUnavailableException } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service';
import type { LoginAttemptStore, LoginAttemptTicket } from './login-attempt-limiter';

/** A single atomic PostgreSQL UPSERT reserves a slot before password hashing.
 * Expiry uses DB time; retries never extend a live window. Store only keyed
 * email digests, not the submitted address or password. No memory fallback. */
export class PostgresLoginAttemptLimiter implements LoginAttemptStore {
  private nextCleanupAt = 0;

  constructor(private readonly db: PrismaService, private readonly secret: string) {}

  async reserve(email: string): Promise<LoginAttemptTicket | null> {
    if (!this.secret) throw new ServiceUnavailableException('Сервис авторизации временно недоступен');
    const key = createHmac('sha256', this.secret).update('usd-login-quota-v1:').update(email.trim().toLowerCase()).digest('hex');
    try {
      const now = Date.now();
      if (now >= this.nextCleanupAt) {
        this.nextCleanupAt = now + 60_000;
        await this.db.$executeRaw`DELETE FROM "LoginAttemptBucket" WHERE "expiresAt" <= CURRENT_TIMESTAMP`;
      }
      const rows = await this.db.$queryRaw<LoginAttemptTicket[]>`
        INSERT INTO "LoginAttemptBucket" ("key", "windowId", "attempts", "expiresAt")
        VALUES (${key}, ${randomUUID()}, 1, CURRENT_TIMESTAMP + INTERVAL '15 minutes')
        ON CONFLICT ("key") DO UPDATE SET
          "windowId" = CASE WHEN "LoginAttemptBucket"."expiresAt" <= CURRENT_TIMESTAMP
            THEN EXCLUDED."windowId" ELSE "LoginAttemptBucket"."windowId" END,
          "attempts" = CASE WHEN "LoginAttemptBucket"."expiresAt" <= CURRENT_TIMESTAMP
            THEN 1 ELSE "LoginAttemptBucket"."attempts" + 1 END,
          "expiresAt" = CASE WHEN "LoginAttemptBucket"."expiresAt" <= CURRENT_TIMESTAMP
            THEN EXCLUDED."expiresAt" ELSE "LoginAttemptBucket"."expiresAt" END
        WHERE "LoginAttemptBucket"."expiresAt" <= CURRENT_TIMESTAMP OR "LoginAttemptBucket"."attempts" < 5
        RETURNING "key", "windowId"
      `;
      return rows[0] ?? null;
    } catch {
      // Fail closed on unavailable/missing quota storage; never silently fall back.
      throw new ServiceUnavailableException('Сервис авторизации временно недоступен');
    }
  }

  async succeeded(ticket: LoginAttemptTicket): Promise<void> {
    try {
      await this.db.$executeRaw`DELETE FROM "LoginAttemptBucket"
        WHERE "key" = ${ticket.key} AND "windowId" = ${ticket.windowId}`;
    } catch {
      throw new ServiceUnavailableException('Сервис авторизации временно недоступен');
    }
  }
}
