import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import type { App } from 'supertest/types';

import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/configure-app';
import type { Clock } from '../../src/shared/application/clock';
import type { Actor } from '../../src/shared/domain/actor';
import { SystemClock } from '../../src/shared/infrastructure/system-clock';
import { recordResponsesAgainstContract } from '../contract/record-responses';
import { apiDatabaseUrl } from './test-database-url';

const JWT_SECRET = 'a-secret-for-the-integration-tests-only';

// The server clock of every integration test. The dates the tests book are fixed, so
// "now" is fixed too: the suite gives the same answers whatever day it runs.
export const NOW = new Date('2030-06-01T12:00:00Z');

const fixedClock: Clock = { now: () => new Date(NOW) };

// The whole API, as main.ts builds it, signed in to the test database as app_api and on
// the fixed clock. Every response is also checked against the OpenAPI document (test/contract).
export async function startApp(): Promise<INestApplication<App>> {
  const moduleRef = await Test.createTestingModule({
    imports: [
      AppModule.register({ port: 0, databaseUrl: apiDatabaseUrl(), jwtSecret: JWT_SECRET }),
    ],
  })
    .overrideProvider(SystemClock)
    .useValue(fixedClock)
    .compile();

  const app = moduleRef.createNestApplication<INestApplication<App>>();
  app.useLogger(false);
  configureApp(app);
  recordResponsesAgainstContract(app);
  await app.init();

  return app;
}

// The access token a login would give, without paying for Argon2 for every caller.
export async function accessTokenFor(actor: Actor): Promise<string> {
  return await new JwtService({ secret: JWT_SECRET }).signAsync(
    { sub: actor.id, role: actor.role, companyId: actor.companyId },
    { expiresIn: 900 },
  );
}
