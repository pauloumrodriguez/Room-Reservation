import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types';

import type { PrismaClient } from '../../../src/generated/prisma/client';
import type { Actor } from '../../../src/shared/domain/actor';
import { accessTokenFor, NOW, startApp } from '../http-app';
import {
  ACME_ADMIN_ID,
  ACME_GUEST_ID,
  ACME_ID,
  ACME_ORGANIZER_ID,
  BETA_ID,
  BUILDING_ADMIN_ID,
  CLOSED_ROOM_ID,
  MAIN_ROOM_ID,
  seedBuilding,
} from '../seed';
import { clearDatabase, connect } from '../test-database';

const UNKNOWN_BOOKING_ID = '40000000-0000-4000-8000-000000000099';

const ana: Actor = { id: ACME_ORGANIZER_ID, companyId: ACME_ID, role: 'EMPLOYEE' };
const alice: Actor = { id: ACME_ADMIN_ID, companyId: ACME_ID, role: 'COMPANY_ADMIN' };
const buildingAdmin: Actor = { id: BUILDING_ADMIN_ID, companyId: null, role: 'BUILDING_ADMIN' };

interface Call {
  method: 'get' | 'post' | 'patch' | 'delete';
  url: string;
  body?: object;
  ifMatch?: string;
}

const NEW_BOOKING = {
  roomId: MAIN_ROOM_ID,
  title: 'Kickoff',
  startTime: '2030-06-10T09:00:00-03:00',
  endTime: '2030-06-10T10:00:00-03:00',
  guestIds: [ACME_GUEST_ID],
};

const CREATE_BOOKING: Call = { method: 'post', url: '/api/v1/bookings', body: NEW_BOOKING };

const CREATE_FABIO: Call = {
  method: 'post',
  url: `/api/v1/companies/${ACME_ID}/users`,
  body: {
    name: 'Fabio Acme',
    email: 'fabio.acme@example.com',
    password: 'Initial-Passw0rd',
    role: 'EMPLOYEE',
  },
};

const DEACTIVATE_BRUNO: Call = {
  method: 'delete',
  url: `/api/v1/companies/${ACME_ID}/users/${ACME_GUEST_ID}`,
};

// What Ana, an employee, may ask for. Each one reaches the database, where it stops.
const EMPLOYEE_CALLS: Call[] = [
  { method: 'get', url: '/api/v1/me' },
  { method: 'get', url: '/api/v1/rooms' },
  { method: 'get', url: `/api/v1/rooms/${MAIN_ROOM_ID}` },
  { method: 'get', url: '/api/v1/availability?date=2030-06-10' },
  { method: 'get', url: `/api/v1/companies/${ACME_ID}/users` },
  { method: 'get', url: '/api/v1/bookings?from=2030-06-10&to=2030-06-10' },
  { method: 'get', url: `/api/v1/bookings/${UNKNOWN_BOOKING_ID}` },
  CREATE_BOOKING,
  {
    method: 'patch',
    url: `/api/v1/bookings/${UNKNOWN_BOOKING_ID}`,
    body: { title: 'Kickoff (moved)' },
    ifMatch: '"1"',
  },
  { method: 'post', url: `/api/v1/bookings/${UNKNOWN_BOOKING_ID}/cancel`, ifMatch: '"1"' },
];

const COMPANY_ADMIN_CALLS: Call[] = [CREATE_FABIO, DEACTIVATE_BRUNO];

const BUILDING_ADMIN_CALLS: Call[] = [
  { method: 'post', url: '/api/v1/rooms', body: { name: 'Ipe Room', capacity: 4 } },
  { method: 'patch', url: `/api/v1/rooms/${MAIN_ROOM_ID}`, body: { capacity: 6 } },
  { method: 'post', url: `/api/v1/rooms/${MAIN_ROOM_ID}/deactivate` },
  { method: 'post', url: `/api/v1/rooms/${CLOSED_ROOM_ID}/activate` },
  { method: 'post', url: '/api/v1/companies', body: { name: 'Initech' } },
  { method: 'get', url: '/api/v1/companies' },
  { method: 'delete', url: `/api/v1/companies/${BETA_ID}` },
];

