import { createHash, randomUUID } from 'node:crypto';

type Bucket = { attempts: number; expiresAt: number; windowId: string };
export type LoginAttemptTicket = { key: string; windowId: string };
export const LOGIN_ATTEMPT_STORE = Symbol('LOGIN_ATTEMPT_STORE');
export interface LoginAttemptStore {
  reserve(email: string): LoginAttemptTicket | null | Promise<LoginAttemptTicket | null>;
  succeeded(ticket: LoginAttemptTicket): void | Promise<void>;
}
const WINDOW_MS = 15 * 60 * 1000;
const LIMIT = 5;
const MAX_ACCOUNTS = 50_000;

/** Independent account quota: changing IP must not reset it. Reserve before
 * any asynchronous password check so parallel requests cannot overshoot.
 * The window is fixed, not extended by rejected traffic. No raw email is retained. */
export class LoginAttemptLimiter implements LoginAttemptStore {
  private readonly buckets = new Map<string, Bucket>();
  private nextCleanupAt = 0;

  constructor(private readonly clock: () => number = Date.now) {}

  reserve(email: string): LoginAttemptTicket | null {
    const now = this.clock();
    if (now >= this.nextCleanupAt) {
      for (const [key, bucket] of this.buckets) {
        if (bucket.expiresAt <= now) this.buckets.delete(key);
      }
      this.nextCleanupAt = now + 60_000;
    }
    const key = createHash('sha256').update(email.trim().toLowerCase()).digest('hex');
    let bucket = this.buckets.get(key);
    if (!bucket || bucket.expiresAt <= now) {
      if (!bucket && this.buckets.size >= MAX_ACCOUNTS) return null;
      bucket = { attempts: 0, expiresAt: now + WINDOW_MS, windowId: randomUUID() };
      this.buckets.set(key, bucket);
    }
    if (bucket.attempts >= LIMIT) return null;
    bucket.attempts += 1;
    return { key, windowId: bucket.windowId };
  }

  succeeded(ticket: LoginAttemptTicket): void {
    if (this.buckets.get(ticket.key)?.windowId === ticket.windowId) this.buckets.delete(ticket.key);
  }
}
