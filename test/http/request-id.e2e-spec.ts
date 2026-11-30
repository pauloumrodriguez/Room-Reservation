import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';

import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/configure-app';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

describe('X-Request-Id', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();

    app = moduleRef.createNestApplication();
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
