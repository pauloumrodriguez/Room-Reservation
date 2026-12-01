import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';

import { AppModule } from '../src/app.module';
import { configureApp } from '../src/configure-app';

describe('GET /health', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      // The database is never reached: /health does not query it, and the guard
      // refuses /me before any query.
      imports: [
        AppModule.register({
          port: 0,
          databaseUrl: 'postgresql://unused:unused@localhost:1/unused',
          jwtSecret: 'a-secret-for-the-e2e-tests-only-32+',
        }),
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('returns 200 with status ok', async () => {
    const response = await request(app.getHttpServer()).get('/health');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'ok' });
  });

  it('needs no access token, unlike every other route', async () => {
    const health = await request(app.getHttpServer()).get('/health');
    const me = await request(app.getHttpServer()).get('/api/v1/me');

    expect(health.status).toBe(200);
    expect(me.status).toBe(401);
  });

  it('is not under the /api/v1 prefix', async () => {
    const response = await request(app.getHttpServer()).get('/api/v1/health');

    expect(response.status).toBe(404);
  });
});
