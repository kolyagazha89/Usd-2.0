import { jest } from '@jest/globals';
import { JwtService } from '@nestjs/jwt';
import { Reflector } from '@nestjs/core';
import { JwtAuthGuard } from './jwt-auth.guard';
import { PrismaService } from '../prisma/prisma.service';

describe('access token family revocation', () => {
  const user = {
    id: 'user-1', email: 'user@example.invalid', role: 'PARTICIPANT',
    isActive: true, emailVerifiedAt: new Date(), participantId: null,
    customRoleId: null, customRole: null,sportAuthorityMode:'LEGACY_RU',
  };
  const request = { headers: { authorization: 'Bearer synthetic-access' }, user: undefined as unknown };
  const context = {
    getHandler: () => ({}), getClass: () => class TestController {},
    switchToHttp: () => ({ getRequest: () => request }),
  };
  const reflector = { getAllAndOverride: jest.fn().mockReturnValue(false) };
  const jwtService = { verifyAsync: jest.fn() };
  const prisma = {
    user: { findUnique: jest.fn() },
    refreshSession: { findFirst: jest.fn() },
  };

  beforeEach(() => {
    jest.clearAllMocks();
    request.user = undefined;
    prisma.user.findUnique.mockResolvedValue(user as never);
    prisma.refreshSession.findFirst.mockResolvedValue({ id: 'session-1' } as never);
    jwtService.verifyAsync.mockResolvedValue({ sub: user.id, fid: 'family-1', exp: Math.floor(Date.now() / 1000) + 900 } as never);
  });

  const guard = new JwtAuthGuard(
    jwtService as unknown as JwtService,
    reflector as unknown as Reflector,
    prisma as unknown as PrismaService,
  );

  it('checks signed session claims before looking up an account', async () => {
    const jwt = new JwtService({ secret: 'isolated-test-only' });
    const realGuard = new JwtAuthGuard(jwt, reflector as unknown as Reflector, prisma as unknown as PrismaService);
    const claims = {
      sub: user.id, fid: 'family-1', role: 'ADMIN',
      iss: process.env.JWT_ISSUER ?? 'usd-2.0-api',
      aud: process.env.JWT_AUDIENCE ?? 'usd-2.0-client',
    };
    const check = (token: string) => realGuard.canActivate({
      ...context,
      switchToHttp: () => ({ getRequest: () => ({ headers: { authorization: 'Bearer ' + token } }) }),
    } as never);
    for (const token of [
      jwt.sign(claims),
      jwt.sign(claims, { expiresIn: '15m', algorithm: 'HS512' }),
      jwt.sign({ ...claims, fid: 1 }, { expiresIn: '15m' }),
      jwt.sign({ ...claims, iat: Math.floor(Date.now() / 1000) - 1000 }, { expiresIn: '1h' }),
    ]) await expect(check(token)).rejects.toThrow();
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
    await expect(check(jwt.sign(claims, { expiresIn: '15m' }))).resolves.toBe(true);
  });

  it('accepts an active family and scopes the database lookup to user and non-revoked sessions', async () => {
    await expect(guard.canActivate(context as never)).resolves.toBe(true);
    expect(prisma.refreshSession.findFirst).toHaveBeenCalledWith({
      where: {
        familyId: 'family-1', userId: user.id, revokedAt: null,
        expiresAt: { gt: expect.any(Date) },
      },
      select: { id: true },
    });
    expect(request.user).toMatchObject({ sub: user.id, role: user.role });
    expect((request as typeof request & {authenticatedSessionFamilyId?:string}).authenticatedSessionFamilyId).toBe('family-1');
    expect((request as typeof request & {authenticatedAccessExpiresAt?:number}).authenticatedAccessExpiresAt).toBeGreaterThan(Date.now());
  });

  it.each(['SCOPED','unknown',null,undefined])('masks global staff authority in the fresh principal for %s',async(mode)=>{
    prisma.user.findUnique.mockResolvedValue({...user,sportAuthorityMode:mode,
      role:'ADMIN',customRoleId:'global-role',customRole:{id:'global-role',key:'all',name:'All',permissions:{results:['*']}}} as never);
    jwtService.verifyAsync.mockResolvedValue({sub:user.id,fid:'family-1',role:'ADMIN',exp:Math.floor(Date.now()/1000)+900} as never);
    await expect(guard.canActivate(context as never)).resolves.toBe(true);
    expect(request.user).toMatchObject({role:'PARTICIPANT',customRole:null});
    expect((request.user as any).customRoleId).toBeUndefined();
  });

  it('retains the legacy principal for existing administrators and custom staff',async()=>{
    prisma.user.findUnique.mockResolvedValue({...user,role:'ADMIN',customRoleId:'old',customRole:{id:'old'}} as never);
    await expect(guard.canActivate(context as never)).resolves.toBe(true);
    expect(request.user).toMatchObject({role:'ADMIN',customRoleId:'old',sportAuthorityMode:'LEGACY_RU'});
  });

  it('rejects access tokens after logout, password change or bulk revocation', async () => {
    prisma.refreshSession.findFirst.mockResolvedValue(null as never);
    await expect(guard.canActivate(context as never)).rejects.toThrow('Сеанс завершён');
  });

  it('rejects legacy tokens without a session family', async () => {
    jwtService.verifyAsync.mockResolvedValue({ sub: user.id } as never);
    await expect(guard.canActivate(context as never)).rejects.toThrow('Сеанс недействителен');
    expect(prisma.refreshSession.findFirst).not.toHaveBeenCalled();
  });
});
