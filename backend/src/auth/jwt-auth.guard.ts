
import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../prisma/prisma.service';
import { IS_PUBLIC_KEY } from './public.decorator';
import {sessionAuthority} from './sport-authority-session';
import type { AuthenticatedRequest } from './authenticated-request';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(
      IS_PUBLIC_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const authorization = request.headers.authorization;
    if (!authorization) throw new UnauthorizedException('Требуется авторизация');

    const [type, token, ...extra] = authorization.split(' ');
    if (type !== 'Bearer' || !token || extra.length > 0) {
      throw new UnauthorizedException('Некорректный Authorization header');
    }

    try {
      const payload = await this.jwtService.verifyAsync<{ sub?: string; fid?: string; exp?: number }>(token, {
        algorithms: ['HS256'],
        maxAge: '15m',
        issuer: process.env.JWT_ISSUER ?? 'usd-2.0-api',
        audience: process.env.JWT_AUDIENCE ?? 'usd-2.0-client',
      });
      if (
        typeof payload.sub !== 'string' || !payload.sub.trim() ||
        typeof payload.fid !== 'string' || !payload.fid.trim() ||
        !Number.isSafeInteger(payload.exp)
      ) throw new UnauthorizedException('Сеанс недействителен');

      const user = await this.prisma.user.findUnique({
        where: { id: payload.sub },
        select: {
          id: true,
          email: true,
          role: true,
          sportAuthorityMode:true,
          isActive: true,
          participantId: true,
          customRoleId: true,
          customRole: { select: { id: true, key: true, name: true, permissions: true } },
          emailVerifiedAt: true,
        },
      });

      if (!user || !user.isActive || !user.emailVerifiedAt) {
        throw new UnauthorizedException('Пользователь неактивен или email не подтверждён');
      }

      // Every access token is tied to a revocable refresh-session family.
      // Fail closed on legacy JWTs without fid and check the database on every
      // protected request: logout, password changes and bulk revocation must
      // invalidate already issued access tokens immediately.
      const activeSession = await this.prisma.refreshSession.findFirst({
        where: {
          familyId: payload.fid,
          userId: user.id,
          revokedAt: null,
          expiresAt: { gt: new Date() },
        },
        select: { id: true },
      });
      if (!activeSession) throw new UnauthorizedException('Сеанс завершён');

      request.authenticatedSessionFamilyId=payload.fid;
      request.authenticatedAccessExpiresAt=payload.exp! * 1000;
      const authority=sessionAuthority(user);
      request.user = {
        sub: user.id,
        email: user.email,
        role: authority.role,
        sportAuthorityMode:authority.sportAuthorityMode,
        participantId: user.participantId ?? undefined,
        customRoleId: authority.customRoleId ?? undefined,
        customRole: authority.customRole,
      };
      return true;
    } catch (error) {
      if (error instanceof UnauthorizedException) throw error;
      throw new UnauthorizedException('Недействительный или просроченный токен');
    }
  }
}
