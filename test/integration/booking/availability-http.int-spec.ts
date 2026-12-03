import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types';

import type { PrismaClient } from '../../../src/generated/prisma/client';
import type { Actor } from '../../../src/shared/domain/actor';
import { insertBookings } from '../booking-rows';
import { accessTokenFor, startApp } from '../http-app';
import {
  ACME_GUEST_ID,
  ACME_ID,
  ACME_ORGANIZER_ID,
  ACME_OTHER_GUEST_ID,
  BETA_ID,
  BETA_ORGANIZER_ID,
  BUILDING_ADMIN_ID,
  CLOSED_ROOM_ID,
  MAIN_ROOM_ID,
  SMALL_ROOM_ID,
  seedBuilding,
} from '../seed';
import { clearDatabase, connect } from '../test-database';

const ACME_ADMIN_ID = '20000000-0000-4000-8000-000000000007';
const UNKNOWN_ID = '30000000-0000-4000-8000-000000000099';
const ACME_PLANNING_ID = '40000000-0000-4000-8000-000000000001';
const BETA_BOARD_ID = '40000000-0000-4000-8000-000000000002';
const ACME_CANCELLED_ID = '40000000-0000-4000-8000-000000000003';
const ACME_LATE_ID = '40000000-0000-4000-8000-000000000004';

const buildingAdmin: Actor = { id: BUILDING_ADMIN_ID, companyId: null, role: 'BUILDING_ADMIN' };
const acmeAdmin: Actor = { id: ACME_ADMIN_ID, companyId: ACME_ID, role: 'COMPANY_ADMIN' };
const acmeEmployee: Actor = { id: ACME_ORGANIZER_ID, companyId: ACME_ID, role: 'EMPLOYEE' };
const betaEmployee: Actor = { id: BETA_ORGANIZER_ID, companyId: BETA_ID, role: 'EMPLOYEE' };

// 2030-06-03 in São Paulo runs from 03:00Z to 03:00Z of the next day.
const DAY = '2030-06-03';

const GRID_HEADER = {
  date: DAY,
  timezone: 'America/Sao_Paulo',
  businessHours: { opensAt: '08:00', closesAt: '23:00' },
  slotMinutes: 15,
};

const ACME_PLANNING = {
  id: ACME_PLANNING_ID,
  title: 'Sprint planning',
  organizer: { id: ACME_ORGANIZER_ID, name: 'Ana Acme' },
  guestCount: 2,
};

const BETA_BOARD = {
  id: BETA_BOARD_ID,
  title: 'Board meeting',
  organizer: { id: BETA_ORGANIZER_ID, name: 'Eva Beta' },
  guestCount: 0,
};

// The main room as each company sees it on DAY: the times of both bookings, and the
// details of its own booking only.
const mainRoom = (acme: object | null, beta: object | null) => ({
  roomId: MAIN_ROOM_ID,
  name: 'Main',
  capacity: 8,
  occupied: [
    {
      startTime: '2030-06-03T12:00:00.000Z',
      endTime: '2030-06-03T13:00:00.000Z',
      availability: 'OCCUPIED',
      booking: acme,
    },
    {
      startTime: '2030-06-03T14:00:00.000Z',
      endTime: '2030-06-03T15:30:00.000Z',
      availability: 'OCCUPIED',
      booking: beta,
    },
  ],
});

const SMALL_ROOM = { roomId: SMALL_ROOM_ID, name: 'Small', capacity: 4, occupied: [] };

interface Grid {
  rooms: { roomId: string; occupied: unknown[] }[];
}

