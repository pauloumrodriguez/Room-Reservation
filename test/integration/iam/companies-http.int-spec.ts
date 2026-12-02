import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types';

import type { PrismaClient } from '../../../src/generated/prisma/client';
import type { Actor } from '../../../src/shared/domain/actor';
import { accessTokenFor, startApp } from '../http-app';
import {
  ACME_ID,
  ACME_ORGANIZER_ID,
  BETA_ID,
  BETA_ORGANIZER_ID,
  BUILDING_ADMIN_ID,
  MAIN_ROOM_ID,
  seedBuilding,
} from '../seed';
import { clearDatabase, connect } from '../test-database';

const ACME_ADMIN_ID = '20000000-0000-4000-8000-000000000007';
const UNKNOWN_ID = '10000000-0000-4000-8000-000000000099';
const ANA_BOOKING_ID = '40000000-0000-4000-8000-000000000001';
const ANA_SESSION_ID = '50000000-0000-4000-8000-000000000001';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const buildingAdmin: Actor = { id: BUILDING_ADMIN_ID, companyId: null, role: 'BUILDING_ADMIN' };
const acmeAdmin: Actor = { id: ACME_ADMIN_ID, companyId: ACME_ID, role: 'COMPANY_ADMIN' };
const acmeEmployee: Actor = { id: ACME_ORGANIZER_ID, companyId: ACME_ID, role: 'EMPLOYEE' };

interface CompanyBody {
  id: string;
  name: string;
  isActive: boolean;
  createdAt: string;
}

interface PageBody<T> {
  data: T[];
  nextCursor: string | null;
}

