import '../contract/assert-response-contract';

import { JwtService } from '@nestjs/jwt';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request, { type Response } from 'supertest';

import { AppModule } from '../../src/app.module';
import type { AppConfig } from '../../src/config/app-config';
import { configureApp } from '../../src/configure-app';
import {
  ACCESS_TOKEN_AUDIENCE,
  ACCESS_TOKEN_ISSUER,
  JwtAccessTokenIssuer,
} from '../../src/modules/iam/infrastructure/jwt-access-token-issuer';
import type { Clock } from '../../src/shared/application/clock';
import { SystemClock } from '../../src/shared/infrastructure/system-clock';
import { recordResponsesAgainstContract } from '../contract/record-responses';
import { TEST_JWT_SECRET, testAppConfig } from '../test-app-config';

const ANA_ID = '01938f4e-8b6a-7c3d-9e2f-0a1b2c3d4e01';
const BRUNO_ID = '01938f4e-8b6a-7c3d-9e2f-0a1b2c3d4e02';
const ACME_ID = '01938f4e-8b6a-7c3d-9e2f-0a1b2c3d4e0a';

// A route that answers before reaching the database: 401 without a token, and 400 with
// one, as the id is not a UUID.
const ROUTE = '/api/v1/bookings/not-a-uuid';

interface Quota {
  limit: number;
  remaining: number;
  reset: number;
}

const quotaOf = (response: Response): Quota => ({
  limit: Number(response.headers['ratelimit-limit']),
  remaining: Number(response.headers['ratelimit-remaining']),
  reset: Number(response.headers['ratelimit-reset']),
});

const WINDOW = 60_000;

