/**
 * At most one underlying operation. Timed-out callers detach instead of adding
 * uncollectable Promise.race reactions to a potentially never-settling request.
 */
export class BoundedSingleFlight<T> {
  private flight: { waiters: Set<(value: T | null) => void> } | null = null;

  constructor(private readonly timeoutMs: number) {}

  run(operation: () => Promise<T>): Promise<T | null> {
    let flight = this.flight;
    if (!flight) {
      flight = { waiters: new Set() };
      this.flight = flight;
      const active = flight;
      const settle = (value: T | null) => {
        if (this.flight === active) this.flight = null;
        for (const waiter of active.waiters) waiter(value);
        active.waiters.clear();
      };
      void Promise.resolve().then(operation).then(settle, () => settle(null));
    }
    const active = flight;
    return new Promise<T | null>(resolve => {
      const finish = (value: T | null) => {
        clearTimeout(timer);
        active.waiters.delete(finish);
        resolve(value);
      };
      const timer = setTimeout(() => finish(null), this.timeoutMs);
      active.waiters.add(finish);
    });
  }
}
