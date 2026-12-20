import { NotFoundException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { timingSafeEqual } from 'node:crypto';
import type { Prisma } from '../generated/prisma/client';
import type { PrismaService } from '../prisma/prisma.service';

const SHOP_ISSUER = 'usd-market-sessions';
const SHOP_AUDIENCE = 'usd-market-shopper-v1';
const SHOP_TTL_SECONDS = 300;
const credential = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const scopedId = /^[A-Za-z0-9_-]{1,128}$/;
const unavailable = () => new NotFoundException('Вход в USD Market недоступен');
const unauthorized = () => new UnauthorizedException('Сессия USD Market недействительна');
type Binding = Readonly<{ userId: string; familyId: string }>;
type Claims = { sub?: unknown; fid?: unknown; iat?: unknown; exp?: unknown };
type SessionReader = Pick<Prisma.TransactionClient, 'refreshSession'>;

/**
 * Internal foundation; deliberately has no Nest provider or HTTP controller.
 * Bind is an authenticated shop delegation, not an independent USD login.
 * A later, reviewed same-origin adapter must keep it server-side or HttpOnly,
 * enforce exact routes/origins/CSRF, and read the current admin Market switch
 * through MarketCatalogService.enabled(). Never accept it at the sports API.
 */
export class MarketShopperSessions {
  private readonly jwt = new JwtService();

  constructor(
    private readonly db: PrismaService,
    private readonly marketEnabled: () => Promise<boolean>,
  ) {}

  async exchange(sportsAccessToken: string): Promise<string> {
    const { marketKey, sportsKey } = await this.keys();
    const source = await this.read(sportsAccessToken, {
      secret: sportsKey,
      issuer: process.env.JWT_ISSUER ?? 'usd-2.0-api',
      audience: process.env.JWT_AUDIENCE ?? 'usd-2.0-client',
      maxAge: 900,
    });
    if (!(await this.live(this.db, source))) throw unauthorized();
    return this.jwt.signAsync({ sub: source.userId, fid: source.familyId }, {
      secret: marketKey, issuer: SHOP_ISSUER, audience: SHOP_AUDIENCE,
      algorithm: 'HS256', expiresIn: SHOP_TTL_SECONDS,
    });
  }

  async authorize(shopperToken: string): Promise<Binding> {
    const source = await this.readShopper(shopperToken);
    if (!(await this.live(this.db, source))) throw unauthorized();
    return source;
  }

  /** Requires a verified shopper credential; the adapter must enforce CSRF. */
  async logout(shopperToken: string): Promise<void> {
    const source = await this.readShopper(shopperToken);
    await this.db.$transaction(async tx => {
      // Same lock as AuthService.refresh/logout: whichever wins, the fresh sports
      // row cannot appear after a successful logout. Never revoke another device.
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('USD_AUTH_SESSION_FAMILY'), hashtext(${source.familyId}))::text AS locked`;
      if (!(await this.live(tx, source))) return;
      await tx.refreshSession.updateMany({
        where: { userId: source.userId, familyId: source.familyId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }, { isolationLevel: 'ReadCommitted' });
  }

  private async keys() {
    // Separate runtime enablement does not replace the administrator's Market
    // switch. No compiled/local fallback, no production or venue default.
    if (process.env.USD_MARKET_SHOPPER_SESSIONS !== 'true' ||
        process.env.USD_VENUE_LAN_MODE === 'true') throw unavailable();
    const encoded = process.env.USD_MARKET_SHOPPER_SIGNING_KEY ?? '';
    const sportsKey = process.env.JWT_SECRET ?? '';
    if (!/^[A-Za-z0-9_-]{43}$/.test(encoded) || Buffer.byteLength(sportsKey) < 32) throw unavailable();
    const marketKey = Buffer.from(encoded, 'base64url');
    const sportsBytes = Buffer.from(sportsKey);
    if (marketKey.length !== 32 || marketKey.toString('base64url') !== encoded ||
        encoded === sportsKey ||
        (marketKey.length === sportsBytes.length && timingSafeEqual(marketKey, sportsBytes))) throw unavailable();
    if (!(await this.marketEnabled())) throw unavailable();
    return { marketKey, sportsKey };
  }

  private live(db: SessionReader, source: Binding) {
    return db.refreshSession.findFirst({
      where: {
        userId: source.userId,
        familyId: source.familyId,
        revokedAt: null,
        expiresAt: { gt: new Date() },
        // The narrow shopper surface deliberately excludes ADMIN; never
        // mirror privileged or editable role claims into an authorization.
        user: { isActive: true, emailVerifiedAt: { not: null }, role: 'PARTICIPANT' },
      },
      select: { id: true },
    });
  }

  private async readShopper(value: string) {
    const { marketKey } = await this.keys();
    return this.read(value, {
      secret: marketKey, issuer: SHOP_ISSUER, audience: SHOP_AUDIENCE, maxAge: SHOP_TTL_SECONDS,
    });
  }

  private async read(value: string, policy: {
    secret: Buffer | string; issuer: string; audience: string; maxAge: number;
  }): Promise<Binding> {
    if (typeof value !== 'string' || value.length > 4096 || !credential.test(value)) throw unauthorized();
    let decoded: Claims;
    try {
      decoded = await this.jwt.verifyAsync<Claims>(value, { ...policy, algorithms: ['HS256'] });
    } catch {
      throw unauthorized();
    }
    const { sub, fid, iat, exp } = decoded;
    if (typeof sub !== 'string' || !scopedId.test(sub) ||
        typeof fid !== 'string' || !scopedId.test(fid) ||
        typeof iat !== 'number' || !Number.isSafeInteger(iat) ||
        typeof exp !== 'number' || !Number.isSafeInteger(exp) ||
        iat > Math.floor(Date.now() / 1000) || exp <= iat || exp - iat > policy.maxAge) throw unauthorized();
    return { userId: sub, familyId: fid };
  }
}