// The whole API, without a database, on a clock the tests move. Each test starts at the
// first instant of a window of its own, so no count leaks from the test before.
describe('Request limit', () => {
  const jwt = new JwtService({ secret: TEST_JWT_SECRET });
  let now = Date.parse('2030-06-01T12:00:00Z');
  const clock: Clock = { now: () => new Date(now) };
  const apps: NestExpressApplication[] = [];
  let app: NestExpressApplication;

  const start = async (overrides: Partial<AppConfig> = {}): Promise<NestExpressApplication> => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule.register(testAppConfig(overrides))],
    })
      .overrideProvider(SystemClock)
      .useValue(clock)
      .compile();

    const created = moduleRef.createNestApplication<NestExpressApplication>();
    created.useLogger(false);
    recordResponsesAgainstContract(created);
    configureApp(created);
    await created.init();
    apps.push(created);

    return created;
  };

  beforeAll(async () => {
    app = await start();
  });

  beforeEach(() => {
    now = (Math.floor(now / WINDOW) + 1) * WINDOW;
  });

  afterAll(async () => {
    await Promise.all(apps.map((each) => each.close()));
  });

  const tokenOf = (userId: string): Promise<string> =>
    new JwtAccessTokenIssuer(jwt).issue({ userId, role: 'EMPLOYEE', companyId: ACME_ID });

  const anonymously = (path = ROUTE): Promise<Response> => request(app.getHttpServer()).get(path);

  const as = async (userId: string): Promise<Response> =>
    await request(app.getHttpServer())
      .get(ROUTE)
      .auth(await tokenOf(userId), { type: 'bearer' });

  const times = async (count: number, call: () => Promise<Response>): Promise<Response[]> => {
    const responses: Response[] = [];

    for (let sent = 0; sent < count; sent += 1) {
      responses.push(await call());
    }

    return responses;
  };

  describe('on every route of /api/v1', () => {
    it('tells a caller without a token what is left of the limit of their address', async () => {
      const response = await anonymously();

      expect(response.status).toBe(401);
      expect(quotaOf(response)).toEqual({ limit: 60, remaining: 59, reset: 60 });
    });

    it('counts down with each request, and says how long until the window turns', async () => {
      await anonymously();
      now += 15_000;

      expect(quotaOf(await anonymously())).toEqual({ limit: 60, remaining: 58, reset: 45 });
    });

    it('counts a caller with a valid access token by user, with a higher limit', async () => {
      const response = await as(ANA_ID);

      expect(response.status).toBe(400);
      expect(quotaOf(response)).toEqual({ limit: 120, remaining: 119, reset: 60 });
    });

    it('counts each user on their own, and apart from the address they share', async () => {
      await times(3, () => as(ANA_ID));
      await times(2, () => anonymously());

      expect(quotaOf(await as(BRUNO_ID)).remaining).toBe(119);
      expect(quotaOf(await as(ANA_ID)).remaining).toBe(116);
      expect(quotaOf(await anonymously()).remaining).toBe(57);
    });

    it('counts by address the caller of a token that proves nothing', async () => {
      const ana = { sub: ANA_ID, role: 'EMPLOYEE', companyId: ACME_ID };
      const issued = { issuer: ACCESS_TOKEN_ISSUER, audience: ACCESS_TOKEN_AUDIENCE };
      const expired = await jwt.signAsync(ana, { ...issued, expiresIn: -60 });
      const forAnotherApi = await jwt.signAsync(ana, { expiresIn: 900 });
      const forged = await new JwtService({
        secret: 'someone-else-secret-of-enough-length',
      }).signAsync(ana, { ...issued, expiresIn: 900 });

      const responses = [
        await request(app.getHttpServer()).get(ROUTE).auth(expired, { type: 'bearer' }),
        await request(app.getHttpServer()).get(ROUTE).auth(forAnotherApi, { type: 'bearer' }),
        await request(app.getHttpServer()).get(ROUTE).auth(forged, { type: 'bearer' }),
        await request(app.getHttpServer())
          .get(ROUTE)
          .set('Authorization', 'Basic YW5hOnNlY3JldA=='),
      ];

      expect(responses.map((response) => response.status)).toEqual([401, 401, 401, 401]);
      expect(responses.map(quotaOf)).toEqual([
        { limit: 60, remaining: 59, reset: 60 },
        { limit: 60, remaining: 58, reset: 60 },
        { limit: 60, remaining: 57, reset: 60 },
        { limit: 60, remaining: 56, reset: 60 },
      ]);
    });

    it('also counts a request for a route that does not exist', async () => {
      const response = await anonymously('/api/v1/nowhere');

      expect(response.status).toBe(404);
      expect(quotaOf(response)).toEqual({ limit: 60, remaining: 59, reset: 60 });
    });

    it('counts a path in capital letters, which the router serves just the same', async () => {
      await anonymously();
      const response = await anonymously(ROUTE.toUpperCase());

      expect(response.status).toBe(401);
      expect(quotaOf(response).remaining).toBe(58);
    });

    it('answers 429 from request 121 of a user on', async () => {
      const allowed = await times(120, () => as(ANA_ID));
      now += 20_000;
      const refused = await as(ANA_ID);

      expect(allowed.map((response) => response.status)).toEqual(Array<number>(120).fill(400));
      expect(allowed.map((response) => quotaOf(response).remaining).at(-1)).toBe(0);
      expect(refused.status).toBe(429);
      expect(refused.headers['content-type']).toMatch(/^application\/problem\+json/);
      expect(refused.headers['retry-after']).toBe('40');
      expect(quotaOf(refused)).toEqual({ limit: 120, remaining: 0, reset: 40 });
      expect(refused.body).toEqual({
        type: 'https://docs.room-booking.dev/errors/too-many-requests',
        title: 'Too many requests',
        status: 429,
        code: 'TOO_MANY_REQUESTS',
        detail: 'Too many requests. Try again later.',
        instance: ROUTE,
        traceId: refused.headers['x-request-id'],
      });
    });

    it('answers 429 from request 61 of an address on, and still serves who has a token', async () => {
      const allowed = await times(60, () => anonymously());
      const refused = await anonymously();

      expect(allowed.map((response) => response.status)).toEqual(Array<number>(60).fill(401));
      expect(refused.status).toBe(429);
      expect(refused.body).toMatchObject({ code: 'TOO_MANY_REQUESTS' });
      expect((await as(ANA_ID)).status).toBe(400);
    });

    it('starts the count again when the window turns', async () => {
      await times(61, () => anonymously());
      now += 59_000;
      const lastSecond = await anonymously();
      now += 1_000;
      const nextWindow = await anonymously();

      expect(lastSecond.status).toBe(429);
      expect(lastSecond.headers['retry-after']).toBe('1');
      expect(nextWindow.status).toBe(401);
      expect(quotaOf(nextWindow)).toEqual({ limit: 60, remaining: 59, reset: 60 });
    });

    it('refuses a request over the limit before reading its body', async () => {
      const send = (): Promise<Response> =>
        request(app.getHttpServer())
          .post('/api/v1/auth/login')
          .set('Content-Type', 'application/json')
          .send('{ this is not JSON');

      const allowed = await times(60, send);
      const refused = await send();

      expect(allowed.at(-1)?.status).toBe(400);
      expect(refused.status).toBe(429);
    });
  });

  describe('outside /api/v1', () => {
    it.each(['/health', '/docs/openapi.json'])(
      '%s is not counted and carries no RateLimit header',
      async (path) => {
        const responses = await times(61, () => anonymously(path));

        expect(responses.map((response) => response.status)).toEqual(Array<number>(61).fill(200));
        expect(responses.at(-1)?.headers).not.toHaveProperty('ratelimit-limit');
        expect(quotaOf(await anonymously()).remaining).toBe(59);
      },
    );
  });

  describe('the address of the caller', () => {
    const from = (target: NestExpressApplication, forwardedFor: string): Promise<Response> =>
      request(target.getHttpServer()).get(ROUTE).set('X-Forwarded-For', forwardedFor);

    it('is the one of the connection when no proxy is trusted, whatever the request claims', async () => {
      const responses = [
        await from(app, '203.0.113.1'),
        await from(app, '203.0.113.2'),
        await from(app, '198.51.100.9, 203.0.113.3'),
      ];

      expect(responses.map((response) => quotaOf(response).remaining)).toEqual([59, 58, 57]);
    });

    it('is the last address of X-Forwarded-For behind one proxy: what the proxy saw', async () => {
      const behindProxy = await start({ trustProxyHops: 1 });

      const responses = [
        await from(behindProxy, '198.51.100.1, 203.0.113.7'),
        await from(behindProxy, '198.51.100.2, 203.0.113.7'),
        await from(behindProxy, '203.0.113.7'),
        await from(behindProxy, '203.0.113.7, 198.51.100.1'),
      ];

      // Three requests of 203.0.113.7, which forged a different address in two of them,
      // and one of 198.51.100.1.
      expect(responses.map((response) => quotaOf(response).remaining)).toEqual([59, 58, 57, 59]);
    });
  });
});
