import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';

import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/configure-app';
import { testAppConfig } from '../test-app-config';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

describe('X-Request-Id', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule.register(testAppConfig())],
    }).compile();

    app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('creates an id when the request has none', async () => {
    const response = await request(app.getHttpServer()).get('/health');

    expect(response.headers['x-request-id']).toMatch(UUID);
  });

  it('returns the id the caller sent', async () => {
    const response = await request(app.getHttpServer())
      .get('/health')
      .set('X-Request-Id', 'checkout-42.retry_1');

    expect(response.headers['x-request-id']).toBe('checkout-42.retry_1');
  });

  it('replaces an id that is not safe to send back', async () => {
    const response = await request(app.getHttpServer())
      .get('/health')
      .set('X-Request-Id', '<script>alert(1)</script>');

    expect(response.headers['x-request-id']).toMatch(UUID);
  });

  it('replaces an id longer than 128 characters', async () => {
    const response = await request(app.getHttpServer())
      .get('/health')
      .set('X-Request-Id', 'a'.repeat(129));

    expect(response.headers['x-request-id']).toMatch(UUID);
  });
});
