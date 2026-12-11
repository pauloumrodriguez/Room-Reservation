import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type { App } from 'supertest/types';

import { AppModule } from '../../src/app.module';
import type { AppConfig } from '../../src/config/app-config';
import { configureApp } from '../../src/configure-app';
import { JwtAccessTokenIssuer } from '../../src/modules/iam/infrastructure/jwt-access-token-issuer';
import type { Clock } from '../../src/shared/application/clock';
import type { Actor } from '../../src/shared/domain/actor';
import { SystemClock } from '../../src/shared/infrastructure/system-clock';
import { recordResponsesAgainstContract } from '../contract/record-responses';
import { TEST_JWT_SECRET, testAppConfig } from '../test-app-config';
import { apiDatabaseUrl } from './test-database-url';

// The server clock of every integration test. The dates the tests book are fixed, so
// "now" is fixed too: the suite gives the same answers whatever day it runs.
export const NOW = new Date('2030-06-01T12:00:00Z');

const fixedClock: Clock = { now: () => new Date(NOW) };

// The whole API, as main.ts builds it, signed in to the test database as app_api and on
// the fixed clock. Every response is also checked against the OpenAPI document (test/contract).
export async function startApp(config: Partial<AppConfig> = {}): Promise<INestApplication<App>> {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule.register(testAppConfig({ databaseUrl: apiDatabaseUrl(), ...config }))],
  })
    .overrideProvider(SystemClock)
    .useValue(fixedClock)
    .compile();

  const app = moduleRef.createNestApplication<NestExpressApplication>();
  app.useLogger(false);
  recordResponsesAgainstContract(app);
  configureApp(app);
  await app.init();

  return app;
}

// The access token a login would give, without paying for Argon2 for every caller.
export async function accessTokenFor(actor: Actor): Promise<string> {
  const issuer = new JwtAccessTokenIssuer(new JwtService({ secret: TEST_JWT_SECRET }));

  return await issuer.issue({ userId: actor.id, role: actor.role, companyId: actor.companyId });
}
