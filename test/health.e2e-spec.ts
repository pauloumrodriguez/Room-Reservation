import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';

import { AppModule } from '../src/app.module';
import { configureApp } from '../src/configure-app';
import { testAppConfig } from './test-app-config';

describe('GET /health', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      // The database is never reached: /health does not query it, and the guard
      // refuses /me before any query.
      imports: [AppModule.register(testAppConfig())],
    }).compile();

    app = moduleRef.createNestApplication<NestExpressApplication>();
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