// One request per rule of the permission matrix, from the access token to the database.
describe('Companies over HTTP', () => {
  let app: INestApplication<App>;
  let prisma: PrismaClient;
  const tokens = new Map<Actor, string>();

  beforeAll(async () => {
    prisma = connect();
    app = await startApp();

    for (const actor of [buildingAdmin, acmeAdmin, acmeEmployee]) {
      tokens.set(actor, await accessTokenFor(actor));
    }
  });

  beforeEach(async () => {
    await clearDatabase(prisma);
    await seedBuilding(prisma);
    await prisma.user.create({
      data: {
        id: ACME_ADMIN_ID,
        companyId: ACME_ID,
        name: 'Alice Admin',
        email: 'alice.admin@example.com',
        passwordHash: 'not-a-real-hash',
        role: 'COMPANY_ADMIN',
      },
    });
  });

  afterAll(async () => {
    await app.close();
    await prisma.$disconnect();
  });

  const bearer = (actor: Actor): string => `Bearer ${tokens.get(actor) ?? ''}`;
  const get = (url: string, actor: Actor) =>
    request(app.getHttpServer()).get(url).set('Authorization', bearer(actor));
  const post = (url: string, actor: Actor, body: object) =>
    request(app.getHttpServer()).post(url).set('Authorization', bearer(actor)).send(body);
  const remove = (url: string, actor: Actor) =>
    request(app.getHttpServer()).delete(url).set('Authorization', bearer(actor));

  const deactivateBeta = () =>
    prisma.company.update({
      where: { id: BETA_ID },
      data: { isActive: false, deactivatedAt: new Date('2026-11-15T12:00:00Z') },
    });

  describe('POST /companies', () => {
    it('creates the company and answers it with its Location', async () => {
      const response = await post('/api/v1/companies', buildingAdmin, { name: '  Initech  ' });
      const company = response.body as CompanyBody;

      expect(response.status).toBe(201);
      expect(company).toEqual({
        id: expect.stringMatching(UUID) as string,
        name: 'Initech',
        isActive: true,
        createdAt: expect.any(String) as string,
      });
      expect(Number.isNaN(Date.parse(company.createdAt))).toBe(false);
      expect(response.headers.location).toBe(`/api/v1/companies/${company.id}`);

      const created = await get(response.headers.location ?? '', buildingAdmin);

      expect(created.status).toBe(200);
      expect(created.body).toEqual(company);
    });

    it('refuses the name of an active company, ignoring case', async () => {
      const response = await post('/api/v1/companies', buildingAdmin, { name: 'ACME' });

      expect(response.status).toBe(409);
      expect(response.headers['content-type']).toMatch(/^application\/problem\+json/);
      expect(response.body).toMatchObject({ code: 'COMPANY_NAME_ALREADY_IN_USE' });
    });

    it('accepts the name of a deactivated company', async () => {
      await deactivateBeta();

      const response = await post('/api/v1/companies', buildingAdmin, { name: 'Beta' });

      expect(response.status).toBe(201);
    });

    it('refuses a name that is missing, blank or longer than 120 characters', async () => {
      const missing = await post('/api/v1/companies', buildingAdmin, {});
      const blank = await post('/api/v1/companies', buildingAdmin, { name: '   ' });
      const long = await post('/api/v1/companies', buildingAdmin, { name: 'x'.repeat(121) });

      expect(missing.status).toBe(400);
      expect(missing.body).toMatchObject({ errors: [{ field: 'name', code: 'IS_STRING' }] });
      expect((missing.body as { errors: unknown[] }).errors).toHaveLength(1);
      expect(blank.status).toBe(400);
      expect(blank.body).toMatchObject({
        code: 'VALIDATION_ERROR',
        errors: [{ field: 'name', code: 'MIN_LENGTH' }],
      });
      expect(long.status).toBe(400);
      expect(long.body).toMatchObject({ errors: [{ field: 'name', code: 'MAX_LENGTH' }] });
    });

    it('refuses fields that are not in the contract', async () => {
      const response = await post('/api/v1/companies', buildingAdmin, {
        name: 'Initech',
        isActive: false,
      });

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        errors: [{ field: 'isActive', code: 'UNKNOWN_FIELD' }],
      });
    });

    it('is only for the building admin', async () => {
      for (const actor of [acmeAdmin, acmeEmployee]) {
        const response = await post('/api/v1/companies', actor, { name: 'Initech' });

        expect(response.status).toBe(403);
        expect(response.body).toMatchObject({ code: 'FORBIDDEN_ROLE' });
      }

      expect(await prisma.company.count()).toBe(2);
    });

    it('asks for an access token before checking the role', async () => {
      const response = await request(app.getHttpServer())
        .post('/api/v1/companies')
        .send({ name: 'Initech' });

      expect(response.status).toBe(401);
      expect(response.body).toMatchObject({ code: 'UNAUTHENTICATED' });
    });
  });

  describe('GET /companies', () => {
    it('lists the companies page by page, in the order they were created', async () => {
      const first = await get('/api/v1/companies?limit=1', buildingAdmin);
      const firstPage = first.body as PageBody<CompanyBody>;

      expect(first.status).toBe(200);
      expect(firstPage.data).toEqual([
        { id: ACME_ID, name: 'Acme', isActive: true, createdAt: expect.any(String) as string },
      ]);
      expect(firstPage.nextCursor).toEqual(expect.any(String));

      const second = await get(
        `/api/v1/companies?limit=1&cursor=${firstPage.nextCursor ?? ''}`,
        buildingAdmin,
      );

      expect(second.status).toBe(200);
      expect(second.body).toEqual({
        data: [expect.objectContaining({ id: BETA_ID, name: 'Beta' })],
        nextCursor: null,
      });
    });

    it('returns 20 companies when the request sets no limit', async () => {
      await prisma.company.createMany({
        data: Array.from({ length: 21 }, (_, index) => ({
          id: `10000000-0000-4000-8000-1000000000${String(index).padStart(2, '0')}`,
          name: `Company ${String(index)}`,
        })),
      });

      const response = await get('/api/v1/companies', buildingAdmin);
      const page = response.body as PageBody<CompanyBody>;

      expect(page.data).toHaveLength(20);
      expect(page.nextCursor).not.toBeNull();
    });

    it('filters by isActive', async () => {
      await deactivateBeta();

      const inactive = await get('/api/v1/companies?isActive=false', buildingAdmin);
      const active = await get('/api/v1/companies?isActive=true', buildingAdmin);

      expect((inactive.body as PageBody<CompanyBody>).data.map((company) => company.id)).toEqual([
        BETA_ID,
      ]);
      expect((active.body as PageBody<CompanyBody>).data.map((company) => company.id)).toEqual([
        ACME_ID,
      ]);
    });

    it.each([
      ['limit=0', 'limit', 'MIN'],
      ['limit=101', 'limit', 'MAX'],
      ['limit=ten', 'limit', 'IS_INT'],
      ['cursor=made-up', 'cursor', 'IS_CURSOR'],
      ['isActive=yes', 'isActive', 'IS_BOOLEAN'],
      ['name=Acme', 'name', 'UNKNOWN_FIELD'],
    ])('refuses ?%s', async (queryString, field, code) => {
      const response = await get(`/api/v1/companies?${queryString}`, buildingAdmin);

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({ code: 'VALIDATION_ERROR', errors: [{ field, code }] });
    });

    it('is only for the building admin', async () => {
      const response = await get('/api/v1/companies', acmeAdmin);

      expect(response.status).toBe(403);
      expect(response.body).toMatchObject({ code: 'FORBIDDEN_ROLE' });
    });
  });

  describe('GET /companies/:companyId', () => {
    it('shows any company to the building admin', async () => {
      const response = await get(`/api/v1/companies/${BETA_ID}`, buildingAdmin);

      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        id: BETA_ID,
        name: 'Beta',
        isActive: true,
        createdAt: expect.any(String) as string,
      });
    });

    it('shows a company admin their own company only', async () => {
      const own = await get(`/api/v1/companies/${ACME_ID}`, acmeAdmin);
      const other = await get(`/api/v1/companies/${BETA_ID}`, acmeAdmin);
      const unknown = await get(`/api/v1/companies/${UNKNOWN_ID}`, acmeAdmin);

      expect(own.status).toBe(200);
      expect(own.body).toMatchObject({ id: ACME_ID, name: 'Acme' });
      // Another company answers exactly like one that does not exist.
      expect(other.status).toBe(404);
      expect(other.body).toMatchObject({ code: 'COMPANY_NOT_FOUND' });
      expect(unknown.status).toBe(404);
      expect((unknown.body as { detail: string }).detail).toBe(
        (other.body as { detail: string }).detail,
      );
    });

    it('is not for employees', async () => {
      const response = await get(`/api/v1/companies/${ACME_ID}`, acmeEmployee);

      expect(response.status).toBe(403);
      expect(response.body).toMatchObject({ code: 'FORBIDDEN_ROLE' });
    });

    it('refuses an id that is not a UUID', async () => {
      const response = await get('/api/v1/companies/acme', buildingAdmin);

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        code: 'VALIDATION_ERROR',
        errors: [{ field: 'companyId', code: 'IS_UUID' }],
      });
    });
  });

  describe('DELETE /companies/:companyId', () => {
    beforeEach(async () => {
      await prisma.booking.create({
        data: {
          id: ANA_BOOKING_ID,
          companyId: ACME_ID,
          roomId: MAIN_ROOM_ID,
          organizerId: ACME_ORGANIZER_ID,
          title: 'Weekly sync',
          startTime: new Date('2030-06-03T13:00:00Z'),
          endTime: new Date('2030-06-03T14:00:00Z'),
        },
      });
      await prisma.refreshToken.create({
        data: {
          id: ANA_SESSION_ID,
          userId: ACME_ORGANIZER_ID,
          familyId: ANA_SESSION_ID,
          tokenHash: 'a'.repeat(64),
          expiresAt: new Date('2030-01-01T00:00:00Z'),
        },
      });
    });

    it('deactivates the company, its users, their sessions and its upcoming bookings', async () => {
      const response = await remove(`/api/v1/companies/${ACME_ID}`, buildingAdmin);

      expect(response.status).toBe(204);
      expect(response.text).toBe('');
      await expect(
        prisma.company.findUniqueOrThrow({ where: { id: ACME_ID } }),
      ).resolves.toMatchObject({ isActive: false });
      await expect(
        prisma.user.count({ where: { companyId: ACME_ID, isActive: true } }),
      ).resolves.toBe(0);
      await expect(
        prisma.refreshToken.findUniqueOrThrow({ where: { id: ANA_SESSION_ID } }),
      ).resolves.toMatchObject({ revokedAt: expect.any(Date) as Date });
      await expect(
        prisma.booking.findUniqueOrThrow({ where: { id: ANA_BOOKING_ID } }),
      ).resolves.toMatchObject({ status: 'CANCELLED', version: 2 });
      await expect(
        prisma.user.findUniqueOrThrow({ where: { id: BETA_ORGANIZER_ID } }),
      ).resolves.toMatchObject({ isActive: true });
    });

    it('answers 204 again for a company that is already deactivated, changing nothing', async () => {
      await remove(`/api/v1/companies/${ACME_ID}`, buildingAdmin);
      const before = await prisma.company.findUniqueOrThrow({ where: { id: ACME_ID } });

      const response = await remove(`/api/v1/companies/${ACME_ID}`, buildingAdmin);

      expect(response.status).toBe(204);
      await expect(prisma.company.findUniqueOrThrow({ where: { id: ACME_ID } })).resolves.toEqual(
        before,
      );
    });

    it('answers 404 for a company that does not exist', async () => {
      const response = await remove(`/api/v1/companies/${UNKNOWN_ID}`, buildingAdmin);

      expect(response.status).toBe(404);
      expect(response.body).toMatchObject({ code: 'COMPANY_NOT_FOUND' });
    });

    it('is only for the building admin', async () => {
      const response = await remove(`/api/v1/companies/${ACME_ID}`, acmeAdmin);

      expect(response.status).toBe(403);
      expect(response.body).toMatchObject({ code: 'FORBIDDEN_ROLE' });
      await expect(
        prisma.company.findUniqueOrThrow({ where: { id: ACME_ID } }),
      ).resolves.toMatchObject({ isActive: true });
    });
  });
});
