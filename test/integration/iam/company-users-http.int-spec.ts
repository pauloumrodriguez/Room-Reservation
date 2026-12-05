import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types';

import type { PrismaClient } from '../../../src/generated/prisma/client';
import { Argon2PasswordHasher } from '../../../src/modules/iam/infrastructure/argon2-password-hasher';
import type { Actor } from '../../../src/shared/domain/actor';
import { accessTokenFor, startApp } from '../http-app';
import {
  ACME_FORMER_EMPLOYEE_ID,
  ACME_GUEST_ID,
  ACME_ID,
  ACME_ORGANIZER_ID,
  ACME_OTHER_GUEST_ID,
  BETA_ID,
  BETA_ORGANIZER_ID,
  BUILDING_ADMIN_ID,
  MAIN_ROOM_ID,
  seedBuilding,
} from '../seed';
import { clearDatabase, connect } from '../test-database';

const ACME_ADMIN_ID = '20000000-0000-4000-8000-000000000007';
const ACME_SECOND_ADMIN_ID = '20000000-0000-4000-8000-000000000008';
const UNKNOWN_ID = '20000000-0000-4000-8000-000000000099';
const ANA_BOOKING_ID = '40000000-0000-4000-8000-000000000001';
const CARLA_BOOKING_ID = '40000000-0000-4000-8000-000000000002';
const PASSWORD = 'Initial-Passw0rd';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const buildingAdmin: Actor = { id: BUILDING_ADMIN_ID, companyId: null, role: 'BUILDING_ADMIN' };
const acmeAdmin: Actor = { id: ACME_ADMIN_ID, companyId: ACME_ID, role: 'COMPANY_ADMIN' };
const acmeEmployee: Actor = { id: ACME_ORGANIZER_ID, companyId: ACME_ID, role: 'EMPLOYEE' };

const ACME_USERS = `/api/v1/companies/${ACME_ID}/users`;
const BETA_USERS = `/api/v1/companies/${BETA_ID}/users`;

interface UserBody {
  id: string;
  name: string;
  email: string;
  role?: string;
  companyId?: string;
  isActive?: boolean;
}

interface PageBody<T> {
  data: T[];
  nextCursor: string | null;
}

const idsOf = (body: unknown): string[] => (body as PageBody<UserBody>).data.map((user) => user.id);

