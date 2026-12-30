import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  ForbiddenException,
  UnauthorizedException,
  HttpException,
  Inject,
} from '@nestjs/common';

import * as bcrypt from 'bcrypt';
import * as crypto from 'crypto';

import { JwtService } from '@nestjs/jwt';

import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '../generated/prisma/client';
import { MailService } from '../mail/mail.service';
import {sessionAuthority} from './sport-authority-session';
import type { AuthenticatedRequest } from './authenticated-request';
import { normalizeHistoricalLinkEmail } from './profile-link-diagnostics';
import { currentProtocolConsentVersion, requiresProtocolRepresentative } from './protocol-consent-document';

import { LOGIN_ATTEMPT_STORE, LoginAttemptLimiter } from './login-attempt-limiter';
import type { LoginAttemptStore } from './login-attempt-limiter';
import { passwordPolicyError } from './password-policy';
import {isPrismaWriteConflict} from '../common/prisma-write-conflict';
import {assertCentralLegacyAuthority,isEligibleLegacyAdmin,legacyEligibleAdminWhere,lockLegacyAuthority,lockLegacyRole,lockLegacyTargetUser,lockSessionIssuingUser,requireLockedLegacyActorAndTarget,requireLockedLegacyAdmin,isLegacyRawLockConflict} from './legacy-authority-lock';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly mailService: MailService,
    @Inject(LOGIN_ATTEMPT_STORE) private readonly loginAttempts: LoginAttemptStore = new LoginAttemptLimiter(),
  ) {}

  private hashToken(
    token: string,
  ): string {
    return crypto
      .createHash('sha256')
      .update(token)
      .digest('hex');
  }

  private generateToken(): string {
    return crypto.randomBytes(32).toString('hex');
  }

  private async createAccessToken(
    user: {
      id: string;
      email: string;
      role: string;
    },
    familyId: string,
  ): Promise<string> {
    return this.jwtService.signAsync(
      { sub: user.id, email: user.email, role: user.role, fid: familyId },
      {
        issuer: process.env.JWT_ISSUER ?? 'usd-2.0-api',
        audience: process.env.JWT_AUDIENCE ?? 'usd-2.0-client',
        expiresIn: '15m',
      },
    );
  }

  private getRefreshExpiration(): Date {
    const days = Number(
      process.env.JWT_REFRESH_EXPIRES_IN_DAYS ?? 30,
    );

    return new Date(
      Date.now() +
        days * 24 * 60 * 60 * 1000,
    );
  }

  private async getApprovedLegalVersion(): Promise<string> {
    const row = await this.prisma.siteSettings.findUnique({
      where: { id: 'default' },
      select: { legal: true, contacts: true, footer: true },
    });
    const legal = (row?.legal ?? {}) as Record<string, any>;
    const contactEmail = (row?.contacts as Record<string, any> | null)?.email
      ?? (row?.footer as Record<string, any> | null)?.email;
    const complete = legal.legalApproved === true
      && Boolean(String(legal.legalVersion ?? '').trim())
      && Boolean(String(legal.ipName ?? '').trim())
      && Boolean(String(legal.operatorAddress ?? '').trim())
      && Boolean(String(legal.personalDataEmail ?? '').trim())
      && Boolean(String(legal.privacyText ?? '').trim())
      && Boolean(String(legal.consentText ?? '').trim())
      && Boolean(String(legal.termsText ?? '').trim())
      && Boolean(String(contactEmail ?? '').trim());
    if (!complete) {
      throw new BadRequestException('Регистрация временно недоступна: организатор USD ещё не утвердил юридические документы');
    }
    return String(legal.legalVersion);
  }

  async getLegalConsent(userId: string) {
    const [user, row] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: userId },
        select: { privacyConsentAt: true, privacyConsentVersion: true, termsAcceptedAt: true, termsVersion: true },
      }),
      this.prisma.siteSettings.findUnique({
        where: { id: 'default' },
        select: { legal: true, contacts: true, footer: true },
      }),
    ]);
    if (!user) throw new NotFoundException('Пользователь не найден');
    const legal = (row?.legal ?? {}) as Record<string, any>;
    const contactEmail = (row?.contacts as Record<string, any> | null)?.email
      ?? (row?.footer as Record<string, any> | null)?.email;
    const legalReady = legal.legalApproved === true
      && Boolean(String(legal.legalVersion ?? '').trim())
      && Boolean(String(legal.ipName ?? '').trim())
      && Boolean(String(legal.operatorAddress ?? '').trim())
      && Boolean(String(legal.personalDataEmail ?? '').trim())
      && Boolean(String(legal.privacyText ?? '').trim())
      && Boolean(String(legal.consentText ?? '').trim())
      && Boolean(String(legal.termsText ?? '').trim())
      && Boolean(String(contactEmail ?? '').trim());
    const version = legalReady ? String(legal.legalVersion) : null;
    return {
      legalReady,
      version,
      privacyAccepted: Boolean(version && user.privacyConsentAt && user.privacyConsentVersion === 'privacy-v' + version),
      termsAccepted: Boolean(version && user.termsAcceptedAt && user.termsVersion === 'terms-v' + version),
    };
  }

  async updateLegalConsent(userId: string, privacyConsent: boolean, termsAccepted: boolean) {
    if (privacyConsent !== true || termsAccepted !== true) {
      throw new BadRequestException('Необходимо подтвердить согласие на обработку данных и принять пользовательское соглашение');
    }
    const version = await this.getApprovedLegalVersion();
    await this.prisma.user.update({
      where: { id: userId },
      data: {
        privacyConsentAt: new Date(),
        privacyConsentVersion: 'privacy-v' + version,
        termsAcceptedAt: new Date(),
        termsVersion: 'terms-v' + version,
      },
    });
    await this.prisma.auditLog.create({
      data: {
        userId, action: 'LEGAL_CONSENT_UPDATED', entity: 'User', entityId: userId,
        metadata: { privacyVersion: 'privacy-v' + version, termsVersion: 'terms-v' + version, source: 'account-or-registration' },
      },
    });
    return { success: true, legalReady: true, version, privacyAccepted: true, termsAccepted: true };
  }

  /**
   * Dedicated, versioned decision about publishing FIO and the official sporting
   * result. Generic privacy/terms acceptance never implies this consent.
   */
  async getProtocolConsent(userId: string) {
    const [legal, user, settings] = await Promise.all([
      this.getLegalConsent(userId),
      this.prisma.user.findUnique({where:{id:userId},select:{
        participantId:true,participant:{select:{birthDate:true}},protocolConsentAt:true,protocolConsentVersion:true,protocolConsentRevokedAt:true,
      }}),
      this.prisma.siteSettings.findUnique({where:{id:'default'},select:{legal:true}}),
    ]);
    if(!user)throw new NotFoundException('Пользователь не найден');
    const version=legal.legalReady?currentProtocolConsentVersion(settings?.legal):null;
    const documentReady=Boolean(version);
    const accepted=Boolean(documentReady && user.protocolConsentAt &&
      user.protocolConsentVersion==='protocol-v'+version && !user.protocolConsentRevokedAt);
    return {legalReady:documentReady,version,accepted,
      acceptedAt:accepted?user.protocolConsentAt:null,revokedAt:user.protocolConsentRevokedAt??null,
      hasParticipant:!!user.participantId,requiresRepresentative:requiresProtocolRepresentative(user.participant?.birthDate)};
  }

  async updateProtocolConsent(userId: string, consent: boolean, visibleVersion?: string) {
    if(typeof consent!=='boolean')throw new BadRequestException('Укажите отдельное решение о публикации протокола');
    const user=await this.prisma.user.findUnique({where:{id:userId},select:{
      participantId:true,participant:{select:{birthDate:true}},
      protocolConsentAt:true,protocolConsentVersion:true,protocolConsentRevokedAt:true,
    }});
    if(!user?.participantId)throw new BadRequestException('Сначала привяжите профиль участника к учётной записи');
    // Withdrawal does not depend on whether the administrator has withdrawn a legal publication.
    let version=user.protocolConsentVersion?.replace(/^protocol-v/,'')??null;
    if(consent){
      const legalVersion=await this.getApprovedLegalVersion();
      const settings=await this.prisma.siteSettings.findUnique({where:{id:'default'},select:{legal:true}});
      version=currentProtocolConsentVersion(settings?.legal);
      if(!version || !version.startsWith(legalVersion+'@'))
        throw new BadRequestException('Отдельный текст согласия на публикацию официальных протоколов не утверждён организатором');
    }
    if(consent && (!visibleVersion || visibleVersion!==version)) {
      throw new BadRequestException('Редакция текста изменилась. Откройте согласие ещё раз и подтвердите актуальную версию');
    }
    if(consent && requiresProtocolRepresentative(user.participant?.birthDate))
      throw new ForbiddenException('Согласие несовершеннолетнего оформляет законный представитель через организатора');
    const now=new Date();
    await this.prisma.$transaction(async tx=>{
      await tx.user.update({where:{id:userId},data:consent
        ?{protocolConsentAt:now,protocolConsentVersion:'protocol-v'+version,protocolConsentRevokedAt:null}
        :{protocolConsentRevokedAt:now}});
      await tx.auditLog.create({data:{
        userId,entity:'User',entityId:userId,
        action:consent?'PROTOCOL_PUBLICATION_CONSENT_ACCEPTED':'PROTOCOL_PUBLICATION_CONSENT_REVOKED',
        metadata:{version:version?'protocol-v'+version:null,source:'member-account',
          categories:['ФИО','этап','класс','место','результат','рекорд'],
          details:'Separate consent to publish official USD competition protocol; no photos, city or marketing'},
      }});
    });
    return {accepted:consent,version,acceptedAt:consent?now:null,revokedAt:consent?null:now};
  }

  async register(
    email: string,
    password: string,
    privacyConsent: boolean,
    termsAccepted: boolean,
    newsletterOptIn = false,
  ) {
    // Public signup cannot be replayed to Ubuntu: local User rows are not
    // part of the signed stage journal. Only pre-provisioned staff may log in.
    if (process.env.USD_VENUE_LAN_MODE === 'true') {
      throw new ForbiddenException('Регистрация аккаунтов на локальном сервере недоступна');
    }
    const normalizedEmail =
      email.trim().toLowerCase();

    if (!normalizedEmail) {
      throw new BadRequestException(
        'Email обязателен',
      );
    }

    if (termsAccepted !== true) {
      throw new BadRequestException('Необходимо принять пользовательское соглашение');
    }

    if (privacyConsent !== true) {
      throw new BadRequestException('Необходимо подтвердить согласие на обработку персональных данных');
    }

    const legalVersion = await this.getApprovedLegalVersion();

    const policyError = passwordPolicyError(password);
    if (policyError) throw new BadRequestException(policyError);

    const existingUser =
      await this.prisma.user.findUnique({
        where: {
          email: normalizedEmail,
        },
      });

    if (existingUser) {
      throw new ConflictException(
        'Пользователь с таким email уже существует',
      );
    }

    const passwordHash =
      await bcrypt.hash(password, 12);

    // Prisma nested create commits the account and its first verification link
    // together. A token insert error must never orphan a pending account.
    const rawToken = this.generateToken();
    const user = await this.prisma.user.create({
      data: {
        emailVerificationTokens: {
          create: {
            tokenHash: this.hashToken(rawToken),
            expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
          },
        },
        email: normalizedEmail,
        lastVerificationResendAt: new Date(),
        passwordHash,
        name: null,
        role: 'PARTICIPANT',
        isActive: true,
        privacyConsentAt: new Date(),
        privacyConsentVersion: 'privacy-v' + legalVersion,
        termsAcceptedAt: new Date(),
        termsVersion: 'terms-v' + legalVersion,
        ...(newsletterOptIn ? { newsletterConsentAt: new Date(), newsletterConsentVersion: 'newsletter-v' + legalVersion, newsletterConsentSource: 'signup-form' } : {}),
      },
    });

    let emailSent = true;
    try {
      await this.mailService.sendVerificationEmail(user.email, rawToken);
    } catch {
      // Keep the pending account so the user can request another message.
      emailSent = false;
    }

    return {
      success: true,
      emailSent,
      retryAfterSeconds: 60,
      message: emailSent
        ? 'Аккаунт создан! Мы отправили письмо для подтверждения email. Проверьте входящие и папку «Спам».'
        : 'Аккаунт создан, но отправить письмо для подтверждения не удалось. Попробуйте запросить письмо повторно.',
    };
  }

  async getNewsletterConsent(userId: string) {
    const [user, settings] = await Promise.all([
      this.prisma.user.findUnique({ where: { id: userId }, select: { newsletterConsentAt: true, newsletterConsentVersion: true, newsletterConsentRevokedAt: true, newsletterConsentSource: true, newsletterConsentRevokedSource: true } }),
      this.prisma.siteSettings.findUnique({ where: { id: 'default' }, select: { legal: true } }),
    ]);
    if (!user) throw new NotFoundException('Пользователь не найден');
    const legal = (settings?.legal ?? {}) as Record<string, any>;
    const currentVersion = legal.legalApproved === true && String(legal.legalVersion ?? '').trim()
      ? 'newsletter-v' + String(legal.legalVersion) : null;
    const consent = Boolean(currentVersion && user.newsletterConsentAt && !user.newsletterConsentRevokedAt && user.newsletterConsentVersion === currentVersion);
    return { consent, version: user.newsletterConsentVersion, currentVersion, consentAt: user.newsletterConsentAt, revokedAt: user.newsletterConsentRevokedAt, source: user.newsletterConsentSource, revokedSource: user.newsletterConsentRevokedSource };
  }

  async updateNewsletterConsent(userId: string, consent: boolean) {
    const now = new Date();
    const legalVersion = consent ? await this.getApprovedLegalVersion() : null;
    const version = legalVersion ? 'newsletter-v' + legalVersion : null;
    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: consent
        ? { newsletterConsentAt: now, newsletterConsentVersion: version, newsletterConsentRevokedAt: null, newsletterConsentSource: 'account-settings', newsletterConsentRevokedSource: null }
        : { newsletterConsentRevokedAt: now, newsletterConsentRevokedSource: 'account-settings' },
      select: { newsletterConsentAt: true, newsletterConsentVersion: true, newsletterConsentRevokedAt: true, newsletterConsentSource: true, newsletterConsentRevokedSource: true },
    });
    await this.prisma.auditLog.create({
      data: { userId, action: consent ? 'NEWSLETTER_CONSENT_GRANTED' : 'NEWSLETTER_CONSENT_REVOKED', entity: 'User', entityId: userId, metadata: { version: version ?? updated.newsletterConsentVersion, source: 'account-settings' } },
    });
    return { success: true, consent: Boolean(updated.newsletterConsentAt && !updated.newsletterConsentRevokedAt), message: consent ? 'Согласие на новости сохранено' : 'Рассылка новостей отключена' };
  }

  async verifyEmail(
    token: string,
  ) {
    if (!token?.trim()) {
      throw new BadRequestException(
        'Токен подтверждения обязателен',
      );
    }

    const tokenHash =
      this.hashToken(token.trim());

    const verificationToken =
      await this.prisma.emailVerificationToken.findUnique({
        where: {
          tokenHash,
        },
        include: {
          user: true,
        },
      });

    if (
      !verificationToken ||
      verificationToken.usedAt
    ) {
      throw new BadRequestException(
        'Недействительный токен подтверждения',
      );
    }

    if (
      verificationToken.expiresAt <
      new Date()
    ) {
      throw new BadRequestException(
        'Срок действия токена подтверждения истёк',
      );
    }

    await this.prisma.$transaction([
      this.prisma.user.update({
        where: {
          id: verificationToken.userId,
        },
        data: {
          emailVerifiedAt: new Date(),
        },
      }),

      this.prisma.emailVerificationToken.update({
        where: {
          id: verificationToken.id,
        },
        data: {
          usedAt: new Date(),
        },
      }),

      this.prisma.emailVerificationToken.deleteMany({
        where: {
          userId: verificationToken.userId,
          id: {
            not: verificationToken.id,
          },
        },
      }),
    ]);

    return {
      success: true,
      message: 'Email успешно подтверждён',
    };
  }

  async resendVerificationEmail(
    email: string,
  ) {
    const normalizedEmail = email.trim().toLowerCase();
    const genericResponse = {
      success: true,
      retryAfterSeconds: 60,
      message: 'Если аккаунт с этим email ожидает подтверждения, мы попробуем отправить письмо. Проверьте «Входящие» и «Спам». Повторить запрос можно через минуту.',
    };
    const user = await this.prisma.user.findUnique({
      where: { email: normalizedEmail },
      select: { id: true, email: true, emailVerifiedAt: true },
    });
    if (!user || user.emailVerifiedAt) return genericResponse;

    const rawToken = this.generateToken();
    const reserved = await this.prisma.$transaction(async (tx) => {
      const now = new Date();
      // This conditional update locks the user row until commit. The following
      // quota read and reservation are serialized across API instances/restarts.
      const reservation = await tx.user.updateMany({
        where: {
          id: user.id, email: normalizedEmail, isActive: true, emailVerifiedAt: null,
          OR: [
            { lastVerificationResendAt: null },
            { lastVerificationResendAt: { lte: new Date(now.getTime() - 60_000) } },
          ],
        },
        data: { lastVerificationResendAt: now },
      });
      if (reservation.count !== 1) return false;
      const attempts = await tx.auditLog.count({ where: {
        userId: user.id, action: 'EMAIL_VERIFICATION_RESEND_REQUESTED',
        createdAt: { gte: new Date(now.getTime() - 3_600_000) },
      } });
      if (attempts >= 5) return false;
      // Do not invalidate earlier unexpired links: SMTP failure or reordering
      // must not make an already received message unusable. Verification clears
      // the remaining tokens after a successful confirmation.
      await tx.emailVerificationToken.create({ data: {
        userId: user.id, tokenHash: this.hashToken(rawToken),
        expiresAt: new Date(now.getTime() + 24 * 60 * 60 * 1000),
      } });
      await tx.auditLog.create({ data: {
        userId: user.id, action: 'EMAIL_VERIFICATION_RESEND_REQUESTED',
        entity: 'User', entityId: user.id,
        metadata: { cooldownSeconds: 60, maxPerHour: 5 },
      } });
      return true;
    });
    if (!reserved) return genericResponse;

    // The cooldown is reserved before sending, so provider failures cannot be abused
    // to hammer the mail service. Keep the public response identical to avoid account
    // enumeration; the registration flow itself explicitly reports emailSent=false.
    try {
      await this.mailService.sendVerificationEmail(user.email, rawToken);
    } catch {
      try {
        await this.prisma.auditLog.create({
          data: {
            userId: user.id,
            action: 'EMAIL_VERIFICATION_RESEND_FAILED',
            entity: 'User',
            entityId: user.id,
            metadata: { failureCode: 'SMTP_SEND_FAILED' },
          },
        });
      } catch {
        // Never expose provider/database diagnostics through this public endpoint.
      }
    }

    return genericResponse;
  }

  async login(
    email: string,
    password: string,
    userAgent?: string,
    ipAddress?: string,
  ) {
    const normalizedEmail =
      email.trim().toLowerCase();

    const ticket = await this.loginAttempts.reserve(normalizedEmail);
    if (!ticket) throw new HttpException('Слишком много попыток входа. Повторите позже или восстановите пароль.', 429);

    const user =
      await this.prisma.user.findUnique({
        where: { email: normalizedEmail },
        include: { customRole: { select: { id: true, key: true, name: true, permissions: true } } },
      });

    if (
      !user ||
      !user.isActive
    ) {
      throw new UnauthorizedException(
        'Неверный email или пароль',
      );
    }

    const passwordValid =
      await bcrypt.compare(
        password,
        user.passwordHash,
      );

    if (!passwordValid) {
      throw new UnauthorizedException(
        'Неверный email или пароль',
      );
    }

    await this.loginAttempts.succeeded(ticket);

    // Only a caller who knows the password may learn that email verification is pending.
    if (!user.emailVerifiedAt) {
      throw new UnauthorizedException(
        'Email не подтверждён',
      );
    }

    const familyId = crypto.randomUUID();
    const refreshToken = this.generateToken();

    const authenticatedUser=await this.prisma.$transaction(async tx=>{
      if(!await lockSessionIssuingUser(tx,user.id))throw new UnauthorizedException('Неверный email или пароль');
      const current=await tx.user.findUnique({where:{id:user.id},include:{customRole:{select:{id:true,key:true,name:true,permissions:true}}}});
      if(!current||current.id!==user.id||current.email!==normalizedEmail||current.passwordHash!==user.passwordHash||!current.isActive)throw new UnauthorizedException('Неверный email или пароль');
      if(!current.emailVerifiedAt)throw new UnauthorizedException('Email не подтверждён');
      await tx.refreshSession.create({
      data: {
        userId: current.id,
        familyId,
        tokenHash:
          this.hashToken(refreshToken),
        userAgent:
          userAgent?.slice(0, 1000),
        ipAddress:
          ipAddress?.slice(0, 100),
        expiresAt:
          this.getRefreshExpiration(),
      },
      });
      return current;
    },{isolationLevel:Prisma.TransactionIsolationLevel.ReadCommitted});

    const authority=sessionAuthority(authenticatedUser);
    const accessToken = await this.createAccessToken({
      id: authenticatedUser.id,
      email: authenticatedUser.email,
      role: authority.role,
    }, familyId);

    return {
      accessToken,
      refreshToken,
      user: {
        id: authenticatedUser.id,
        email: authenticatedUser.email,
        name: authenticatedUser.name,
        role: authority.role,
        sportAuthorityMode:authority.sportAuthorityMode,
        emailVerifiedAt:
          authenticatedUser.emailVerifiedAt,
        participantId:
          authenticatedUser.participantId,
        customRoleId: authority.customRoleId,
        customRole: authority.customRole,
      },
    };
  }

  async refresh(
    refreshToken: string,
  ) {
    if (!refreshToken) {
      throw new UnauthorizedException(
        'Refresh token отсутствует',
      );
    }

    const tokenHash = this.hashToken(refreshToken);
    const identity = await this.prisma.refreshSession.findUnique({
      where: { tokenHash },
      select: { familyId: true, userId: true },
    });
    if (!identity) throw new UnauthorizedException('Недействительная refresh-сессия');

    const newRefreshToken = this.generateToken();
    const newRefreshTokenHash = this.hashToken(newRefreshToken);

    const result = await this.prisma.$transaction(
      async (tx) => {
        // User SHARE is acquired BEFORE the family mutex. Administrative
        // role/active changes or bulk revocation hold NO KEY UPDATE, so a
        // concurrent successor must commit before their fresh revoke statement
        // or observe the revoked/disabled account after they commit.
        if(!await lockSessionIssuingUser(tx,identity.userId))throw new UnauthorizedException('Недействительная refresh-сессия');
        // READ COMMITTED sees current session/account after both locks. Logout
        // keeps the family lock and needs no User row write.
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('USD_AUTH_SESSION_FAMILY'), hashtext(${identity.familyId}))::text AS locked`;
        const session =
          await tx.refreshSession.findUnique({
            where: { tokenHash },
            include: { user: { include: { customRole: { select: { id: true, key: true, name: true, permissions: true } } } } },
          });

        if (!session||session.userId!==identity.userId||session.familyId!==identity.familyId||session.user.id!==identity.userId) {
          throw new UnauthorizedException(
            'Недействительная refresh-сессия',
          );
        }

        if (session.revokedAt) {
          await tx.refreshSession.updateMany({
            where: {
              familyId: session.familyId,
              userId: identity.userId,
              revokedAt: null,
            },
            data: {
              revokedAt: new Date(),
            },
          });

          return { replayed: true as const };
        }

        if (
          session.expiresAt < new Date() ||
          !session.user.isActive ||
          !session.user.emailVerifiedAt
        ) {
          throw new UnauthorizedException(
            'Недействительная refresh-сессия',
          );
        }

        /*
         * Атомарно помечаем исходный токен отозванным.
         * Если два запроса одновременно используют один token,
         * только один получит count=1. Второй считается replay
         * и закрывает всю семью refresh-сессий.
         */
        const revoked = await tx.refreshSession.updateMany({
          where: {
            id: session.id,
            revokedAt: null,
          },
          data: {
            revokedAt: new Date(),
          },
        });

        if (revoked.count !== 1) {
          await tx.refreshSession.updateMany({
            where: {
              familyId: session.familyId,
              userId: identity.userId,
              revokedAt: null,
            },
            data: {
              revokedAt: new Date(),
            },
          });

          return { replayed: true as const };
        }

        await tx.refreshSession.create({
          data: {
            userId: session.user.id,
            familyId: session.familyId,
            tokenHash: newRefreshTokenHash,
            userAgent: session.userAgent,
            ipAddress: session.ipAddress,
            expiresAt: this.getRefreshExpiration(),
          },
        });

        return { replayed: false as const, user: session.user };
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
      },
    );
    // Throw outside the transaction so replay revocation is committed.
    if (result.replayed) throw new UnauthorizedException('Обнаружено повторное использование refresh token');
    const user = result.user;

    const authority=sessionAuthority(user);
    const newAccessToken = await this.createAccessToken({
      id: user.id,
      email: user.email,
      role: authority.role,
    }, identity.familyId);

    return {
      accessToken: newAccessToken,
      refreshToken: newRefreshToken,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: authority.role,
        sportAuthorityMode:authority.sportAuthorityMode,
        emailVerifiedAt: user.emailVerifiedAt,
        participantId: user.participantId,
        customRoleId: authority.customRoleId,
        customRole: authority.customRole,
      },
    };
  }

  async findHistoricalProfileCandidates(
    actor: Pick<AuthenticatedRequest['user'], 'sub' | 'email' | 'participantId'>,
    fullName: string,
  ) {
    // JwtAuthGuard already validates this account against the database before
    // the controller runs. Use its trusted principal for this read-only search.
    if (!actor?.sub || !actor.email) {
      throw new UnauthorizedException('Требуется авторизация');
    }
    if (actor.participantId) {
      throw new ConflictException('Профиль участника уже привязан к аккаунту');
    }

    const normalizedInput = this.normalizeProfileName(fullName);
    if (!normalizedInput) {
      throw new BadRequestException('ФИО обязательно');
    }

    // Search by any part of the name, not only an exact full-name match.
    // Requiring every token to match one of the name fields supports both
    // "Иван" and multi-part queries such as "Иванов Иван", in any order.
    const searchTokens = normalizedInput.split(' ').filter(Boolean);
    const participants = await this.prisma.participant.findMany({
      where: {
        user: { is: null },
        AND: searchTokens.map((token) => ({
          OR: [
            { lastName: { contains: token, mode: 'insensitive' as const } },
            { firstName: { contains: token, mode: 'insensitive' as const } },
            { middleName: { contains: token, mode: 'insensitive' as const } },
          ],
        })),
      },
      orderBy: [
        { lastName: 'asc' },
        { firstName: 'asc' },
        { middleName: 'asc' },
      ],
      select: {
        id: true,
        lastName: true,
        firstName: true,
        middleName: true,
        team: true,
        city: true,
        isPublic: true,
        user: { select: { id: true } },
        mergeAsSource: { select: { targetId: true } },
        cars: {
          where: { isActive: true, isPublic: true },
          orderBy: { createdAt: 'asc' },
          take: 3,
          select: {
            id: true,
            brand: true,
            model: true,
          },
        },
        _count: { select: { registrations: true } },
      },
      take: 100,
    });

    const candidates = participants;

    /*
     * Исторический профиль нельзя привязать только по ФИО.
     * Это было бы IDOR/захватом чужой исторической сущности:
     * любой зарегистрированный PARTICIPANT мог бы подобрать UUID
     * незанятого профиля и привязать его к своему аккаунту.
     *
     * Для self-service привязки нужен дополнительный ownership proof:
     * legacy email участника должен совпадать с подтверждённым email аккаунта.
     * Профили без сохранённого legacy email привязываются только администратором.
     */
    const userEmail = normalizeHistoricalLinkEmail(actor.email);
    const candidatesWithOwnership = await Promise.all(candidates.map(async (candidate) => {
      // A merged alias must never become claimable by a second account.
      if(candidate.mergeAsSource) return null;
      const legacyEmail = await this.prisma.participantLegacyEmail.findUnique({
        where: { participantId: candidate.id },
        select: { email: true },
      });
      const canSelfLink = Boolean(
        legacyEmail?.email &&
        normalizeHistoricalLinkEmail(legacyEmail.email) === userEmail
      );
      // A non-public unclaimed profile is invisible to unrelated verified
      // accounts even when the name search matches. Ownership proof may reveal
      // the private candidate only to its verified legacy-email owner.
      if (!candidate.isPublic && !canSelfLink) return null;
      const { user: _user, isPublic: _isPublic, mergeAsSource: _alias, ...safeCandidate } = candidate;
      return {
        ...safeCandidate,
        // City and team are personal metadata; only ownership-verified
        // candidates need them for self-service account recovery.
        city: canSelfLink ? candidate.city : null,
        team: canSelfLink ? candidate.team : null,
        // Explicit response allowlist: never serialize legacy plate numbers,
        // even if an old query or test fixture contains extra properties.
        cars: candidate.cars.map(({ id, brand, model }) => ({ id, brand, model })),
        canSelfLink,
      };
    }));
    const visibleCandidates = candidatesWithOwnership.filter(
      (candidate): candidate is NonNullable<typeof candidate> => candidate !== null,
    );

    return {
      success: true,
      found: visibleCandidates.length,
      candidates: visibleCandidates,
    };
  }

  async linkHistoricalProfile(userId: string, participantId: string) {
    if (typeof participantId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(participantId)) {
      throw new BadRequestException('Некорректный participantId');
    }

    return this.prisma.$transaction(async (tx) => {
      // Use the same lock order as manual ADMIN profile linking: participant,
      // then claimant. Without both locks concurrent workflows can steal a
      // verified historical profile or overwrite a newly created account.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'participant-claim:'+participantId}))`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'claimant-user:'+userId}))`;
      const user = await tx.user.findUnique({
        where: { id: userId },
        select: { id: true, email: true, participantId: true, role: true, customRoleId: true, emailVerifiedAt: true, isActive: true },
      });
      if (!user?.isActive || !user.emailVerifiedAt) {
        throw new UnauthorizedException('Для привязки подтвердите email активного аккаунта USD');
      }
      if (user.participantId && user.participantId !== participantId) {
        throw new ConflictException('У аккаунта уже есть профиль участника');
      }
      if (user.participantId === participantId) {
        return { success: true, linked: true, participantId };
      }

      const participant = await tx.participant.findUnique({
        where: { id: participantId },
        select: { id: true, user: { select: { id: true } }, mergeAsSource: { select: { targetId: true } } },
      });
      const legacyEmail = await tx.participantLegacyEmail.findUnique({
        where: { participantId },
        select: { email: true },
      });
      if (
        !legacyEmail?.email ||
        normalizeHistoricalLinkEmail(legacyEmail.email) !== normalizeHistoricalLinkEmail(user.email)
      ) {
        throw new ForbiddenException(
          'Нельзя самостоятельно привязать этот исторический профиль',
        );
      }
      if (!participant) {
        throw new NotFoundException('Исторический профиль не найден');
      }
      if (participant.mergeAsSource) throw new ConflictException('Профиль объединён с другим. Выберите основной профиль.');
      if (participant.user) {
        throw new ConflictException('Этот исторический профиль уже связан с другим аккаунтом');
      }

      const linked = await tx.user.updateMany({
        where: { id: userId, participantId: null, isActive: true, email: user.email, emailVerifiedAt: user.emailVerifiedAt },
        data: { participantId: participant.id },
      });
      if (linked.count !== 1) {
        throw new ConflictException('Аккаунт изменился. Профиль не привязан. Обновите данные.');
      }

      await tx.auditLog.create({
        data: {
          userId,
          action: 'PARTICIPANT_PROFILE_LINKED',
          entity: 'Participant',
          entityId: participant.id,
          metadata: { source: 'HISTORICAL_MATCH' },
        },
      });

      return { success: true, linked: true, participantId: participant.id };
    });
  }

  private normalizeProfileName(value: string) {
    return String(value ?? '')
      .normalize('NFKC')
      .replace(/ё/gi, 'е')
      .replace(/[^a-zа-я0-9\s-]/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }


  async changePassword(
    userId: string,
    currentPassword: string,
    newPassword: string,
  ) {
    const policyError = passwordPolicyError(newPassword);
    if (policyError) throw new BadRequestException(policyError);

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, passwordHash: true, isActive: true, emailVerifiedAt: true },
    });

    if (!user || !user.isActive || !user.emailVerifiedAt) {
      throw new UnauthorizedException('Недействительная учётная запись');
    }

    const valid = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!valid) {
      throw new UnauthorizedException('Неверный текущий пароль');
    }

    const passwordHash = await bcrypt.hash(newPassword, 12);

    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: userId },
        data: { passwordHash },
      }),
      this.prisma.refreshSession.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);

    return {
      success: true,
      message: 'Пароль изменён. Выполните вход заново на других устройствах.',
    };
  }

  private normalizeRolePermissions(input: unknown): Record<string, string[]> {
    const modules = new Set([
      'stages', 'seasons', 'registrations', 'inspections', 'results',
      'records', 'participants', 'teams', 'cars', 'classes', 'imports',
      'disqualifications', 'configurations', 'media', 'siteSettings',
      'historicalResults', 'history', 'statistics', 'integrations', 'notifications',
    ]);
    const actions = new Set(['view', 'create', 'update', 'delete']);
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      throw new BadRequestException('Матрица прав должна быть объектом модулей и действий');
    }
    const normalized: Record<string, string[]> = {};
    for (const [module, rawActions] of Object.entries(input as Record<string, unknown>)) {
      if (!modules.has(module)) throw new BadRequestException(`Неизвестный модуль прав: ${module}`);
      if (!Array.isArray(rawActions) || rawActions.some((action) => typeof action !== 'string' || !actions.has(action))) {
        throw new BadRequestException(`Для модуля ${module} разрешены только view/create/update/delete`);
      }
      normalized[module] = [...new Set(rawActions as string[])];
    }
    return normalized;
  }

  async adminListRoles() {
    return this.prisma.role.findMany({
      orderBy: [{ isSystem: 'desc' }, { name: 'asc' }],
      select: {
        id: true, key: true, name: true, description: true,
        permissions: true, isSystem: true, createdAt: true, updatedAt: true,
        _count: { select: { users: true,seriesRoleGrants:true,stageRoleGrants:true } },
      },
    });
  }

  private async legacyAuthorityTransaction<T>(actorUserId:string,run:(tx:Prisma.TransactionClient)=>Promise<T>,target?:{userId:string;candidateRoleId?:string}):Promise<T>{
    assertCentralLegacyAuthority(actorUserId);
    try {
      return await this.prisma.$transaction(async tx=>{
        await tx.$executeRaw`SET LOCAL lock_timeout = '4000ms'`;
        await lockLegacyAuthority(tx);
        // Assignment must take Role KEY SHARE before either User row. Do not
        // disclose a missing role until current actor authority is checked.
        const roleFound=!target?.candidateRoleId||await lockLegacyRole(tx,target.candidateRoleId,'ASSIGN');
        if(target){
          if(!await requireLockedLegacyActorAndTarget(tx,actorUserId,target.userId))throw new NotFoundException('Пользователь не найден');
        }else await requireLockedLegacyAdmin(tx,actorUserId);
        if(!roleFound)throw new NotFoundException('Пользовательская роль не найдена');
        return run(tx);
      },{isolationLevel:Prisma.TransactionIsolationLevel.ReadCommitted,maxWait:3000,timeout:10000});
    } catch (error) {
      if(isPrismaWriteConflict(error)||isLegacyRawLockConflict(error)||error instanceof Prisma.PrismaClientKnownRequestError&&error.code==='P2028')throw new ConflictException('Данные полномочий изменились или заняты. Повторите операцию');
      throw error;
    }
  }

  async adminCreateRole(
    input: { key: string; name: string; description?: string | null; permissions: unknown },
    actorUserId: string,
    ipAddress?: string,
  ) {
    const key = input.key.trim().toLowerCase();
    const name = input.name.trim();
    if (!/^[a-z][a-z0-9-]{1,49}$/.test(key)) {
      throw new BadRequestException('Ключ роли: 2–50 символов, латиница, цифры и дефис; первый символ — буква');
    }
    if (!name || name.length > 100) throw new BadRequestException('Название роли обязательно и должно быть не длиннее 100 символов');
    const permissions = this.normalizeRolePermissions(input.permissions);
    try {
      return await this.legacyAuthorityTransaction(actorUserId,async (tx) => {
        const role = await tx.role.create({
          data: { key, name, description: input.description?.trim() || null, permissions },
        });
        await tx.auditLog.create({
          data: { userId: actorUserId, action: 'ROLE_CREATED', entity: 'Role', entityId: role.id, ipAddress, metadata: { key, name } },
        });
        return role;
      });
    } catch (error) {
      if (typeof error === 'object' && error !== null && 'code' in error && (error as { code?: string }).code === 'P2002') {
        throw new ConflictException('Роль с таким ключом уже существует');
      }
      throw error;
    }
  }

  async adminUpdateRole(
    roleId: string,
    input: { name?: string; description?: string | null; permissions?: unknown },
    actorUserId: string,
    ipAddress?: string,
  ) {
    const data: { name?: string; description?: string | null; permissions?: Prisma.InputJsonValue } = {};
    if (input.name !== undefined) {
      const name = input.name.trim();
      if (!name || name.length > 100) throw new BadRequestException('Название роли обязательно и должно быть не длиннее 100 символов');
      data.name = name;
    }
    if (input.description !== undefined) data.description = input.description?.trim() || null;
    if (input.permissions !== undefined) data.permissions = this.normalizeRolePermissions(input.permissions) as Prisma.InputJsonValue;
    return this.legacyAuthorityTransaction(actorUserId,async (tx) => {
      if(!await lockLegacyRole(tx,roleId,'EDIT_OR_DELETE'))throw new NotFoundException('Роль не найдена');
      const current=await tx.role.findUnique({where:{id:roleId}});
      if(!current)throw new NotFoundException('Роль не найдена');
      if(current.isSystem)throw new ConflictException('Системную роль нельзя изменить');
      const updated = await tx.role.update({ where: { id: roleId }, data });
      await tx.auditLog.create({
        data: { userId: actorUserId, action: 'ROLE_UPDATED', entity: 'Role', entityId: roleId, ipAddress, metadata: { changedFields: Object.keys(data) } },
      });
      return updated;
    });
  }

  async adminDeleteRole(roleId: string, actorUserId: string, ipAddress?: string) {
    return this.legacyAuthorityTransaction(actorUserId,async tx=>{
      if(!await lockLegacyRole(tx,roleId,'EDIT_OR_DELETE'))throw new NotFoundException('Роль не найдена');
      // A separate READ COMMITTED statement sees assignments that committed
      // while FOR UPDATE waited for their FK KEY SHARE. Later assignments
      // cannot acquire that key-share lock until this transaction ends.
      const role=await tx.role.findUnique({where:{id:roleId},include:{_count:{select:{users:true,seriesRoleGrants:true,stageRoleGrants:true}}}});
      if(!role)throw new NotFoundException('Роль не найдена');
      if(role.isSystem)throw new ConflictException('Системную роль нельзя удалить');
      if(role._count.users>0||role._count.seriesRoleGrants>0||role._count.stageRoleGrants>0)throw new ConflictException('Нельзя удалить назначенную роль. Сначала отзовите назначения пользователей, серий и этапов.');
      await tx.role.delete({where:{id:roleId}});
      await tx.auditLog.create({data:{userId:actorUserId,action:'ROLE_DELETED',entity:'Role',entityId:roleId,ipAddress,metadata:{key:role.key,name:role.name}}});
      return {success:true};
    });
  }

  async adminSetCustomRole(
    targetUserId: string,
    customRoleId: string | null,
    actorUserId: string,
    ipAddress?: string,
  ) {
    await this.legacyAuthorityTransaction(actorUserId,async tx=>{
      if(customRoleId){
        const role=await tx.role.findUnique({where:{id:customRoleId},select:{id:true}});
        if(!role)throw new NotFoundException('Пользовательская роль не найдена');
      }
      const target=await tx.user.findUnique({where:{id:targetUserId},select:{id:true,role:true,customRoleId:true,sportAuthorityMode:true}});
      if(!target)throw new NotFoundException('Пользователь не найден');
      if(customRoleId&&target.sportAuthorityMode==='SCOPED')throw new ConflictException('Региональному аккаунту нельзя назначить глобальную роль');
      await tx.user.update({where:{id:targetUserId},data:{customRoleId}});
      await tx.refreshSession.updateMany({where:{userId:targetUserId,revokedAt:null},data:{revokedAt:new Date()}});
      await tx.auditLog.create({data:{userId:actorUserId,action:'USER_CUSTOM_ROLE_CHANGED',entity:'User',entityId:targetUserId,ipAddress,metadata:{before:target.customRoleId,after:customRoleId}}});
    },{userId:targetUserId,candidateRoleId:customRoleId??undefined});
    return this.adminGetUser(targetUserId);
  }

  async adminListUsers(search?: string, role?: 'ADMIN' | 'PARTICIPANT') {
    return this.prisma.user.findMany({
      where: {
        ...(role ? { role } : {}),
        ...(search?.trim()
          ? { email: { contains: search.trim().toLowerCase(), mode: 'insensitive' } }
          : {}),
      },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        sportAuthorityMode:true,
        isActive: true,
        emailVerifiedAt: true,
        participantId: true,
        participant: { select: { id: true, lastName: true, firstName: true, middleName: true } },
        customRoleId: true,
        customRole: { select: { id: true, key: true, name: true } },
        // Read-only planning summary for the central ADMIN user directory.
        // Never expose assignment revision or treat this relation as authority.
        regionalStaffDraft: { select: {
          role:true,countryCode:true,seriesCode:true,stageId:true,
          series:{select:{code:true,kind:true,countryCode:true,country:{select:{code:true,name:true}}}},
          stage:{select:{id:true,isDeleted:true,status:true,season:{select:{seriesCode:true}}}},
        } },
        createdAt: true,
        updatedAt: true,
      },
    });
  }

  async adminGetUser(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        sportAuthorityMode:true,
        isActive: true,
        emailVerifiedAt: true,
        participantId: true,
        participant: { select: { id: true, lastName: true, firstName: true, middleName: true } },
        createdAt: true,
        updatedAt: true,
      },
    });

    if (!user) throw new NotFoundException('Пользователь не найден');
    return user;
  }

  async adminCreateUser(
    email: string,
    password: string,
    role: 'ADMIN' | 'PARTICIPANT',
    actorUserId: string,
    ipAddress?: string,
  ) {
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail) throw new BadRequestException('Email обязателен');
    if (normalizedEmail.length > 254) throw new BadRequestException('Некорректный email');
    const policyError = passwordPolicyError(password);
    if (policyError) throw new BadRequestException(policyError);

    const passwordHash = await bcrypt.hash(password, 12);
    return this.legacyAuthorityTransaction(actorUserId,async (tx) => {
      const existing=await tx.user.findUnique({where:{email:normalizedEmail},select:{id:true}});
      if(existing)throw new ConflictException('Пользователь с таким email уже существует');
      const created = await tx.user.create({
        data: {
          email: normalizedEmail,
          passwordHash,
          name: null,
          role,
          isActive: true,
          emailVerifiedAt: new Date(),
        },
        select: {
          id: true,
          email: true,
          name: true,
          role: true,
          isActive: true,
          emailVerifiedAt: true,
          participantId: true,
          createdAt: true,
          updatedAt: true,
        },
      });

      await tx.auditLog.create({
        data: {
          userId: actorUserId,
          action: 'USER_CREATED',
          entity: 'User',
          entityId: created.id,
          ipAddress,
          metadata: { email: created.email, role: created.role },
        },
      });

      return created;
    }).catch(error=>{
      // Public signup is not an authority writer; its unique email constraint
      // can still win the race after the checked legacy account lookup.
      if(error instanceof Prisma.PrismaClientKnownRequestError&&error.code==='P2002')throw new ConflictException('Пользователь с таким email уже существует');
      throw error;
    });
  }

  async adminSetActive(
    targetUserId: string,
    active: boolean,
    actorUserId: string,
    ipAddress?: string,
  ) {
    if(targetUserId===actorUserId&&!active)throw new BadRequestException('Нельзя деактивировать собственную учётную запись');
    await this.legacyAuthorityTransaction(actorUserId,async tx=>{
      const target=await tx.user.findUnique({where:{id:targetUserId},select:{id:true,role:true,sportAuthorityMode:true,isActive:true,emailVerifiedAt:true}});
      if(!target)throw new NotFoundException('Пользователь не найден');
      if(!active&&isEligibleLegacyAdmin(target)&&await tx.user.count({where:legacyEligibleAdminWhere})<=1)throw new ConflictException('Нельзя деактивировать последнего активного администратора');
      await tx.user.update({where:{id:targetUserId},data:{isActive:active}});
      if(!active)await tx.refreshSession.updateMany({where:{userId:targetUserId,revokedAt:null},data:{revokedAt:new Date()}});
      await tx.auditLog.create({data:{userId:actorUserId,action:active?'USER_ACTIVATED':'USER_DEACTIVATED',entity:'User',entityId:targetUserId,ipAddress,metadata:{active}}});
    },{userId:targetUserId});
    return this.adminGetUser(targetUserId);
  }

  async adminSetRole(
    targetUserId: string,
    role: 'ADMIN' | 'PARTICIPANT',
    actorUserId: string,
    ipAddress?: string,
  ) {
    if(targetUserId===actorUserId&&role!=='ADMIN')throw new BadRequestException('Нельзя снять роль ADMIN с собственной учётной записи');
    await this.legacyAuthorityTransaction(actorUserId,async tx=>{
      const target=await tx.user.findUnique({where:{id:targetUserId},select:{id:true,role:true,sportAuthorityMode:true,isActive:true,emailVerifiedAt:true}});
      if(!target)throw new NotFoundException('Пользователь не найден');
      if(role==='ADMIN'&&target.sportAuthorityMode==='SCOPED')throw new ConflictException('Региональному аккаунту нельзя повысить до глобального администратора');
      if(role!=='ADMIN'&&isEligibleLegacyAdmin(target)&&await tx.user.count({where:legacyEligibleAdminWhere})<=1)throw new ConflictException('Нельзя снять роль с последнего активного администратора');
      await tx.user.update({where:{id:targetUserId},data:{role}});
      await tx.refreshSession.updateMany({where:{userId:targetUserId,revokedAt:null},data:{revokedAt:new Date()}});
      await tx.auditLog.create({data:{userId:actorUserId,action:'USER_ROLE_CHANGED',entity:'User',entityId:targetUserId,ipAddress,metadata:{before:target.role,after:role}}});
    },{userId:targetUserId});
    return this.adminGetUser(targetUserId);
  }

  async listMySessions(userId: string, currentRefreshToken?: string) {
    const activeSession = { userId, revokedAt: null, expiresAt: { gt: new Date() } };
    const sessions = await this.prisma.refreshSession.findMany({
      where: activeSession,
      orderBy: { updatedAt: 'desc' },
      select: {
        id: true,
        familyId: true,
        userAgent: true,
        ipAddress: true,
        createdAt: true,
        updatedAt: true,
        expiresAt: true,
      },
    });

    // Identification is optional presentation data, never authorization. Keep
    // hashes out of the list query/response and require a same-user active match.
    if (typeof currentRefreshToken !== 'string' || !/^[a-f0-9]{64}$/i.test(currentRefreshToken)) {
      return sessions;
    }
    const current = await this.prisma.refreshSession.findFirst({
      where: { ...activeSession, tokenHash: this.hashToken(currentRefreshToken) },
      select: { id: true },
    });
    return sessions.map((session) => current?.id === session.id ? { ...session, isCurrent: true } : session);
  }

  // The Devices UI identifies the row it displayed, not a credential. Rotation
  // can replace that row while the owner is reading the confirmation dialog.
  // Never resolve a row outside the requested account or accept a family ID
  // supplied by the browser. The legacy route and response remain unchanged.
  private async revokeListedDevice(userId: string, sessionId: string) {
    const data = { revokedAt: new Date() };
    let count: number;
    if (process.env.USD_MARKET_SHOPPER_SESSIONS === 'true' && process.env.USD_VENUE_LAN_MODE !== 'true') {
      count = await this.prisma.$transaction(async tx => {
        const listed = await tx.refreshSession.findFirst({
          where: { userId, id: sessionId },
          select: { familyId: true },
        });
        if (!listed) return 0;
        // Same protocol as sports refresh/logout and Market logout: after
        // acquiring this lock READ COMMITTED also sees a rotated successor.
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('USD_AUTH_SESSION_FAMILY'), hashtext(${listed.familyId}))::text AS locked`;
        const result = await tx.refreshSession.updateMany({
          where: { userId, familyId: listed.familyId, revokedAt: null },
          data,
        });
        return result.count;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
    } else {
      const result = await this.prisma.refreshSession.updateMany({
        where: { id: sessionId, userId, revokedAt: null }, data,
      });
      count = result.count;
    }
    if (!count) throw new BadRequestException('Сессия не найдена или уже завершена');
    return { success: true };
  }

  async revokeMySession(userId: string, sessionId: string) {
    return this.revokeListedDevice(userId, sessionId);
  }

  private async revokeAllSessionsForUser(userId:string){
    const count=await this.prisma.$transaction(async tx=>{
      if(!await lockLegacyTargetUser(tx,userId))return 0;
      const result=await tx.refreshSession.updateMany({where:{userId,revokedAt:null},data:{revokedAt:new Date()}});
      return result.count;
    },{isolationLevel:Prisma.TransactionIsolationLevel.ReadCommitted});
    return {success:true,revoked:count};
  }

  async revokeAllMySessions(userId: string) {
    return this.revokeAllSessionsForUser(userId);
  }

  async listUserSessions(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true },
    });

    if (!user) {
      throw new BadRequestException('Пользователь не найден');
    }

    return this.prisma.refreshSession.findMany({
      where: {
        userId,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      orderBy: { updatedAt: 'desc' },
      select: {
        id: true,
        familyId: true,
        userAgent: true,
        ipAddress: true,
        createdAt: true,
        updatedAt: true,
        expiresAt: true,
      },
    });
  }

  async revokeUserSession(userId: string, sessionId: string) {
    return this.revokeListedDevice(userId, sessionId);
  }

  async revokeAllUserSessions(userId: string) {
    return this.revokeAllSessionsForUser(userId);
  }

  async logout(
    refreshToken: string,
  ) {
    if (!refreshToken) {
      return {
        success: true,
      };
    }

    const identity = await this.prisma.refreshSession.findUnique({
      where: { tokenHash: this.hashToken(refreshToken) },
      select: { familyId: true, userId: true },
    });
    if (!identity) return { success: true };
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('USD_AUTH_SESSION_FAMILY'), hashtext(${identity.familyId}))::text AS locked`;
      await tx.refreshSession.updateMany({
        where: { familyId: identity.familyId, userId: identity.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });

    return {
      success: true,
    };
  }

  async requestEmailChange(
    userId: string,
    newEmail: string,
    currentPassword: string,
  ) {
    const normalizedEmail = newEmail.trim().toLowerCase();
    if (!normalizedEmail || normalizedEmail.length > 254) {
      throw new BadRequestException('Некорректный новый email');
    }

    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || !user.isActive || !user.emailVerifiedAt) {
      throw new UnauthorizedException('Недействительная учётная запись');
    }
    if (normalizedEmail === user.email) {
      throw new ConflictException('Новый email совпадает с текущим');
    }
    const passwordValid = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!passwordValid) {
      throw new UnauthorizedException('Неверный текущий пароль');
    }

    const existing = await this.prisma.user.findUnique({ where: { email: normalizedEmail }, select: { id: true } });
    if (existing) {
      throw new ConflictException('Этот email уже используется');
    }

    await this.prisma.emailChangeToken.deleteMany({ where: { userId } });
    const rawToken = this.generateToken();
    await this.prisma.emailChangeToken.create({
      data: {
        userId,
        newEmail: normalizedEmail,
        tokenHash: this.hashToken(rawToken),
        expiresAt: new Date(Date.now() + 30 * 60 * 1000),
      },
    });

    await this.mailService.sendEmailChangeEmail(normalizedEmail, rawToken);
    return { success: true, message: 'Мы отправили письмо для подтверждения нового email. Проверьте входящие и папку «Спам».' };
  }

  async confirmEmailChange(token: string) {
    if (!token?.trim()) throw new BadRequestException('Токен изменения email обязателен');
    const tokenHash = this.hashToken(token.trim());
    const change = await this.prisma.emailChangeToken.findUnique({ where: { tokenHash } });
    if (!change || change.usedAt || change.expiresAt < new Date()) {
      throw new BadRequestException('Недействительный или истёкший токен изменения email');
    }

    try {
      await this.prisma.$transaction(async (tx) => {
        const existing = await tx.user.findUnique({ where: { email: change.newEmail }, select: { id: true } });
        if (existing && existing.id !== change.userId) {
          throw new ConflictException('Этот email уже используется');
        }
        await tx.user.update({ where: { id: change.userId }, data: { email: change.newEmail } });
        await tx.emailChangeToken.update({ where: { id: change.id }, data: { usedAt: new Date() } });
        await tx.emailChangeToken.deleteMany({ where: { userId: change.userId, id: { not: change.id } } });
        await tx.refreshSession.updateMany({ where: { userId: change.userId, revokedAt: null }, data: { revokedAt: new Date() } });
      });
    } catch (error) {
      if (error instanceof ConflictException) throw error;
      throw error;
    }

    return { success: true, message: 'Email успешно изменён. Выполните вход заново.' };
  }

  async requestPasswordReset(
    email: string,
  ) {
    const normalizedEmail =
      email.trim().toLowerCase();

    const user =
      await this.prisma.user.findUnique({
        where: {
          email: normalizedEmail,
        },
      });

    /*
     * Не раскрываем существование email.
     */
    if (
      !user ||
      !user.isActive ||
      !user.emailVerifiedAt
    ) {
      return {
        success: true,
        message:
          'Если адрес привязан к подтверждённому аккаунту USD, мы попробуем отправить ссылку для восстановления пароля. Проверьте «Входящие» и «Спам».',
      };
    }

    // Keep previously delivered, unexpired links valid. If SMTP rejects
    // this request, invalidating those links would strand the account.
    // Only expired links can be safely cleaned before sending.
    await this.prisma.passwordResetToken.deleteMany({
      where: {
        userId: user.id,
        expiresAt: { lt: new Date() },
      },
    });

    const rawToken =
      this.generateToken();

    await this.prisma.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash:
          this.hashToken(rawToken),
        expiresAt: new Date(
          Date.now() +
            30 * 60 * 1000,
        ),
      },
    });

    try {
      await this.mailService.sendPasswordResetEmail(
        user.email,
        rawToken,
      );
    } catch {
      // Keep the response identical for known and unknown accounts.
      // MailService logs provider failures without exposing them to the caller.
    }

    return {
      success: true,
      message:
        'Если адрес привязан к подтверждённому аккаунту USD, мы попробуем отправить ссылку для восстановления пароля. Проверьте «Входящие» и «Спам».',
    };
  }

  async resetPassword(
    token: string,
    newPassword: string,
  ) {
    if (!token?.trim()) {
      throw new BadRequestException(
        'Токен восстановления обязателен',
      );
    }

    const policyError = passwordPolicyError(newPassword);
    if (policyError) throw new BadRequestException(policyError);

    const tokenHash =
      this.hashToken(token.trim());

    const resetToken =
      await this.prisma.passwordResetToken.findUnique({
        where: {
          tokenHash,
        },
      });

    if (
      !resetToken ||
      resetToken.usedAt
    ) {
      throw new BadRequestException(
        'Недействительный токен восстановления',
      );
    }

    if (
      resetToken.expiresAt <
      new Date()
    ) {
      throw new BadRequestException(
        'Срок действия токена восстановления истёк',
      );
    }

    const passwordHash =
      await bcrypt.hash(
        newPassword,
        12,
      );

    // Claim the one-time token atomically inside the same transaction that
    // updates the password. Two racing requests must never both succeed.
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.passwordResetToken.updateMany({
        where: {
          id: resetToken.id,
          tokenHash,
          usedAt: null,
          expiresAt: { gt: new Date() },
        },
        data: { usedAt: new Date() },
      });
      if (claimed.count !== 1) {
        throw new BadRequestException('Недействительный или использованный токен восстановления');
      }
      await tx.user.update({
        where: { id: resetToken.userId },
        data: { passwordHash },
      });
      await tx.refreshSession.updateMany({
        where: { userId: resetToken.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await tx.passwordResetToken.deleteMany({
        where: { userId: resetToken.userId, id: { not: resetToken.id } },
      });
    });

    return {
      success: true,
      message:
        'Пароль успешно изменён',
    };
  }
}

