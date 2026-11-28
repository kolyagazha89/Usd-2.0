import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';

import { AuthController } from './auth.controller';
import {ProfileLinksController,AdminProfileLinksController} from './profile-links.controller';
import {ProfileLinksService} from './profile-links.service';
import {HistoricalEmailReconciliationService} from './historical-email-reconciliation.service';
import {ProfileMergeService} from './profile-merge.service';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './jwt-auth.guard';
import { RolesGuard } from './roles.guard';

import { PrismaModule } from '../prisma/prisma.module';
import { MailModule } from '../mail/mail.module';
import { PrismaService } from '../prisma/prisma.service';
import { LOGIN_ATTEMPT_STORE, LoginAttemptLimiter } from './login-attempt-limiter';
import { PostgresLoginAttemptLimiter } from './postgres-login-attempt-limiter';

@Module({
  imports: [
    PrismaModule,
    MailModule,

    JwtModule.register({
      secret: process.env.JWT_SECRET,
      signOptions: {
        expiresIn: '15m',
        issuer: process.env.JWT_ISSUER ?? 'usd-2.0-api',
        audience: process.env.JWT_AUDIENCE ?? 'usd-2.0-client',
      },
    }),
  ],

  controllers: [
    AuthController,
    ProfileLinksController,
    AdminProfileLinksController,
  ],

  providers: [
    // The LAN journal and signed return package must not carry auth throttles.
    // Keep the local limiter until the venue-specific schema/role upgrade is reviewed.
    { provide: LOGIN_ATTEMPT_STORE, inject: [PrismaService], useFactory: (db: PrismaService) =>
      process.env.USD_VENUE_LAN_MODE === 'true'
        ? new LoginAttemptLimiter()
        : new PostgresLoginAttemptLimiter(db, process.env.JWT_SECRET ?? '') },
    AuthService,
    ProfileLinksService,
    HistoricalEmailReconciliationService,
    ProfileMergeService,
    JwtAuthGuard,
    RolesGuard,
  ],

  exports: [
    AuthService,
    JwtAuthGuard,
    RolesGuard,
  ],
})
export class AuthModule {}