// One request per rule of the permission matrix, from the access token to the database.
describe('Company users over HTTP', () => {
  let app: INestApplication<App>;
  let prisma: PrismaClient;
  let cheapPasswordHash: string;
  const tokens = new Map<Actor, string>();

  beforeAll(async () => {
    prisma = connect();
    app = await startApp();

    for (const actor of [buildingAdmin, acmeAdmin, acmeEmployee]) {
      tokens.set(actor, await accessTokenFor(actor));
    }

    // The cheapest Argon2id cost keeps the tests fast; verify reads the cost from the hash.
    cheapPasswordHash = await new Argon2PasswordHasher({
      memory: 8,
      passes: 1,
      parallelism: 1,
    }).hash(PASSWORD);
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

  const newEmployee = { name: 'Fabio Acme', email: 'fabio.acme@example.com', password: PASSWORD };

  describe('POST /companies/:companyId/users', () => {
    it('lets the building admin create a company admin, who can then log in', async () => {
      const response = await post(ACME_USERS, buildingAdmin, {
        name: '  Bruna Admin ',
        email: 'Bruna.Admin@Example.com',
        password: PASSWORD,
        role: 'COMPANY_ADMIN',
      });
      const user = response.body as UserBody;

      expect(response.status).toBe(201);
      expect(user).toEqual({
        id: expect.stringMatching(UUID) as string,
        name: 'Bruna Admin',
        email: 'bruna.admin@example.com',
        role: 'COMPANY_ADMIN',
        companyId: ACME_ID,
        isActive: true,
      });
      expect(response.headers.location).toBe(`${ACME_USERS}/${user.id}`);

      const login = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email: 'bruna.admin@example.com', password: PASSWORD });

      expect(login.status).toBe(200);
    });

    it('lets a company admin create an employee in their own company', async () => {
      const response = await post(ACME_USERS, acmeAdmin, { ...newEmployee, role: 'EMPLOYEE' });

      expect(response.status).toBe(201);
      expect(response.body).toMatchObject({ role: 'EMPLOYEE', companyId: ACME_ID });
    });

    it('refuses a company admin creating another company admin', async () => {
      const response = await post(ACME_USERS, acmeAdmin, { ...newEmployee, role: 'COMPANY_ADMIN' });

      expect(response.status).toBe(403);
      expect(response.body).toMatchObject({ code: 'FORBIDDEN_ROLE' });
    });

    it('answers 404 to a company admin who uses another company', async () => {
      const response = await post(BETA_USERS, acmeAdmin, { ...newEmployee, role: 'EMPLOYEE' });

      expect(response.status).toBe(404);
      expect(response.body).toMatchObject({ code: 'COMPANY_NOT_FOUND' });
    });

    it('answers 404 for a deactivated company', async () => {
      await prisma.company.update({
        where: { id: BETA_ID },
        data: { isActive: false, deactivatedAt: new Date('2026-11-15T12:00:00Z') },
      });

      const response = await post(BETA_USERS, buildingAdmin, { ...newEmployee, role: 'EMPLOYEE' });

      expect(response.status).toBe(404);
      expect(response.body).toMatchObject({ code: 'COMPANY_NOT_FOUND' });
    });

    // Eva works at Beta, which the Acme admin cannot see; Davi was deactivated.
    it('refuses an email already in use in any company, in any case, even by a former user', async () => {
      for (const email of ['EVA.BETA@example.com', 'davi.acme@example.com']) {
        const response = await post(ACME_USERS, acmeAdmin, {
          ...newEmployee,
          email,
          role: 'EMPLOYEE',
        });

        expect(response.status).toBe(409);
        expect(response.body).toMatchObject({ code: 'EMAIL_ALREADY_IN_USE' });
      }
    });

    it('refuses a body that breaks the format of the contract', async () => {
      const response = await post(ACME_USERS, buildingAdmin, {
        name: ' ',
        email: 'not-an-email',
        password: 'too-short',
        role: 'BUILDING_ADMIN',
      });

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        code: 'VALIDATION_ERROR',
        errors: [
          { field: 'name', code: 'MIN_LENGTH' },
          { field: 'email', code: 'IS_EMAIL' },
          { field: 'role', code: 'IS_IN' },
        ],
      });
    });

    // The size of the password is a rule of the domain: 422, and nothing is created.
    it.each([11, 129])('refuses a password of %d characters', async (length) => {
      const response = await post(ACME_USERS, buildingAdmin, {
        ...newEmployee,
        password: 'x'.repeat(length),
        role: 'EMPLOYEE',
      });

      expect(response.status).toBe(422);
      expect(response.body).toMatchObject({ code: 'INVALID_PASSWORD' });
      expect(await prisma.user.count({ where: { email: newEmployee.email } })).toBe(0);
    });

    it.each([12, 128])('accepts a password of %d characters', async (length) => {
      const response = await post(ACME_USERS, buildingAdmin, {
        ...newEmployee,
        password: 'x'.repeat(length),
        role: 'EMPLOYEE',
      });

      expect(response.status).toBe(201);
    });

    it('is not for employees', async () => {
      const response = await post(ACME_USERS, acmeEmployee, { ...newEmployee, role: 'EMPLOYEE' });

      expect(response.status).toBe(403);
      expect(response.body).toMatchObject({ code: 'FORBIDDEN_ROLE' });
    });
  });

  describe('GET /companies/:companyId/users', () => {
    it('lists every user of the company to its admin, page by page', async () => {
      const first = await get(`${ACME_USERS}?limit=3`, acmeAdmin);
      const firstPage = first.body as PageBody<UserBody>;

      expect(first.status).toBe(200);
      expect(firstPage.data).toEqual([
        {
          id: ACME_ORGANIZER_ID,
          name: 'Ana Acme',
          email: 'ana.acme@example.com',
          role: 'EMPLOYEE',
          companyId: ACME_ID,
          isActive: true,
        },
        expect.objectContaining({ id: ACME_GUEST_ID }),
        expect.objectContaining({ id: ACME_OTHER_GUEST_ID }),
      ]);

      const second = await get(
        `${ACME_USERS}?limit=3&cursor=${firstPage.nextCursor ?? ''}`,
        acmeAdmin,
      );

      expect(idsOf(second.body)).toEqual([ACME_FORMER_EMPLOYEE_ID, ACME_ADMIN_ID]);
      expect((second.body as PageBody<UserBody>).nextCursor).toBeNull();
    });

    it('filters by isActive and by part of the name or the email', async () => {
      const inactive = await get(`${ACME_USERS}?isActive=false`, acmeAdmin);
      const byName = await get(`${ACME_USERS}?search=CARLA`, acmeAdmin);
      const byEmail = await get(`${ACME_USERS}?search=bruno.acme@`, acmeAdmin);
      const wildcard = await get(`${ACME_USERS}?search=${encodeURIComponent('%')}`, acmeAdmin);

      expect(idsOf(inactive.body)).toEqual([ACME_FORMER_EMPLOYEE_ID]);
      expect(idsOf(byName.body)).toEqual([ACME_OTHER_GUEST_ID]);
      expect(idsOf(byEmail.body)).toEqual([ACME_GUEST_ID]);
      expect(idsOf(wildcard.body)).toEqual([]);
    });

    it('shows an employee only the active coworkers, with id, name and email', async () => {
      const response = await get(`${ACME_USERS}?isActive=false`, acmeEmployee);

      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        data: [
          { id: ACME_ORGANIZER_ID, name: 'Ana Acme', email: 'ana.acme@example.com' },
          { id: ACME_GUEST_ID, name: 'Bruno Acme', email: 'bruno.acme@example.com' },
          { id: ACME_OTHER_GUEST_ID, name: 'Carla Acme', email: 'carla.acme@example.com' },
          { id: ACME_ADMIN_ID, name: 'Alice Admin', email: 'alice.admin@example.com' },
        ],
        nextCursor: null,
      });
    });

    it('lets the building admin list any company', async () => {
      const response = await get(BETA_USERS, buildingAdmin);

      expect(idsOf(response.body)).toEqual([BETA_ORGANIZER_ID]);
    });

    it('answers 404 for another company or one that does not exist', async () => {
      const other = await get(BETA_USERS, acmeEmployee);
      const unknown = await get(`/api/v1/companies/${UNKNOWN_ID}/users`, buildingAdmin);

      expect(other.status).toBe(404);
      expect(other.body).toMatchObject({ code: 'COMPANY_NOT_FOUND' });
      expect(unknown.status).toBe(404);
      expect(unknown.body).toMatchObject({ code: 'COMPANY_NOT_FOUND' });
    });

    it('refuses a search that is empty or longer than 100 characters', async () => {
      const empty = await get(`${ACME_USERS}?search=`, acmeAdmin);
      const long = await get(`${ACME_USERS}?search=${'x'.repeat(101)}`, acmeAdmin);

      expect(empty.status).toBe(400);
      expect(empty.body).toMatchObject({ errors: [{ field: 'search', code: 'MIN_LENGTH' }] });
      expect(long.status).toBe(400);
      expect(long.body).toMatchObject({ errors: [{ field: 'search', code: 'MAX_LENGTH' }] });
    });
  });

  describe('DELETE /companies/:companyId/users/:userId', () => {
    it('deactivates an employee and ends their sessions and upcoming bookings', async () => {
      await prisma.user.update({
        where: { id: ACME_ORGANIZER_ID },
        data: { passwordHash: cheapPasswordHash },
      });
      const login = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email: 'ana.acme@example.com', password: PASSWORD });
      const { refreshToken } = login.body as { refreshToken: string };
      await prisma.booking.createMany({
        data: [
          {
            id: ANA_BOOKING_ID,
            companyId: ACME_ID,
            roomId: MAIN_ROOM_ID,
            organizerId: ACME_ORGANIZER_ID,
            title: 'Ana sync',
            startTime: new Date('2030-06-03T13:00:00Z'),
            endTime: new Date('2030-06-03T14:00:00Z'),
          },
          {
            id: CARLA_BOOKING_ID,
            companyId: ACME_ID,
            roomId: MAIN_ROOM_ID,
            organizerId: ACME_OTHER_GUEST_ID,
            title: 'Carla sync',
            startTime: new Date('2030-06-03T15:00:00Z'),
            endTime: new Date('2030-06-03T16:00:00Z'),
          },
        ],
      });
      await prisma.bookingGuest.createMany({
        data: [
          { bookingId: CARLA_BOOKING_ID, userId: ACME_ORGANIZER_ID, companyId: ACME_ID },
          { bookingId: CARLA_BOOKING_ID, userId: ACME_GUEST_ID, companyId: ACME_ID },
        ],
      });

      const response = await remove(`${ACME_USERS}/${ACME_ORGANIZER_ID}`, acmeAdmin);

      expect(response.status).toBe(204);
      await expect(
        prisma.user.findUniqueOrThrow({ where: { id: ACME_ORGANIZER_ID } }),
      ).resolves.toMatchObject({ isActive: false });
      await expect(
        prisma.booking.findUniqueOrThrow({ where: { id: ANA_BOOKING_ID } }),
      ).resolves.toMatchObject({ status: 'CANCELLED', version: 2 });
      await expect(
        prisma.booking.findUniqueOrThrow({
          where: { id: CARLA_BOOKING_ID },
          include: { guests: true },
        }),
      ).resolves.toMatchObject({
        status: 'CONFIRMED',
        version: 2,
        guests: [expect.objectContaining({ userId: ACME_GUEST_ID })],
      });

      const refresh = await request(app.getHttpServer())
        .post('/api/v1/auth/refresh')
        .send({ refreshToken });

      expect(refresh.status).toBe(401);
      expect(refresh.body).toMatchObject({ code: 'INVALID_REFRESH_TOKEN' });
    });

    it('answers 204 for a user who is already deactivated', async () => {
      const response = await remove(`${ACME_USERS}/${ACME_FORMER_EMPLOYEE_ID}`, acmeAdmin);

      expect(response.status).toBe(204);
    });

    it('refuses a company admin deactivating another company admin', async () => {
      await prisma.user.create({
        data: {
          id: ACME_SECOND_ADMIN_ID,
          companyId: ACME_ID,
          name: 'Bia Admin',
          email: 'bia.admin@example.com',
          passwordHash: 'not-a-real-hash',
          role: 'COMPANY_ADMIN',
        },
      });

      const response = await remove(`${ACME_USERS}/${ACME_SECOND_ADMIN_ID}`, acmeAdmin);

      expect(response.status).toBe(403);
      expect(response.body).toMatchObject({ code: 'FORBIDDEN_ROLE' });
      await expect(
        prisma.user.findUniqueOrThrow({ where: { id: ACME_SECOND_ADMIN_ID } }),
      ).resolves.toMatchObject({ isActive: true });
    });

    it('lets the building admin deactivate a company admin', async () => {
      const response = await remove(`${ACME_USERS}/${ACME_ADMIN_ID}`, buildingAdmin);

      expect(response.status).toBe(204);
      await expect(
        prisma.user.findUniqueOrThrow({ where: { id: ACME_ADMIN_ID } }),
      ).resolves.toMatchObject({ isActive: false });
    });

    it('refuses an admin deactivating themselves', async () => {
      const response = await remove(`${ACME_USERS}/${ACME_ADMIN_ID}`, acmeAdmin);

      expect(response.status).toBe(422);
      expect(response.body).toMatchObject({ code: 'CANNOT_DEACTIVATE_SELF' });
    });

    it('answers 404 for a user outside the company and for another company', async () => {
      const userOfBeta = await remove(`${ACME_USERS}/${BETA_ORGANIZER_ID}`, acmeAdmin);
      const unknownUser = await remove(`${ACME_USERS}/${UNKNOWN_ID}`, acmeAdmin);
      const betaCompany = await remove(`${BETA_USERS}/${BETA_ORGANIZER_ID}`, acmeAdmin);

      expect(userOfBeta.status).toBe(404);
      expect(userOfBeta.body).toMatchObject({ code: 'USER_NOT_FOUND' });
      expect(unknownUser.status).toBe(404);
      expect(unknownUser.body).toMatchObject({ code: 'USER_NOT_FOUND' });
      expect(betaCompany.status).toBe(404);
      expect(betaCompany.body).toMatchObject({ code: 'COMPANY_NOT_FOUND' });
      await expect(
        prisma.user.findUniqueOrThrow({ where: { id: BETA_ORGANIZER_ID } }),
      ).resolves.toMatchObject({ isActive: true });
    });

    it('is not for employees', async () => {
      const response = await remove(`${ACME_USERS}/${ACME_GUEST_ID}`, acmeEmployee);

      expect(response.status).toBe(403);
      expect(response.body).toMatchObject({ code: 'FORBIDDEN_ROLE' });
    });

    it('refuses ids that are not UUIDs', async () => {
      const response = await remove(`${ACME_USERS}/bruno`, acmeAdmin);

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        code: 'VALIDATION_ERROR',
        errors: [{ field: 'userId', code: 'IS_UUID' }],
      });
    });
  });
});
