import { JwtService } from '@nestjs/jwt';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';

import { AppModule } from '../../../src/app.module';
import type { AppConfig } from '../../../src/config/app-config';
import { configureApp } from '../../../src/configure-app';
import type { PrismaClient } from '../../../src/generated/prisma/client';
import { Argon2PasswordHasher } from '../../../src/modules/iam/infrastructure/argon2-password-hasher';
import {
  ACCESS_TOKEN_AUDIENCE,
  ACCESS_TOKEN_ISSUER,
} from '../../../src/modules/iam/infrastructure/jwt-access-token-issuer';
import { REQUEST_LIMITS } from '../../../src/shared/infrastructure/http/request-limit.middleware';
import { TEST_JWT_SECRET, testAppConfig } from '../../test-app-config';
import { ACME_ID, ACME_ORGANIZER_ID, BUILDING_ADMIN_ID, seedBuilding } from '../seed';
import { clearDatabase, connect } from '../test-database';
import { apiDatabaseUrl } from '../test-database-url';

const PASSWORD = 'correct horse battery staple';
const ANA_EMAIL = 'ana.acme@example.com';
const ADMIN_EMAIL = 'building.admin@example.com';

// What a login signs for Ana, and what it signs into every token besides the claims.
const ORGANIZER_CLAIMS = { sub: ACME_ORGANIZER_ID, role: 'EMPLOYEE', companyId: ACME_ID };
const ISSUED = { expiresIn: 900, issuer: ACCESS_TOKEN_ISSUER, audience: ACCESS_TOKEN_AUDIENCE };

interface TokenPair {
  accessToken: string;
  tokenType: string;
  expiresIn: number;
  refreshToken: string;
}

