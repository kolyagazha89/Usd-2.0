import {
  Injectable,
  NestMiddleware,
} from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

import { exposeSettingsWait } from './public-origin-policy';

type Bucket = {
  count: number;
  resetAt: number;
};

@Injectable()
export class SecurityMiddleware implements NestMiddleware {
  constructor(private readonly corsOrigins: readonly string[] = []) {}

  private readonly buckets = new Map<string, Bucket>();
  private lastCleanupAt = 0;
  private readonly maxBuckets = 50_000;

  use(request: Request, response: Response, next: NextFunction) {
    const now = Date.now();
    this.cleanup(now);

    const ip = request.ip || request.socket.remoteAddress || 'unknown';
    // Express accepts mixed-case routes and an optional trailing slash.
    // All spellings of a sensitive endpoint must consume the same quota.
    const path = (request.path || request.originalUrl.split('?')[0] || '/')
      .toLowerCase().replace(/\/+$/, '') || '/';

    const isAuthRoute = path.startsWith('/auth/');
    if (isAuthRoute || path === '/admin' || path.startsWith('/admin/') || request.headers?.authorization) {
      response.setHeader('Cache-Control', 'private, no-store');
      response.setHeader('Pragma', 'no-cache');
    }
    // Shared venue Wi-Fi must not make background refreshes exhaust the
    // login or password-recovery quota for other competitors behind one NAT.
    // Public scoreboards poll every 4–5 seconds, often behind the same NAT
    // as judges and registration staff. Keep one bounded read quota per IP
    // for just these GET routes (including Express's implicit HEAD handling).
    // No headers or authentication claims grant this separate budget.
    const isLiveRead = (request.method === 'GET' || request.method === 'HEAD')
      && (path === '/results/venue-live' || /^\/results\/stage\/[^/]+$/.test(path));
    const group = path === '/auth/login' ? 'auth-login'
      : path === '/auth/register' ? 'auth-register'
      : path === '/auth/refresh' || path === '/auth/logout' ? 'auth-session'
      : /^\/auth\/(verify-email|resend-verification|forgot-password|reset-password)$/.test(path) ? 'auth-recovery'
      : path === '/registrations/on-site/voice/prepare' ? 'voice-prepare'
      : path === '/registrations/on-site/voice' ? 'voice-intake'
      : isAuthRoute ? 'auth-other' : isLiveRead ? 'live-read' : 'global';
    const isSensitiveAuthRoute = group.startsWith('auth-') && group !== 'auth-other';
    const windowMs = isSensitiveAuthRoute ? 15 * 60 * 1000 : 60 * 1000;
    const limit = group === 'auth-session' ? 600
      : group === 'auth-login' ? 60
      : group === 'auth-register' ? 30
      : group === 'auth-recovery' ? 60
      : group === 'voice-prepare' ? 40
      : group === 'voice-intake' ? 20
      : isAuthRoute ? 60 : 180;

    const key = `${ip}:${group}`;
    const bucket = this.buckets.get(key);

    if (!bucket && this.buckets.size >= this.maxBuckets) {
      this.evictOldestBucket(now);
    }

    if (!bucket || bucket.resetAt <= now) {
      this.buckets.set(key, {
        count: 1,
        resetAt: now + windowMs,
      });
      this.setRateHeaders(response, limit, limit - 1, now + windowMs);
      next();
      return;
    }

    if (bucket.count >= limit) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((bucket.resetAt - now) / 1000),
      );

      exposeSettingsWait(request, response, this.corsOrigins);
      response.setHeader('Retry-After', retryAfterSeconds);
      response.status(429).json({
        statusCode: 429,
        message: 'Слишком много запросов. Повторите попытку позже.',
      });
      return;
    }

    bucket.count += 1;
    this.setRateHeaders(
      response,
      limit,
      Math.max(0, limit - bucket.count),
      bucket.resetAt,
    );

    next();
  }

  private setRateHeaders(
    response: Response,
    limit: number,
    remaining: number,
    resetAt: number,
  ) {
    response.setHeader('X-RateLimit-Limit', limit);
    response.setHeader('X-RateLimit-Remaining', remaining);
    response.setHeader('X-RateLimit-Reset', Math.ceil(resetAt / 1000));
  }

  private evictOldestBucket(now: number) {
    let oldestKey: string | undefined;
    let oldestResetAt = Number.POSITIVE_INFINITY;

    for (const [key, bucket] of this.buckets) {
      if (bucket.resetAt <= now) {
        this.buckets.delete(key);
        return;
      }
      if (bucket.resetAt < oldestResetAt) {
        oldestResetAt = bucket.resetAt;
        oldestKey = key;
      }
    }

    if (oldestKey) {
      this.buckets.delete(oldestKey);
    }
  }

  private cleanup(now: number) {
    if (now - this.lastCleanupAt < 60_000) {
      return;
    }

    this.lastCleanupAt = now;

    for (const [key, bucket] of this.buckets) {
      if (bucket.resetAt <= now) {
        this.buckets.delete(key);
      }
    }
  }
}
