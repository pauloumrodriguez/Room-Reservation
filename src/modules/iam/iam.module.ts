import { Module } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';

import type { AppConfig } from '../../config/app-config';
import { APP_CONFIG } from '../../config/app-config.module';
import { TenantDatabase } from '../../shared/infrastructure/database/tenant-database';
import { TenantContextInterceptor } from '../../shared/infrastructure/http/tenant-context.interceptor';
import { SystemClock } from '../../shared/infrastructure/system-clock';
import { UuidV7Generator } from '../../shared/infrastructure/uuid-v7-generator';
import { ReleaseUpcomingBookings } from '../booking/application/release-upcoming-bookings';
import { BookingModule } from '../booking/booking.module';
import { CreateCompanyHandler } from './application/commands/create-company.handler';
import { CreateUserHandler } from './application/commands/create-user.handler';
import { DeactivateCompanyHandler } from './application/commands/deactivate-company.handler';
import { DeactivateUserHandler } from './application/commands/deactivate-user.handler';
import { LoginHandler } from './application/commands/login.handler';
import { LogoutHandler } from './application/commands/logout.handler';
import { RefreshSessionHandler } from './application/commands/refresh-session.handler';
import { GetCompanyHandler } from './application/queries/get-company.handler';
import { GetCurrentUserHandler } from './application/queries/get-current-user.handler';
import { GetUserHandler } from './application/queries/get-user.handler';
import { ListCompaniesHandler } from './application/queries/list-companies.handler';
import { ListCompanyUsersHandler } from './application/queries/list-company-users.handler';
import { SessionTokens } from './application/session-tokens';
import { Argon2PasswordHasher } from './infrastructure/argon2-password-hasher';
import { AccessTokenGuard } from './infrastructure/http/access-token.guard';
import { AuthController } from './infrastructure/http/auth.controller';
import { CompaniesController } from './infrastructure/http/companies.controller';
import { CompanyUsersController } from './infrastructure/http/company-users.controller';
import { MeController } from './infrastructure/http/me.controller';
import { RolesGuard } from './infrastructure/http/roles.guard';
import { JwtAccessTokenIssuer } from './infrastructure/jwt-access-token-issuer';
import { PrismaAuthUserReader } from './infrastructure/prisma-auth-user-reader';
import { PrismaCompanyReader } from './infrastructure/prisma-company-reader';
import { PrismaCompanyRepository } from './infrastructure/prisma-company.repository';
import { PrismaLoginAttemptLimiter } from './infrastructure/prisma-login-attempt-limiter';
import { PrismaRefreshTokenStore } from './infrastructure/prisma-refresh-token.store';
import { PrismaUserProfileReader } from './infrastructure/prisma-user-profile-reader';
import { PrismaUserReader } from './infrastructure/prisma-user-reader';
import { PrismaUserRepository } from './infrastructure/prisma-user.repository';
import { RandomRefreshTokenGenerator } from './infrastructure/random-refresh-token-generator';