// The whole API against the test database: login, tokens, the guard and RLS. This file
// is about the limit of login attempts, which the database counts and every test starts
// without, so the limit of requests per address is kept out of its way.
describe('Authentication over HTTP', () => {
  const apps: NestExpressApplication[] = [];
  let app: NestExpressApplication;
  let prisma: PrismaClient;
  const jwt = new JwtService({ secret: TEST_JWT_SECRET });

  const start = async (config: Partial<AppConfig> = {}): Promise<NestExpressApplication> => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule.register(testAppConfig({ databaseUrl: apiDatabaseUrl(), ...config }))],
    }).compile();

    const created = moduleRef.createNestApplication<NestExpressApplication>();
    created.useLogger(false);
    configureApp(created, { ...REQUEST_LIMITS, perAddress: 1_000 });
    await created.init();
    apps.push(created);

    return created;
  };

  beforeAll(async () => {
    prisma = connect();
    app = await start();
  });

  beforeEach(async () => {
    await clearDatabase(prisma);
    await seedBuilding(prisma);
    // The cheapest Argon2id cost keeps the tests fast; verify reads the cost from the hash.
    const passwordHash = await new Argon2PasswordHasher({
      memory: 8,
      passes: 1,
      parallelism: 1,
    }).hash(PASSWORD);
    await prisma.user.updateMany({ data: { passwordHash } });
  });

  afterAll(async () => {
    await Promise.all(apps.map((each) => each.close()));
    await prisma.$disconnect();
  });

  const server = () => request(app.getHttpServer());

  const login = async (email = ANA_EMAIL): Promise<TokenPair> => {
    const response = await server().post('/api/v1/auth/login').send({ email, password: PASSWORD });
    expect(response.status).toBe(200);
    return response.body as TokenPair;
  };

  describe('POST /auth/login', () => {
    it('answers the token pair of the contract', async () => {
      const response = await server()
        .post('/api/v1/auth/login')
        .send({ email: ANA_EMAIL, password: PASSWORD });

      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        accessToken: expect.any(String) as string,
        tokenType: 'Bearer',
        expiresIn: 900,
        refreshToken: expect.stringMatching(/^rt_/) as string,
      });
      await expect(
        jwt.verifyAsync((response.body as TokenPair).accessToken),
      ).resolves.toMatchObject({
        ...ORGANIZER_CLAIMS,
        iss: 'room-reservation-api',
        aud: 'room-reservation-api',
      });
    });

    it('answers a wrong password and an unknown email the same way', async () => {
      const wrongPassword = await server()
        .post('/api/v1/auth/login')
        .send({ email: ANA_EMAIL, password: 'not the password' });
      const unknownEmail = await server()
        .post('/api/v1/auth/login')
        .send({ email: 'nobody@example.com', password: PASSWORD });

      expect(wrongPassword.status).toBe(401);
      expect(wrongPassword.headers['content-type']).toMatch(/^application\/problem\+json/);
      expect(wrongPassword.body).toMatchObject({ code: 'INVALID_CREDENTIALS' });
      expect(unknownEmail.status).toBe(401);
      expect(unknownEmail.body).toMatchObject({
        code: 'INVALID_CREDENTIALS',
        detail: (wrongPassword.body as { detail: string }).detail,
      });
    });

    it('refuses a body without a valid email and password', async () => {
      const response = await server().post('/api/v1/auth/login').send({ email: 'not-an-email' });

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        code: 'VALIDATION_ERROR',
        errors: [
          { field: 'email', code: 'IS_EMAIL' },
          { field: 'password', code: 'IS_STRING' },
        ],
      });
    });

    it('blocks an email after 5 failures and says when to try again', async () => {
      for (let attempt = 0; attempt < 5; attempt += 1) {
        await server()
          .post('/api/v1/auth/login')
          .send({ email: 'carla.acme@example.com', password: 'guess' });
      }

      const response = await server()
        .post('/api/v1/auth/login')
        .send({ email: 'carla.acme@example.com', password: PASSWORD });

      expect(response.status).toBe(429);
      expect(response.body).toMatchObject({ code: 'TOO_MANY_ATTEMPTS' });
      expect(Number(response.headers['retry-after'])).toBeGreaterThan(14 * 60);
    });

    it('lets only 5 of 20 attempts sent at once to two instances of the API reach the password', async () => {
      const other = await start();

      const responses = await Promise.all(
        Array.from({ length: 20 }, (_each, index) =>
          request((index % 2 === 0 ? app : other).getHttpServer())
            .post('/api/v1/auth/login')
            .send({ email: 'bruno.acme@example.com', password: 'guess' }),
        ),
      );

      expect(responses.map((response) => response.status).toSorted()).toEqual([
        ...Array<number>(5).fill(401),
        ...Array<number>(15).fill(429),
      ]);
    });

    it('forgets the failures of an email once its password is right', async () => {
      const guess = () =>
        server().post('/api/v1/auth/login').send({ email: ANA_EMAIL, password: 'guess' });

      for (let attempt = 0; attempt < 4; attempt += 1) {
        await guess();
      }
      await login();

      const afterTheLogin = [];
      for (let attempt = 0; attempt < 6; attempt += 1) {
        afterTheLogin.push((await guess()).status);
      }

      expect(afterTheLogin).toEqual([401, 401, 401, 401, 401, 429]);
    });

    it('counts the attempts of the address the proxy saw, not of the one the request claims', async () => {
      const behindProxy = await start({ trustProxyHops: 1 });
      const guess = (forwardedFor: string, email: string) =>
        request(behindProxy.getHttpServer())
          .post('/api/v1/auth/login')
          .set('X-Forwarded-For', forwardedFor)
          .send({ email, password: 'guess' });

      // 20 attempts of one address, which claims another one each time: 5 for each of 4 people.
      for (const [person, name] of ['ana.acme', 'bruno.acme', 'carla.acme', 'eva.beta'].entries()) {
        for (let attempt = 0; attempt < 5; attempt += 1) {
          const claimed = `198.51.100.${String(person * 5 + attempt)}`;

          await guess(`${claimed}, 203.0.113.7`, `${name}@example.com`);
        }
      }

      const sameAddress = await guess('198.51.100.200, 203.0.113.7', ADMIN_EMAIL);
      const anotherAddress = await guess('203.0.113.7, 198.51.100.200', ADMIN_EMAIL);

      expect(sameAddress.status).toBe(429);
      expect(sameAddress.body).toMatchObject({ code: 'TOO_MANY_ATTEMPTS' });
      expect(anotherAddress.status).toBe(401);
    });
  });

  describe('POST /auth/refresh', () => {
    it('trades a refresh token for a new pair', async () => {
      const { refreshToken } = await login();

      const response = await server().post('/api/v1/auth/refresh').send({ refreshToken });

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ tokenType: 'Bearer', expiresIn: 900 });
      expect((response.body as TokenPair).refreshToken).not.toBe(refreshToken);
    });

    it('ends the session when a used refresh token comes back', async () => {
      const { refreshToken } = await login();
      const rotated = await server().post('/api/v1/auth/refresh').send({ refreshToken });

      const reused = await server().post('/api/v1/auth/refresh').send({ refreshToken });
      const newest = await server()
        .post('/api/v1/auth/refresh')
        .send({ refreshToken: (rotated.body as TokenPair).refreshToken });

      expect(reused.status).toBe(401);
      expect(reused.body).toMatchObject({ code: 'INVALID_REFRESH_TOKEN' });
      expect(newest.status).toBe(401);
    });
  });

  describe('POST /auth/logout', () => {
    it('revokes the refresh token and answers 204', async () => {
      const { accessToken, refreshToken } = await login();

      const response = await server()
        .post('/api/v1/auth/logout')
        .auth(accessToken, { type: 'bearer' })
        .send({ refreshToken });
      const refresh = await server().post('/api/v1/auth/refresh').send({ refreshToken });

      expect(response.status).toBe(204);
      expect(refresh.status).toBe(401);
    });

    it('requires an access token', async () => {
      const { refreshToken } = await login();

      const response = await server().post('/api/v1/auth/logout').send({ refreshToken });

      expect(response.status).toBe(401);
      expect(response.body).toMatchObject({ code: 'UNAUTHENTICATED' });
    });
  });

  describe('GET /me', () => {
    it('answers who is calling, read through RLS with the tenant of the token', async () => {
      const { accessToken } = await login();

      const response = await server().get('/api/v1/me').auth(accessToken, { type: 'bearer' });

      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        id: ACME_ORGANIZER_ID,
        name: 'Ana Acme',
        email: ANA_EMAIL,
        role: 'EMPLOYEE',
        companyId: ACME_ID,
      });
    });

    it('answers companyId null for the BUILDING_ADMIN', async () => {
      const { accessToken } = await login(ADMIN_EMAIL);

      const response = await server().get('/api/v1/me').auth(accessToken, { type: 'bearer' });

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ id: BUILDING_ADMIN_ID, companyId: null });
    });

    it.each([
      ['no Authorization header', undefined],
      ['a header that is not Bearer', 'Basic YW5hOnNlY3JldA=='],
      ['a token that is not a JWT', 'Bearer not-a-token'],
    ])('refuses %s', async (_case, authorization) => {
      const call = server().get('/api/v1/me');
      const response = await (authorization === undefined
        ? call
        : call.set('Authorization', authorization));

      expect(response.status).toBe(401);
      expect(response.body).toMatchObject({ code: 'UNAUTHENTICATED' });
    });

    it('accepts a token with the claims, the issuer, the audience and the expiry of a login', async () => {
      const token = await jwt.signAsync(ORGANIZER_CLAIMS, ISSUED);

      const response = await server().get('/api/v1/me').auth(token, { type: 'bearer' });

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ id: ACME_ORGANIZER_ID });
    });

    it('refuses a token signed with another secret', async () => {
      const forged = await new JwtService({
        secret: 'someone-else-secret-of-enough-length',
      }).signAsync(ORGANIZER_CLAIMS, ISSUED);

      const response = await server().get('/api/v1/me').auth(forged, { type: 'bearer' });

      expect(response.status).toBe(401);
    });

    it('refuses an expired token', async () => {
      const expired = await jwt.signAsync(ORGANIZER_CLAIMS, { ...ISSUED, expiresIn: -60 });

      const response = await server().get('/api/v1/me').auth(expired, { type: 'bearer' });

      expect(response.status).toBe(401);
    });

    it.each([
      ['without an issuer', { expiresIn: 900, audience: ACCESS_TOKEN_AUDIENCE }],
      ['of another issuer', { ...ISSUED, issuer: 'another-api' }],
      ['without an audience', { expiresIn: 900, issuer: ACCESS_TOKEN_ISSUER }],
      ['for another audience', { ...ISSUED, audience: 'another-api' }],
      ['that never expires', { issuer: ACCESS_TOKEN_ISSUER, audience: ACCESS_TOKEN_AUDIENCE }],
    ])('refuses a token %s, even signed with the secret of the API', async (_case, options) => {
      const token = await jwt.signAsync(ORGANIZER_CLAIMS, options);

      const response = await server().get('/api/v1/me').auth(token, { type: 'bearer' });

      expect(response.status).toBe(401);
      expect(response.body).toMatchObject({ code: 'UNAUTHENTICATED' });
    });

    it('refuses an unsigned token (alg none)', async () => {
      const encode = (part: object) => Buffer.from(JSON.stringify(part)).toString('base64url');
      const unsigned = `${encode({ alg: 'none', typ: 'JWT' })}.${encode({
        ...ORGANIZER_CLAIMS,
        iss: ACCESS_TOKEN_ISSUER,
        aud: ACCESS_TOKEN_AUDIENCE,
        exp: Math.floor(Date.now() / 1000) + 900,
      })}.`;

      const response = await server().get('/api/v1/me').auth(unsigned, { type: 'bearer' });

      expect(response.status).toBe(401);
    });

    it('refuses a signed token whose claims are not the ones the API issues', async () => {
      const odd = await jwt.signAsync({ ...ORGANIZER_CLAIMS, role: 'SUPERUSER' }, ISSUED);

      const response = await server().get('/api/v1/me').auth(odd, { type: 'bearer' });

      expect(response.status).toBe(401);
    });
  });
});