const describeCall = ({ method, url }: Call) => `${method.toUpperCase()} ${url}`;

// An access token lives for 15 minutes and only proves who signed in. Every request
// also checks, in the transaction that does its work, that the caller and their company
// are still active: a deactivation stops the next request, not the next login.
describe('Deactivated callers over HTTP', () => {
  let app: INestApplication<App>;
  let prisma: PrismaClient;
  const tokens = new Map<Actor, string>();

  beforeAll(async () => {
    prisma = connect();
    app = await startApp();

    for (const actor of [ana, alice, buildingAdmin]) {
      tokens.set(actor, await accessTokenFor(actor));
    }
  });

  beforeEach(async () => {
    await clearDatabase(prisma);
    await seedBuilding(prisma);
  });

  afterAll(async () => {
    await app.close();
    await prisma.$disconnect();
  });

  const send = (actor: Actor, { method, url, body, ifMatch }: Call) => {
    let call = request(app.getHttpServer())
      [method](url)
      .set('Authorization', `Bearer ${tokens.get(actor) ?? ''}`);

    if (ifMatch !== undefined) {
      call = call.set('If-Match', ifMatch);
    }

    return body === undefined ? call : call.send(body);
  };

  const deactivateUser = (id: string) =>
    prisma.user.update({ where: { id }, data: { isActive: false, deactivatedAt: NOW } });

  const deactivateCompany = (id: string) =>
    prisma.company.update({ where: { id }, data: { isActive: false, deactivatedAt: NOW } });

  const expectUnauthenticated = (response: request.Response) => {
    expect(response.status).toBe(401);
    expect(response.body).toMatchObject({ status: 401, code: 'UNAUTHENTICATED' });
  };

  it.each(EMPLOYEE_CALLS.map((call) => [describeCall(call), call] as const))(
    'answers 401 to an employee deactivated after signing in: %s',
    async (_name, call) => {
      await deactivateUser(ACME_ORGANIZER_ID);

      expectUnauthenticated(await send(ana, call));
    },
  );

  it.each(EMPLOYEE_CALLS.map((call) => [describeCall(call), call] as const))(
    'answers 401 to an employee whose company was deactivated: %s',
    async (_name, call) => {
      await deactivateCompany(ACME_ID);

      expectUnauthenticated(await send(ana, call));
    },
  );

  it.each(COMPANY_ADMIN_CALLS.map((call) => [describeCall(call), call] as const))(
    'answers 401 to a company admin deactivated after signing in: %s',
    async (_name, call) => {
      await deactivateUser(ACME_ADMIN_ID);

      expectUnauthenticated(await send(alice, call));
    },
  );

  it.each(BUILDING_ADMIN_CALLS.map((call) => [describeCall(call), call] as const))(
    'answers 401 to a building admin deactivated after signing in: %s',
    async (_name, call) => {
      await deactivateUser(BUILDING_ADMIN_ID);

      expectUnauthenticated(await send(buildingAdmin, call));
    },
  );

  it('writes nothing for a deactivated caller', async () => {
    await deactivateUser(ACME_ORGANIZER_ID);
    await deactivateUser(ACME_ADMIN_ID);

    await send(ana, CREATE_BOOKING);
    await send(alice, CREATE_FABIO);
    await send(alice, DEACTIVATE_BRUNO);

    expect(await prisma.booking.count()).toBe(0);
    expect(await prisma.user.count({ where: { email: 'fabio.acme@example.com' } })).toBe(0);
    expect(
      await prisma.user.findUniqueOrThrow({
        where: { id: ACME_GUEST_ID },
        select: { isActive: true },
      }),
    ).toEqual({ isActive: true });
  });
});
