import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';

import { AppModule } from '../../../src/app.module';
import { configureApp } from '../../../src/configure-app';
import type { PrismaClient } from '../../../src/generated/prisma/client';
import { Argon2PasswordHasher } from '../../../src/modules/iam/infrastructure/argon2-password-hasher';
import { ACME_ID, ACME_ORGANIZER_ID, BUILDING_ADMIN_ID, seedBuilding } from '../seed';
import { clearDatabase, connect } from '../test-database';
import { testDatabaseUrl } from '../test-database-url';

const JWT_SECRET = 'a-secret-for-the-integration-tests-only';
const PASSWORD = 'correct horse battery staple';
const ANA_EMAIL = 'ana.acme@example.com';
const ADMIN_EMAIL = 'building.admin@example.com';

interface TokenPair {
  accessToken: string;
  tokenType: string;
  expiresIn: number;
  refreshToken: string;
}

// The whole API against the test database: login, tokens, the guard and RLS.
// The login limiter lives as long as the app, and every request comes from the same
// IP, so this file stays under the 20 attempts allowed per IP: 12 at most.
describe('Authentication over HTTP', () => {
  let app: INestApplication<App>;
  let prisma: PrismaClient;
  const jwt = new JwtService({ secret: JWT_SECRET });

  beforeAll(async () => {
    prisma = connect();
    const moduleRef = await Test.createTestingModule({
      imports: [
        AppModule.register({ port: 0, databaseUrl: testDatabaseUrl(), jwtSecret: JWT_SECRET }),
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    app.useLogger(false);
    configureApp(app);
    await app.init();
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
    await app.close();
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
      ).resolves.toMatchObject({ sub: ACME_ORGANIZER_ID, role: 'EMPLOYEE', companyId: ACME_ID });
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

    it('lets only 5 of many attempts sent at once reach the password', async () => {
      const responses = await Promise.all(
        Array.from({ length: 7 }, () =>
          server()
            .post('/api/v1/auth/login')
            .send({ email: 'bruno.acme@example.com', password: 'guess' }),
        ),
      );

      expect(responses.map((response) => response.status).toSorted()).toEqual([
        401, 401, 401, 401, 401, 429, 429,
      ]);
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

    it('refuses a token signed with another secret', async () => {
      const forged = await new JwtService({
        secret: 'someone-else-secret-of-enough-length',
      }).signAsync({ sub: BUILDING_ADMIN_ID, role: 'BUILDING_ADMIN', companyId: null });

      const response = await server().get('/api/v1/me').auth(forged, { type: 'bearer' });

      expect(response.status).toBe(401);
    });

    it('refuses an expired token', async () => {
      const expired = await jwt.signAsync({
        sub: ACME_ORGANIZER_ID,
        role: 'EMPLOYEE',
        companyId: ACME_ID,
        exp: Math.floor(Date.now() / 1000) - 60,
      });

      const response = await server().get('/api/v1/me').auth(expired, { type: 'bearer' });

      expect(response.status).toBe(401);
    });

    it('refuses an unsigned token (alg none)', async () => {
      const encode = (part: object) => Buffer.from(JSON.stringify(part)).toString('base64url');
      const unsigned = `${encode({ alg: 'none', typ: 'JWT' })}.${encode({
        sub: BUILDING_ADMIN_ID,
        role: 'BUILDING_ADMIN',
        companyId: null,
      })}.`;

      const response = await server().get('/api/v1/me').auth(unsigned, { type: 'bearer' });

      expect(response.status).toBe(401);
    });

    it('refuses a signed token whose claims are not the ones the API issues', async () => {
      const odd = await jwt.signAsync({
        sub: ACME_ORGANIZER_ID,
        role: 'SUPERUSER',
        companyId: ACME_ID,
      });

      const response = await server().get('/api/v1/me').auth(odd, { type: 'bearer' });

      expect(response.status).toBe(401);
    });
  });
});
