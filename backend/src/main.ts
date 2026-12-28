import {operationalMetrics} from './system-health/operational-metrics';
import type {AuthenticatedRequest} from './auth/authenticated-request';
import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';

import { AppModule } from './app.module';
import { PrismaService } from './prisma/prisma.service';
import { createVenueSyncBodyGuard } from './common/security/venue-sync-body-guard';
import { JwtAuthGuard } from './auth/jwt-auth.guard';
import { RolesGuard } from './auth/roles.guard';
import {
  DEFAULT_REQUEST_BODY_LIMIT,
  DEFAULT_TRUST_PROXY_HOPS,
} from './common/security/security.constants';
import { SecurityMiddleware } from './common/security/security.middleware';
import { withApprovedUsdApexOrigin } from './common/security/public-origin-policy';
import { validAuthInput } from './common/security/auth-input';
import { permitsAuthOrigin } from './common/security/auth-origin';
import { assertSyntheticCandidate } from './common/staging-candidate';

async function bootstrap() {
  assertSyntheticCandidate(process.env);
  const isProduction = process.env.NODE_ENV === 'production';

  const jwtSecret = process.env.JWT_SECRET;
  if (!jwtSecret || Buffer.byteLength(jwtSecret, 'utf8') < 32) {
    throw new Error('JWT_SECRET должен быть задан и содержать минимум 32 байта');
  }

  if (isProduction && process.env.AUTH_COOKIE_SECURE !== 'true') {
    throw new Error('AUTH_COOKIE_SECURE=true обязателен в production');
  }

  if (isProduction) {
    const requiredStorage = [
      'S3_ENDPOINT',
      'S3_BUCKET',
      'S3_ACCESS_KEY_ID',
      'S3_SECRET_ACCESS_KEY',
    ];
    for (const name of requiredStorage) {
      if (!process.env[name]) throw new Error(name + ' должен быть задан в production');
    }
  }

  const configuredCorsOrigins = (
    process.env.CORS_ORIGINS ??
    (isProduction ? '' : 'http://localhost:3000,http://localhost:5173')
  )
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  const corsOrigins = withApprovedUsdApexOrigin(configuredCorsOrigins, isProduction);

  if (isProduction && corsOrigins.length === 0) {
    throw new Error('CORS_ORIGINS должен быть задан в production');
  }

  const trustProxyHops = Number(
    process.env.TRUST_PROXY_HOPS ?? DEFAULT_TRUST_PROXY_HOPS,
  );

  if (
    !Number.isInteger(trustProxyHops) ||
    trustProxyHops < 0 ||
    trustProxyHops > 10
  ) {
    throw new Error('TRUST_PROXY_HOPS должен быть целым числом от 0 до 10');
  }

  const app = await NestFactory.create(AppModule, {
    bodyParser: false,
  });

  const expressApp = app.getHttpAdapter().getInstance();
  expressApp.disable('x-powered-by');
  expressApp.set('trust proxy', trustProxyHops);

  // Aggregate completed HTTP responses only; no URLs, IPs, tokens or user identifiers are persisted.
  expressApp.use((request:Request,response:Response,next:NextFunction)=>{
    if(process.env.USD_VENUE_LAN_MODE!=='true'&&request.method!=='OPTIONS'&&!/^\/admin\/system-health(?:\/|$)/i.test(request.path)){
      const start=performance.now();
      response.once('finish',()=>operationalMetrics.record(response.statusCode,performance.now()-start,(request as AuthenticatedRequest).user?.sub));
    }
    next();
  });
  const securityMiddleware = new SecurityMiddleware(corsOrigins);
  expressApp.use((request: Request, response: Response, next: NextFunction) =>
    securityMiddleware.use(request, response, next),
  );

  // 25,000 signed venue operations can exceed the ordinary 5 MiB limit.
  // Admit only an exact POST route with a live capability before large parsing;
  // all other methods/paths remain under the ordinary parser limit.
  expressApp.post('/stages/venue/sync',
    createVenueSyncBodyGuard(app.get(PrismaService)),
    express.json({limit:'44mb',strict:true}));
  expressApp.use(
    express.json({
      limit:
        process.env.REQUEST_BODY_LIMIT ??
        DEFAULT_REQUEST_BODY_LIMIT,
      strict: true,
    }),
  );

  expressApp.use(
    express.urlencoded({
      extended: false,
      limit: '100kb',
    }),
  );

  expressApp.use(
    express.raw({
      type: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
      limit: '10mb',
    }),
  );

  app.use(cookieParser());

  app.use((request: Request, response: Response, next: NextFunction) => {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('X-Frame-Options', 'DENY');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader(
      'Permissions-Policy',
      'camera=(self), microphone=(), geolocation=()',
    );
    response.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    );

    if (isProduction) {
      response.setHeader(
        'Strict-Transport-Security',
        'max-age=31536000; includeSubDomains',
      );
    }

    next();
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  app.useGlobalGuards(
    app.get(JwtAuthGuard),
    app.get(RolesGuard),
  );

  app.enableCors({
    origin: corsOrigins,
    credentials: true,
    methods: [
      'GET',
      'HEAD',
      'OPTIONS',
      'POST',
      'PUT',
      'PATCH',
      'DELETE',
    ],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'X-CSRF-Token',
      'X-Upload-Token',
    ],
    maxAge: 86400,
  });

  const trustedOrigins = withApprovedUsdApexOrigin(
    (process.env.CSRF_TRUSTED_ORIGINS ?? '')
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
    isProduction,
  );

  if (isProduction && trustedOrigins.length === 0) {
    throw new Error('CSRF_TRUSTED_ORIGINS должен быть задан в production');
  }

  const authOrigins = trustedOrigins.length ? trustedOrigins : corsOrigins;
  app.use((request: Request, response: Response, next: NextFunction) => {
    if (!validAuthInput(request.path, request.body, request.headers.cookie, process.env.AUTH_COOKIE_NAME ?? 'usd_refresh_token')) {
      response.status(400).json({ statusCode: 400, message: 'Некорректный запрос авторизации' });
      return;
    }
    if (!permitsAuthOrigin(request.method, request.path, request.get('Origin'), request.get('Sec-Fetch-Site'), authOrigins)) {
      response.status(403).json({ statusCode: 403, message: 'Недопустимый источник запроса' });
      return;
    }
    next();
  });

  const server = await app.listen(process.env.PORT ?? 3000);
  server.requestTimeout = 30000;
  server.headersTimeout = 10000;
  server.keepAliveTimeout = 5000;
}

void bootstrap();
