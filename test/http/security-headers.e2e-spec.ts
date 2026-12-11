import { Controller, Get } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';

import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/configure-app';
import { Public } from '../../src/shared/infrastructure/http/public.decorator';
import {
  REQUEST_LIMITS,
  type RequestLimits,
} from '../../src/shared/infrastructure/http/request-limit.middleware';
import { testAppConfig } from '../test-app-config';

// A route that exists only in this test: a 200 with a JSON body under the prefix of the API.
@Public()
@Controller('probe')
class ProbeController {
  @Get()
  probe(): { ok: boolean } {
    return { ok: true };
  }
}

const SECURITY_HEADERS = {
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-resource-policy': 'same-origin',
  'origin-agent-cluster': '?1',
  'x-dns-prefetch-control': 'off',
  'x-download-options': 'noopen',
  'x-permitted-cross-domain-policies': 'none',
  'x-xss-protection': '0',
};

// Nothing may be loaded, framed or submitted from a response of the API: it is data.
const API_POLICY = "default-src 'none';base-uri 'none';form-action 'none';frame-ancestors 'none'";

// What Swagger UI needs, and no more: its own scripts and styles, the two style blocks
// written in its page, its images and calls to the API it documents.
const DOCS_POLICY = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join(';');

describe('Security headers', () => {
  const apps: NestExpressApplication[] = [];
  let app: NestExpressApplication;

  const start = async (limits: RequestLimits = REQUEST_LIMITS): Promise<NestExpressApplication> => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule.register(testAppConfig())],
      controllers: [ProbeController],
    }).compile();

    const created = moduleRef.createNestApplication<NestExpressApplication>();
    created.useLogger(false);
    configureApp(created, limits);
    await created.init();
    apps.push(created);

    return created;
  };

  beforeAll(async () => {
    app = await start();
  });

  afterAll(async () => {
    await Promise.all(apps.map((each) => each.close()));
  });

  describe('in every response', () => {
    it.each([
      ['a route of the API', '/api/v1/probe', 200],
      ['a route that refuses the caller', '/api/v1/me', 401],
      ['a route the API does not have', '/api/v1/nowhere', 404],
      ['the health check', '/health', 200],
      ['the page of the documentation', '/docs', 200],
      ['the OpenAPI document', '/docs/openapi.json', 200],
      ['a path outside the API', '/nowhere', 404],
    ])('come with %s', async (_case, path, status) => {
      const response = await request(app.getHttpServer()).get(path);

      expect(response.status).toBe(status);
      expect(response.headers).toMatchObject(SECURITY_HEADERS);
      expect(response.headers).toHaveProperty('content-security-policy');
      expect(response.headers).not.toHaveProperty('x-powered-by');
    });

    it('come with the refusal of a request over the limit', async () => {
      const strict = await start({ ...REQUEST_LIMITS, perAddress: 1 });
      await request(strict.getHttpServer()).get('/api/v1/probe');

      const response = await request(strict.getHttpServer()).get('/api/v1/probe');

      expect(response.status).toBe(429);
      expect(response.headers).toMatchObject({
        ...SECURITY_HEADERS,
        'content-security-policy': API_POLICY,
        'cache-control': 'no-store',
      });
    });
  });

  describe('Content-Security-Policy', () => {
    it.each(['/api/v1/probe', '/api/v1/me', '/api/v1/nowhere', '/health'])(
      'lets nothing be loaded from %s',
      async (path) => {
        const response = await request(app.getHttpServer()).get(path);

        expect(response.headers['content-security-policy']).toBe(API_POLICY);
      },
    );

    it.each(['/nowhere', '/docsx'])(
      'lets nothing be loaded from %s, a path nothing serves, in the words of Express',
      async (path) => {
        const response = await request(app.getHttpServer()).get(path);

        expect(response.status).toBe(404);
        expect(response.headers['content-security-policy']).toBe("default-src 'none'");
        expect(response.headers['x-frame-options']).toBe('DENY');
      },
    );

    it.each(['/docs', '/docs/', '/DOCS', '/docs/swagger-ui-init.js', '/docs/swagger-ui.css'])(
      'lets %s load what Swagger UI needs, from the API itself',
      async (path) => {
        const response = await request(app.getHttpServer()).get(path);

        expect(response.status).toBe(200);
        expect(response.headers['content-security-policy']).toBe(DOCS_POLICY);
      },
    );

    it('fits the page of the documentation: every script and style sheet comes from a file of the API', async () => {
      const page = (await request(app.getHttpServer()).get('/docs')).text;
      const scripts = [...page.matchAll(/<script\b([^>]*)>/g)].map(([, attributes]) => attributes);
      const sheets = [...page.matchAll(/<link\b[^>]*rel="stylesheet"[^>]*>/g)].map(([tag]) => tag);

      expect(scripts.length).toBeGreaterThan(0);
      expect(scripts.every((attributes) => /\bsrc="\.\/docs\//.test(attributes ?? ''))).toBe(true);
      expect(sheets.length).toBeGreaterThan(0);
      expect(sheets.every((tag) => /\bhref="\.\/docs\//.test(tag))).toBe(true);
      expect(page).not.toMatch(/\son[a-z]+=/i);
    });
  });

  describe('caching', () => {
    it.each([
      ['an answer', '/api/v1/probe', 200],
      ['a refusal', '/api/v1/me', 401],
      ['a route the API does not have', '/api/v1/nowhere', 404],
    ])('forbids keeping %s of the API', async (_case, path, status) => {
      const response = await request(app.getHttpServer()).get(path);

      expect(response.status).toBe(status);
      expect(response.headers['cache-control']).toBe('no-store');
    });

    it('leaves the rules of caching of what is outside the API alone', async () => {
      const health = await request(app.getHttpServer()).get('/health');
      const page = await request(app.getHttpServer()).get('/docs');

      expect(health.headers).not.toHaveProperty('cache-control');
      expect(page.headers).not.toHaveProperty('cache-control');
    });

    it.each(['/api/v1/probe', '/health', '/docs/openapi.json'])(
      'no longer tags the body of %s, which no route asked for',
      async (path) => {
        const response = await request(app.getHttpServer()).get(path);

        expect(response.status).toBe(200);
        expect(response.headers).not.toHaveProperty('etag');
      },
    );
  });
});
