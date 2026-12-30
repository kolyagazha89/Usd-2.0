import { jest } from '@jest/globals';
import { BoundedSingleFlight } from './bounded-single-flight';

describe('BoundedSingleFlight', () => {
  beforeEach(() => { jest.useFakeTimers(); });
  afterEach(() => { jest.useRealTimers(); });

  it('detaches every timed-out observer from a permanently hung operation and starts no second request', async () => {
    const single = new BoundedSingleFlight<number>(2500);
    const operation = jest.fn(() => new Promise<number>(() => {}));
    for (let i = 0; i < 100; i++) {
      const pending = Array.from({ length: 5 }, () => single.run(operation));
      await jest.advanceTimersByTimeAsync(2500);
      expect(await Promise.all(pending)).toEqual([null, null, null, null, null]);
      expect(jest.getTimerCount()).toBe(0);
      expect((single as unknown as { flight: { waiters: Set<unknown> } }).flight.waiters.size).toBe(0);
    }
    expect(operation).toHaveBeenCalledTimes(1);
  });

  it('shares successful results with active observers and cancels their timeout timers', async () => {
    let resolve!: (value: number) => void;
    const operation = jest.fn(() => new Promise<number>(done => { resolve = done; }));
    const single = new BoundedSingleFlight<number>(2500);
    const first = single.run(operation), second = single.run(operation);
    await Promise.resolve();
    resolve(7);
    expect(await Promise.all([first, second])).toEqual([7, 7]);
    expect(jest.getTimerCount()).toBe(0);
    expect(operation).toHaveBeenCalledTimes(1);
    expect(await single.run(async () => 8)).toBe(8);
  });

  it('handles late rejection after timeout, then allows a fresh operation', async () => {
    let reject!: (error: Error) => void;
    const single = new BoundedSingleFlight<number>(2500);
    const first = single.run(() => new Promise<number>((_, fail) => { reject = fail; }));
    await jest.advanceTimersByTimeAsync(2500);
    expect(await first).toBeNull();
    reject(new Error('private storage detail'));
    await jest.advanceTimersByTimeAsync(0);
    expect(await single.run(async () => 42)).toBe(42);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('handles synchronous exceptions without leaking the underlying error', async () => {
    const single = new BoundedSingleFlight<number>(2500);
    expect(await single.run(() => { throw new Error('private detail'); })).toBeNull();
    expect(await single.run(async () => 12)).toBe(12);
  });
});