import { jest } from "@jest/globals";
import { ServiceUnavailableException } from '@nestjs/common';
import { HTTP_CODE_METADATA } from '@nestjs/common/constants';
import { IS_PUBLIC_KEY } from '../auth/public.decorator';
import { PrismaController } from './prisma.controller';
import type { PrismaService } from './prisma.service';

describe('public information-free readiness', () => {
  afterEach(() => jest.useRealTimers());
  it('is an anonymous 204 route; diagnostic health remains protected', () => {
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, PrismaController.prototype.ready)).toBe(true);
    expect(Reflect.getMetadata(HTTP_CODE_METADATA, PrismaController.prototype.ready)).toBe(204);
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, PrismaController.prototype.health)).toBeUndefined();
  });
  it('does not disclose the database or query result', async () => {
    const query = jest.fn<() => Promise<unknown>>().mockResolvedValue([{secret:'fixture'}]);
    const controller = new PrismaController({$queryRaw:query} as unknown as PrismaService);
    await expect(controller.ready()).resolves.toBeUndefined();
    expect(query).toHaveBeenCalledTimes(1);
  });
  it('returns a generic 503 after database failure, and can recover', async () => {
    const query = jest.fn<() => Promise<unknown>>().mockRejectedValueOnce(Error('private fixture connection details')).mockResolvedValueOnce([]);
    const controller = new PrismaController({$queryRaw:query} as unknown as PrismaService);
    try { await controller.ready(); throw Error('unexpected success'); }
    catch (error) {
      expect(error).toBeInstanceOf(ServiceUnavailableException);
      expect(JSON.stringify((error as ServiceUnavailableException).getResponse())).not.toContain('private fixture');
    }
    await expect(controller.ready()).resolves.toBeUndefined();
  });
  it('coalesces requests while timed-out database query remains in flight', async () => {
    jest.useFakeTimers();
    let finish!: (value:unknown)=>void;
    const query = jest.fn<() => Promise<unknown>>().mockReturnValue(new Promise(resolve=>{finish=resolve}));
    const controller = new PrismaController({$queryRaw:query} as unknown as PrismaService);
    const attempts=Promise.allSettled([controller.ready(),controller.ready()]);
    await jest.advanceTimersByTimeAsync(2500);
    expect((await attempts).map(r=>r.status)).toEqual(['rejected','rejected']);
    const third=Promise.allSettled([controller.ready()]);
    await jest.advanceTimersByTimeAsync(2500);
    expect((await third)[0].status).toBe('rejected');
    expect(query).toHaveBeenCalledTimes(1);
    finish([]);await Promise.resolve();await Promise.resolve();await Promise.resolve();
    await expect(controller.ready()).resolves.toBeUndefined();
    expect(query).toHaveBeenCalledTimes(1);
  });
});
