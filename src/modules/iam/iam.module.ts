import { Module } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';

import type { AppConfig } from '../../config/app-config';
import { APP_CONFIG } from '../../config/app-config.module';
import { TenantDatabase } from '../../shared/infrastructure/database/tenant-database';
import { TenantContextInterceptor } from '../../shared/infrastructure/http/tenant-context.interceptor';
import { SystemClock } from '../../shared/infrastructure/system-clock';
import { UuidV7Generator } from '../../shared/infrastructure/uuid-v7-generator';
import { LoginHandler } from './application/commands/login.handler';
import { LogoutHandler } from './application/commands/logout.handler';
import { RefreshSessionHandler } from './application/commands/refresh-session.handler';
import { GetCurrentUserHandler } from './application/queries/get-current-user.handler';
import { SessionTokens } from './application/session-tokens';
import { Argon2PasswordHasher } from './infrastructure/argon2-password-hasher';
import { AccessTokenGuard } from './infrastructure/http/access-token.guard';
import { AuthController } from './infrastructure/http/auth.controller';
import { MeController } from './infrastructure/http/me.controller';
import { InMemoryLoginAttemptLimiter } from './infrastructure/in-memory-login-attempt-limiter';
import { JwtAccessTokenIssuer } from './infrastructure/jwt-access-token-issuer';
import { PrismaAuthUserReader } from './infrastructure/prisma-auth-user-reader';
import { PrismaRefreshTokenStore } from './infrastructure/prisma-refresh-token.store';
import { PrismaUserProfileReader } from './infrastructure/prisma-user-profile-reader';
import { RandomRefreshTokenGenerator } from './infrastructure/random-refresh-token-generator';

// The application classes know nothing about Nest, so each one is built here by hand.
// The module also installs, for the whole API, the guard that checks access tokens
// and the interceptor that runs each request inside the caller's tenant.
@Module({
  controllers: [AuthController, MeController],
  providers: [
    {
      provide: JwtService,
      useFactory: (config: AppConfig) =>
        new JwtService({
          secret: config.jwtSecret,
          signOptions: { algorithm: 'HS256' },
          verifyOptions: { algorithms: ['HS256'] },
        }),
      inject: [APP_CONFIG],
    },
    { provide: SystemClock, useFactory: () => new SystemClock() },
    { provide: Argon2PasswordHasher, useFactory: () => new Argon2PasswordHasher() },
    { provide: InMemoryLoginAttemptLimiter, useFactory: () => new InMemoryLoginAttemptLimiter() },
    {
      provide: PrismaAuthUserReader,
      useFactory: (database: TenantDatabase) => new PrismaAuthUserReader(database),
      inject: [TenantDatabase],
    },
    {
      provide: PrismaRefreshTokenStore,
      useFactory: (database: TenantDatabase) => new PrismaRefreshTokenStore(database),
      inject: [TenantDatabase],
    },
    {
      provide: PrismaUserProfileReader,
      useFactory: (database: TenantDatabase) => new PrismaUserProfileReader(database),
      inject: [TenantDatabase],
    },
    {
      provide: SessionTokens,
      useFactory: (jwt: JwtService) =>
        new SessionTokens(
          new UuidV7Generator(),
          new RandomRefreshTokenGenerator(),
          new JwtAccessTokenIssuer(jwt),
        ),
      inject: [JwtService],
    },
    {
      provide: LoginHandler,
      useFactory: (
        users: PrismaAuthUserReader,
        passwords: Argon2PasswordHasher,
        limiter: InMemoryLoginAttemptLimiter,
        refreshTokens: PrismaRefreshTokenStore,
        sessionTokens: SessionTokens,
        clock: SystemClock,
      ) => new LoginHandler(users, passwords, limiter, refreshTokens, sessionTokens, clock),
      inject: [
        PrismaAuthUserReader,
        Argon2PasswordHasher,
        InMemoryLoginAttemptLimiter,
        PrismaRefreshTokenStore,
        SessionTokens,
        SystemClock,
      ],
    },
    {
      provide: RefreshSessionHandler,
      useFactory: (
        users: PrismaAuthUserReader,
        refreshTokens: PrismaRefreshTokenStore,
        sessionTokens: SessionTokens,
        clock: SystemClock,
      ) => new RefreshSessionHandler(users, refreshTokens, sessionTokens, clock),
      inject: [PrismaAuthUserReader, PrismaRefreshTokenStore, SessionTokens, SystemClock],
    },
    {
      provide: LogoutHandler,
      useFactory: (refreshTokens: PrismaRefreshTokenStore, clock: SystemClock) =>
        new LogoutHandler(refreshTokens, clock),
      inject: [PrismaRefreshTokenStore, SystemClock],
    },
    {
      provide: GetCurrentUserHandler,
      useFactory: (profiles: PrismaUserProfileReader) => new GetCurrentUserHandler(profiles),
      inject: [PrismaUserProfileReader],
    },
    { provide: APP_GUARD, useClass: AccessTokenGuard },
    { provide: APP_INTERCEPTOR, useClass: TenantContextInterceptor },
  ],
})
export class IamModule {}
