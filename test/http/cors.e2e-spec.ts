import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';

import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/configure-app';
import { testAppConfig } from '../test-app-config';

const APP = 'https://app.example.com';
const LOCAL = 'http://localhost:5173';
const STRANGER = 'https://evil.example.com';
const ROUTE = '/api/v1/me';

const EXPOSED =
  'ETag,Location,Retry-After,RateLimit-Limit,RateLimit-Remaining,RateLimit-Reset,X-Request-Id';

describe('CORS', () => {
  const apps: NestExpressApplication[] = [];
  let closed: NestExpressApplication;
  let open: NestExpressApplication;

  const start = async (corsAllowedOrigins: string[]): Promise<NestExpressApplication> => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule.register(testAppConfig({ corsAllowedOrigins }))],
    }).compile();

    const created = moduleRef.createNestApplication<NestExpressApplication>();
    created.useLogger(false);
    configureApp(created);
    await created.init();
    apps.push(created);

    return created;
  };

  const preflight = (app: NestExpressApplication, origin: string) =>
    request(app.getHttpServer())
      .options(ROUTE)
      .set('Origin', origin)
      .set('Access-Control-Request-Method', 'PATCH')
      .set('Access-Control-Request-Headers', 'authorization,content-type,if-match');

  beforeAll(async () => {
    closed = await start([]);
    open = await start([APP, LOCAL]);
  });

  afterAll(async () => {
    await Promise.all(apps.map((each) => each.close()));
  });

  describe('with no origin allowed, as the API starts', () => {
    it('answers the page of another origin without letting its browser read the answer', async () => {
      const response = await request(closed.getHttpServer()).get(ROUTE).set('Origin', APP);

      expect(response.status).toBe(401);
      expect(response.headers).not.toHaveProperty('access-control-allow-origin');
      expect(response.headers).not.toHaveProperty('access-control-expose-headers');
    });

    it('answers a preflight as it answers any route it does not have', async () => {
      const response = await preflight(closed, APP);

      expect(response.status).toBe(404);
      expect(response.headers).not.toHaveProperty('access-control-allow-origin');
      expect(response.headers).not.toHaveProperty('access-control-allow-methods');
    });

    it('answers a caller that is not a browser page as before', async () => {
      const response = await request(closed.getHttpServer()).get('/health');

      expect(response.status).toBe(200);
      expect(response.headers).not.toHaveProperty('access-control-allow-origin');
    });
  });

  describe('with origins allowed', () => {
    it.each([APP, LOCAL])('lets a page of %s read the answer', async (origin) => {
      const response = await request(open.getHttpServer()).get(ROUTE).set('Origin', origin);

      expect(response.status).toBe(401);
      expect(response.headers['access-control-allow-origin']).toBe(origin);
      expect(response.headers.vary).toMatch(/\bOrigin\b/);
    });

    it('lets the page read the headers of the contract, which a browser hides by default', async () => {
      const response = await request(open.getHttpServer()).get(ROUTE).set('Origin', APP);

      expect(response.headers['access-control-expose-headers']).toBe(EXPOSED);
    });

    it('never lets the browser send cookies or its own credentials', async () => {
      const simple = await request(open.getHttpServer()).get(ROUTE).set('Origin', APP);
      const preflighted = await preflight(open, APP);

      expect(simple.headers).not.toHaveProperty('access-control-allow-credentials');
      expect(preflighted.headers).not.toHaveProperty('access-control-allow-credentials');
    });

    it.each([
      ['another origin', STRANGER],
      ['the same host over HTTP', 'http://app.example.com'],
      ['the same host on another port', 'https://app.example.com:8443'],
      ['a host that only starts the same', 'https://app.example.com.evil.example.com'],
      ['the origin null, of a sandboxed page', 'null'],
    ])('does not let a page of %s read the answer', async (_case, origin) => {
      const response = await request(open.getHttpServer()).get(ROUTE).set('Origin', origin);

      expect(response.status).toBe(401);
      expect(response.headers).not.toHaveProperty('access-control-allow-origin');
    });

    it('answers the preflight of an allowed origin with the methods and headers of the API', async () => {
      const response = await preflight(open, APP);

      expect(response.status).toBe(204);
      expect(response.headers).toMatchObject({
        'access-control-allow-origin': APP,
        'access-control-allow-methods': 'GET,POST,PATCH,DELETE',
        'access-control-allow-headers':
          'Authorization,Content-Type,If-Match,Idempotency-Key,X-Request-Id',
      });
      expect(response.text).toBe('');
    });

    it('allows no origin in the preflight of another origin', async () => {
      const response = await preflight(open, STRANGER);

      expect(response.headers).not.toHaveProperty('access-control-allow-origin');
    });

    it('does not count a preflight against the request limit', async () => {
      const before = await request(open.getHttpServer()).get(ROUTE).set('Origin', APP);
      const asked = await preflight(open, APP);
      const after = await request(open.getHttpServer()).get(ROUTE).set('Origin', APP);

      expect(asked.headers).not.toHaveProperty('ratelimit-remaining');
      expect(Number(after.headers['ratelimit-remaining'])).toBe(
        Number(before.headers['ratelimit-remaining']) - 1,
      );
    });
  });
});