// The application classes know nothing about Nest, so each one is built here by hand.
// The module also installs, for the whole API, the guards that check the access token
// and then the role, and the interceptor that runs each request inside the caller's
// tenant. TenantDatabase is the unit of work of the deactivation cascades.
@Module({
  imports: [BookingModule],
  controllers: [AuthController, MeController, CompaniesController, CompanyUsersController],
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
    { provide: UuidV7Generator, useFactory: () => new UuidV7Generator() },
    { provide: Argon2PasswordHasher, useFactory: () => new Argon2PasswordHasher() },
    {
      provide: PrismaLoginAttemptLimiter,
      useFactory: (database: TenantDatabase) => new PrismaLoginAttemptLimiter(database),
      inject: [TenantDatabase],
    },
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
      useFactory: (jwt: JwtService, ids: UuidV7Generator) =>
        new SessionTokens(ids, new RandomRefreshTokenGenerator(), new JwtAccessTokenIssuer(jwt)),
      inject: [JwtService, UuidV7Generator],
    },
    {
      provide: LoginHandler,
      useFactory: (
        users: PrismaAuthUserReader,
        passwords: Argon2PasswordHasher,
        limiter: PrismaLoginAttemptLimiter,
        refreshTokens: PrismaRefreshTokenStore,
        sessionTokens: SessionTokens,
        clock: SystemClock,
      ) => new LoginHandler(users, passwords, limiter, refreshTokens, sessionTokens, clock),
      inject: [
        PrismaAuthUserReader,
        Argon2PasswordHasher,
        PrismaLoginAttemptLimiter,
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
    {
      provide: PrismaCompanyRepository,
      useFactory: (database: TenantDatabase) => new PrismaCompanyRepository(database),
      inject: [TenantDatabase],
    },
    {
      provide: PrismaUserRepository,
      useFactory: (database: TenantDatabase) => new PrismaUserRepository(database),
      inject: [TenantDatabase],
    },
    {
      provide: PrismaCompanyReader,
      useFactory: (database: TenantDatabase) => new PrismaCompanyReader(database),
      inject: [TenantDatabase],
    },
    {
      provide: PrismaUserReader,
      useFactory: (database: TenantDatabase) => new PrismaUserReader(database),
      inject: [TenantDatabase],
    },
    {
      provide: CreateCompanyHandler,
      useFactory: (
        database: TenantDatabase,
        companies: PrismaCompanyRepository,
        clock: SystemClock,
        ids: UuidV7Generator,
      ) => new CreateCompanyHandler(database, companies, clock, ids),
      inject: [TenantDatabase, PrismaCompanyRepository, SystemClock, UuidV7Generator],
    },
    {
      provide: DeactivateCompanyHandler,
      useFactory: (
        database: TenantDatabase,
        companies: PrismaCompanyRepository,
        users: PrismaUserRepository,
        refreshTokens: PrismaRefreshTokenStore,
        bookings: ReleaseUpcomingBookings,
        clock: SystemClock,
      ) => new DeactivateCompanyHandler(database, companies, users, refreshTokens, bookings, clock),
      inject: [
        TenantDatabase,
        PrismaCompanyRepository,
        PrismaUserRepository,
        PrismaRefreshTokenStore,
        ReleaseUpcomingBookings,
        SystemClock,
      ],
    },
    {
      provide: CreateUserHandler,
      useFactory: (
        database: TenantDatabase,
        companies: PrismaCompanyRepository,
        users: PrismaUserRepository,
        passwords: Argon2PasswordHasher,
        clock: SystemClock,
        ids: UuidV7Generator,
      ) => new CreateUserHandler(database, companies, users, passwords, clock, ids),
      inject: [
        TenantDatabase,
        PrismaCompanyRepository,
        PrismaUserRepository,
        Argon2PasswordHasher,
        SystemClock,
        UuidV7Generator,
      ],
    },
    {
      provide: DeactivateUserHandler,
      useFactory: (
        database: TenantDatabase,
        users: PrismaUserRepository,
        refreshTokens: PrismaRefreshTokenStore,
        bookings: ReleaseUpcomingBookings,
        clock: SystemClock,
      ) => new DeactivateUserHandler(database, users, refreshTokens, bookings, clock),
      inject: [
        TenantDatabase,
        PrismaUserRepository,
        PrismaRefreshTokenStore,
        ReleaseUpcomingBookings,
        SystemClock,
      ],
    },
    {
      provide: ListCompaniesHandler,
      useFactory: (companies: PrismaCompanyReader) => new ListCompaniesHandler(companies),
      inject: [PrismaCompanyReader],
    },
    {
      provide: GetCompanyHandler,
      useFactory: (companies: PrismaCompanyReader) => new GetCompanyHandler(companies),
      inject: [PrismaCompanyReader],
    },
    {
      provide: ListCompanyUsersHandler,
      useFactory: (companies: PrismaCompanyReader, users: PrismaUserReader) =>
        new ListCompanyUsersHandler(companies, users),
      inject: [PrismaCompanyReader, PrismaUserReader],
    },
    {
      provide: GetUserHandler,
      useFactory: (users: PrismaUserReader) => new GetUserHandler(users),
      inject: [PrismaUserReader],
    },
    // Global guards run in this order: first who is calling, then whether their role may.
    { provide: APP_GUARD, useClass: AccessTokenGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_INTERCEPTOR, useClass: TenantContextInterceptor },
  ],
})
export class IamModule {}