// The privacy rule between companies, seen from each role, from the access token
// to the database.
describe('Availability over HTTP', () => {
  let app: INestApplication<App>;
  let prisma: PrismaClient;
  const tokens = new Map<Actor, string>();

  beforeAll(async () => {
    prisma = connect();
    app = await startApp();

    for (const actor of [buildingAdmin, acmeAdmin, acmeEmployee, betaEmployee]) {
      tokens.set(actor, await accessTokenFor(actor));
    }
  });

  beforeEach(async () => {
    await clearDatabase(prisma);
    await seedBuilding(prisma);
    await insertBookings(prisma, [
      {
        id: ACME_PLANNING_ID,
        companyId: ACME_ID,
        organizerId: ACME_ORGANIZER_ID,
        roomId: MAIN_ROOM_ID,
        title: 'Sprint planning',
        start: '2030-06-03T12:00:00Z',
        end: '2030-06-03T13:00:00Z',
        guestIds: [ACME_GUEST_ID, ACME_OTHER_GUEST_ID],
      },
      {
        id: BETA_BOARD_ID,
        companyId: BETA_ID,
        organizerId: BETA_ORGANIZER_ID,
        roomId: MAIN_ROOM_ID,
        title: 'Board meeting',
        start: '2030-06-03T14:00:00Z',
        end: '2030-06-03T15:30:00Z',
      },
      {
        id: ACME_CANCELLED_ID,
        companyId: ACME_ID,
        organizerId: ACME_ORGANIZER_ID,
        roomId: SMALL_ROOM_ID,
        start: '2030-06-03T16:00:00Z',
        end: '2030-06-03T17:00:00Z',
        cancelled: true,
      },
      // 22:00 to 23:00 of 2030-06-02 in São Paulo, although the UTC date is the 3rd.
      {
        id: ACME_LATE_ID,
        companyId: ACME_ID,
        organizerId: ACME_ORGANIZER_ID,
        roomId: SMALL_ROOM_ID,
        title: 'Late review',
        start: '2030-06-03T01:00:00Z',
        end: '2030-06-03T02:00:00Z',
      },
    ]);
  });

  afterAll(async () => {
    await app.close();
    await prisma.$disconnect();
  });

  const bearer = (actor: Actor): string => `Bearer ${tokens.get(actor) ?? ''}`;
  const get = (url: string, actor: Actor) =>
    request(app.getHttpServer()).get(url).set('Authorization', bearer(actor));

  it('shows the details of the bookings of the caller company only', async () => {
    for (const actor of [acmeEmployee, acmeAdmin]) {
      const response = await get(`/api/v1/availability?date=${DAY}`, actor);

      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        ...GRID_HEADER,
        rooms: [mainRoom(ACME_PLANNING, null), SMALL_ROOM],
      });
    }

    const beta = await get(`/api/v1/availability?date=${DAY}`, betaEmployee);

    expect(beta.body).toEqual({ ...GRID_HEADER, rooms: [mainRoom(null, BETA_BOARD), SMALL_ROOM] });
  });

  it('shows the building admin the times without any details', async () => {
    const response = await get(`/api/v1/availability?date=${DAY}`, buildingAdmin);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ ...GRID_HEADER, rooms: [mainRoom(null, null), SMALL_ROOM] });
  });

  it('uses the local day of the building, not the UTC day', async () => {
    const response = await get('/api/v1/availability?date=2030-06-02', acmeEmployee);
    const grid = response.body as Grid;

    expect(grid.rooms.find((room) => room.roomId === SMALL_ROOM_ID)?.occupied).toEqual([
      {
        startTime: '2030-06-03T01:00:00.000Z',
        endTime: '2030-06-03T02:00:00.000Z',
        availability: 'OCCUPIED',
        booking: {
          id: ACME_LATE_ID,
          title: 'Late review',
          organizer: { id: ACME_ORGANIZER_ID, name: 'Ana Acme' },
          guestCount: 0,
        },
      },
    ]);
  });

  it('answers any day, in the past too', async () => {
    const response = await get('/api/v1/availability?date=2019-02-16', acmeEmployee);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      ...GRID_HEADER,
      date: '2019-02-16',
      rooms: [{ roomId: MAIN_ROOM_ID, name: 'Main', capacity: 8, occupied: [] }, SMALL_ROOM],
    });
  });

  it('answers the grid of the one room asked for', async () => {
    const response = await get(
      `/api/v1/availability?date=${DAY}&roomId=${MAIN_ROOM_ID}`,
      betaEmployee,
    );

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ ...GRID_HEADER, rooms: [mainRoom(null, BETA_BOARD)] });
  });

  it('shows an inactive room to the building admin only', async () => {
    const admin = await get(
      `/api/v1/availability?date=${DAY}&roomId=${CLOSED_ROOM_ID}`,
      buildingAdmin,
    );
    const employee = await get(
      `/api/v1/availability?date=${DAY}&roomId=${CLOSED_ROOM_ID}`,
      acmeEmployee,
    );
    const unknown = await get(
      `/api/v1/availability?date=${DAY}&roomId=${UNKNOWN_ID}`,
      acmeEmployee,
    );

    expect(admin.status).toBe(200);
    expect(admin.body).toEqual({
      ...GRID_HEADER,
      rooms: [{ roomId: CLOSED_ROOM_ID, name: 'Closed', capacity: 6, occupied: [] }],
    });
    // An inactive room answers exactly like one that does not exist.
    expect(employee.status).toBe(404);
    expect(employee.body).toMatchObject({ code: 'ROOM_NOT_FOUND' });
    expect(unknown.status).toBe(404);
    expect(unknown.body).toMatchObject({ code: 'ROOM_NOT_FOUND' });
  });

  it.each([
    ['', 'date', 'IS_LOCAL_DATE'],
    ['date=2030-02-30', 'date', 'IS_LOCAL_DATE'],
    ['date=03/06/2030', 'date', 'IS_LOCAL_DATE'],
    ['date=2030-06-03&date=2030-06-04', 'date', 'IS_LOCAL_DATE'],
    [`date=${DAY}&roomId=main`, 'roomId', 'IS_UUID'],
    [`date=${DAY}&room=${MAIN_ROOM_ID}`, 'room', 'UNKNOWN_FIELD'],
  ])('refuses ?%s', async (queryString, field, code) => {
    const response = await get(`/api/v1/availability?${queryString}`, acmeEmployee);

    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({ code: 'VALIDATION_ERROR', errors: [{ field, code }] });
  });

  it('asks for an access token', async () => {
    const response = await request(app.getHttpServer()).get(`/api/v1/availability?date=${DAY}`);

    expect(response.status).toBe(401);
    expect(response.body).toMatchObject({ code: 'UNAUTHENTICATED' });
  });
});
