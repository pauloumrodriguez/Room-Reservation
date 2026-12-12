import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types';

import type { PrismaClient } from '../../../src/generated/prisma/client';
import type { Actor } from '../../../src/shared/domain/actor';
import { accessTokenFor, startApp } from '../http-app';
import { ACME_ID, ACME_ORGANIZER_ID, BUILDING_ADMIN_ID, seedBuilding } from '../seed';
import { clearDatabase, connect } from '../test-database';

const buildingAdmin: Actor = { id: BUILDING_ADMIN_ID, companyId: null, role: 'BUILDING_ADMIN' };
const acmeEmployee: Actor = { id: ACME_ORGANIZER_ID, companyId: ACME_ID, role: 'EMPLOYEE' };

// What every request goes through before its route, seen on the real routes: each
// response here is also checked against the OpenAPI document, headers included.
describe('The way in to the API, on its real routes', () => {
  let app: INestApplication<App>;
  let prisma: PrismaClient;
  let admin: string;
  let ana: string;

  beforeAll(async () => {
    prisma = connect();
    await clearDatabase(prisma);
    await seedBuilding(prisma);
    app = await startApp();
    admin = await accessTokenFor(buildingAdmin);
    ana = await accessTokenFor(acmeEmployee);
  });

  afterAll(async () => {
    await app.close();
    await prisma.$disconnect();
  });

  describe('a body over 64 KB', () => {
    const tooLarge = { name: 'Sala Ipê', capacity: 8, note: 'a'.repeat(64 * 1024) };

    it('is refused with 413 before the route looks at it', async () => {
      const response = await request(app.getHttpServer())
        .post('/api/v1/rooms')
        .auth(admin, { type: 'bearer' })
        .send(tooLarge);

      expect(response.status).toBe(413);
      expect(response.body).toMatchObject({ code: 'PAYLOAD_TOO_LARGE', instance: '/api/v1/rooms' });
      await expect(prisma.room.count({ where: { name: 'Sala Ipê' } })).resolves.toBe(0);
    });

    it('is refused the same way whoever sends it, and still counts against the limit', async () => {
      const response = await request(app.getHttpServer()).post('/api/v1/auth/login').send(tooLarge);

      expect(response.status).toBe(413);
      expect(response.headers['ratelimit-limit']).toBe('60');
    });
  });

  describe('every 401', () => {
    it.each([
      ['a route that demands a caller', () => request(app.getHttpServer()).get('/api/v1/rooms')],
      [
        'a login nobody can make',
        () =>
          request(app.getHttpServer())
            .post('/api/v1/auth/login')
            .send({ email: 'nobody@example.com', password: 'not the password of anybody' }),
      ],
      [
        'a refresh token nobody issued',
        () =>
          request(app.getHttpServer())
            .post('/api/v1/auth/refresh')
            .send({ refreshToken: `rt_${'0'.repeat(64)}` }),
      ],
    ])('of %s tells how to authenticate', async (_case, call) => {
      const response = await call();

      expect(response.status).toBe(401);
      expect(response.headers['www-authenticate']).toBe('Bearer');
    });
  });

  describe('a request no route can use', () => {
    it('gets 400 for a body nested thousands of levels deep, even from a caller without a token', async () => {
      const response = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .type('json')
        .send(`${'['.repeat(1500)}${']'.repeat(1500)}`);

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        code: 'VALIDATION_ERROR',
        errors: [{ field: 'body', code: 'NESTED_TOO_DEEP' }],
      });
    });

    it('gets 400, and not a fault of the database, for the character U+0000 in a name', async () => {
      const response = await request(app.getHttpServer())
        .post('/api/v1/rooms')
        .auth(admin, { type: 'bearer' })
        .send({ name: 'Sala\u0000Ipê', capacity: 8 });

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        code: 'VALIDATION_ERROR',
        errors: [{ field: 'body', code: 'NUL_CHARACTER' }],
      });
      await expect(prisma.room.count({ where: { name: { contains: 'Ipê' } } })).resolves.toBe(0);
    });

    it.each(['/api/v1/rooms?search=%00', '/api/v1/me?any=%00'])(
      'gets 400 for the character U+0000 in the query string of %s',
      async (path) => {
        const response = await request(app.getHttpServer()).get(path).auth(ana, { type: 'bearer' });

        expect(response.status).toBe(400);
        expect(response.body).toMatchObject({
          code: 'VALIDATION_ERROR',
          errors: [{ field: 'query', code: 'NUL_CHARACTER' }],
        });
      },
    );
  });

  describe('what a response says about caching', () => {
    it('forbids keeping the answer of a route, which depends on who asks', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/v1/rooms')
        .auth(ana, { type: 'bearer' });

      expect(response.status).toBe(200);
      expect(response.headers['cache-control']).toBe('no-store');
      expect(response.headers).not.toHaveProperty('etag');
    });
  });
});
