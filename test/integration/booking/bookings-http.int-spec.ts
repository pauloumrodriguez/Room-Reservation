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
const UNKNOWN_ID = '40000000-0000-4000-8000-000000000099';
const FABIO_ID = '20000000-0000-4000-8000-000000000008';
const GABI_ID = '20000000-0000-4000-8000-000000000009';
const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

// Ana organizes, Bruno is her guest, Carla is a coworker of both.
const ana: Actor = { id: ACME_ORGANIZER_ID, companyId: ACME_ID, role: 'EMPLOYEE' };
const bruno: Actor = { id: ACME_GUEST_ID, companyId: ACME_ID, role: 'EMPLOYEE' };
const carla: Actor = { id: ACME_OTHER_GUEST_ID, companyId: ACME_ID, role: 'EMPLOYEE' };
const acmeAdmin: Actor = { id: ACME_ADMIN_ID, companyId: ACME_ID, role: 'COMPANY_ADMIN' };
const eva: Actor = { id: BETA_ORGANIZER_ID, companyId: BETA_ID, role: 'EMPLOYEE' };
const buildingAdmin: Actor = { id: BUILDING_ADMIN_ID, companyId: null, role: 'BUILDING_ADMIN' };

const PLANNING_ID = '40000000-0000-4000-8000-000000000001';
const DESIGN_REVIEW_ID = '40000000-0000-4000-8000-000000000002';
const RETRO_ID = '40000000-0000-4000-8000-000000000003';
const BOARD_ID = '40000000-0000-4000-8000-000000000004';
const LATE_REVIEW_ID = '40000000-0000-4000-8000-000000000005';
const PAST_SYNC_ID = '40000000-0000-4000-8000-000000000006';

const ANA = { id: ACME_ORGANIZER_ID, name: 'Ana Acme' };
const BRUNO = { id: ACME_GUEST_ID, name: 'Bruno Acme' };
const CARLA = { id: ACME_OTHER_GUEST_ID, name: 'Carla Acme' };

// São Paulo is 3 hours behind UTC all year round.
const PLANNING = {
  id: PLANNING_ID,
  roomId: MAIN_ROOM_ID,
  title: 'Sprint planning',
  startTime: '2030-06-03T12:00:00.000Z',
  endTime: '2030-06-03T13:00:00.000Z',
  status: 'CONFIRMED',
  organizer: ANA,
  guests: [BRUNO],
  allowGuestsToEdit: false,
  version: 1,
  createdAt: expect.any(String) as string,
  updatedAt: expect.any(String) as string,
};

// The new booking that the POST tests ask for, on a day nobody uses.
const NEW_BOOKING = {
  roomId: MAIN_ROOM_ID,
  title: '  Kickoff  ',
  startTime: '2030-06-10T09:00:00-03:00',
  endTime: '2030-06-10T10:30:00-03:00',
  guestIds: [ACME_OTHER_GUEST_ID, ACME_GUEST_ID],
};

interface BookingBody {
  id: string;
  title: string;
  status: string;
  version: number;
}

interface PageBody {
  data: BookingBody[];
  nextCursor: string | null;
}

// Every route of the booking contract, from the access token to the database.
describe('Bookings over HTTP', () => {
  let app: INestApplication<App>;
  let prisma: PrismaClient;
  const tokens = new Map<Actor, string>();

  beforeAll(async () => {
    prisma = connect();
    app = await startApp();

    for (const actor of [ana, bruno, carla, acmeAdmin, eva, buildingAdmin]) {
      tokens.set(actor, await accessTokenFor(actor));
    }
  });

  beforeEach(async () => {
    await clearDatabase(prisma);
    await seedBuilding(prisma);
    await insertBookings(prisma, [
      {
        id: PLANNING_ID,
        companyId: ACME_ID,
        organizerId: ACME_ORGANIZER_ID,
        roomId: MAIN_ROOM_ID,
        title: 'Sprint planning',
        start: '2030-06-03T12:00:00Z',
        end: '2030-06-03T13:00:00Z',
        guestIds: [ACME_GUEST_ID],
      },
      {
        id: DESIGN_REVIEW_ID,
        companyId: ACME_ID,
        organizerId: ACME_OTHER_GUEST_ID,
        roomId: SMALL_ROOM_ID,
        title: 'Design review',
        start: '2030-06-04T14:00:00Z',
        end: '2030-06-04T15:00:00Z',
      },
      {
        id: RETRO_ID,
        companyId: ACME_ID,
        organizerId: ACME_ORGANIZER_ID,
        roomId: MAIN_ROOM_ID,
        title: 'Retro',
        start: '2030-06-05T12:00:00Z',
        end: '2030-06-05T13:00:00Z',
        cancelled: true,
      },
      {
        id: BOARD_ID,
        companyId: BETA_ID,
        organizerId: BETA_ORGANIZER_ID,
        roomId: MAIN_ROOM_ID,
        title: 'Board meeting',
        start: '2030-06-03T14:00:00Z',
        end: '2030-06-03T15:00:00Z',
      },
      // 22:00 to 23:00 of 2030-06-05 in São Paulo, although the UTC date is the 6th.
      {
        id: LATE_REVIEW_ID,
        companyId: ACME_ID,
        organizerId: ACME_ORGANIZER_ID,
        roomId: SMALL_ROOM_ID,
        title: 'Late review',
        start: '2030-06-06T01:00:00Z',
        end: '2030-06-06T02:00:00Z',
      },
      {
        id: PAST_SYNC_ID,
        companyId: ACME_ID,
        organizerId: ACME_ORGANIZER_ID,
        roomId: MAIN_ROOM_ID,
        title: 'Past sync',
        start: '2020-06-03T12:00:00Z',
        end: '2020-06-03T13:00:00Z',
      },
    ]);
  });

  afterAll(async () => {
    await app.close();
    await prisma.$disconnect();
  });

  const server = () => request(app.getHttpServer());
  const bearer = (actor: Actor): string => `Bearer ${tokens.get(actor) ?? ''}`;
  const get = (url: string, actor: Actor) => server().get(url).set('Authorization', bearer(actor));
  const create = (actor: Actor, body: object, idempotencyKey?: string) => {
    const call = server().post('/api/v1/bookings').set('Authorization', bearer(actor));

    return (idempotencyKey === undefined ? call : call.set('Idempotency-Key', idempotencyKey)).send(
      body,
    );
  };
  const edit = (id: string, actor: Actor, body: object, ifMatch?: string) => {
    const call = server().patch(`/api/v1/bookings/${id}`).set('Authorization', bearer(actor));

    return (ifMatch === undefined ? call : call.set('If-Match', ifMatch)).send(body);
  };
  const cancel = (id: string, actor: Actor, ifMatch?: string) => {
    const call = server().post(`/api/v1/bookings/${id}/cancel`).set('Authorization', bearer(actor));

    return ifMatch === undefined ? call : call.set('If-Match', ifMatch);
  };

  const bookingRow = (id: string) => prisma.booking.findUniqueOrThrow({ where: { id } });
  const idsOf = (body: unknown): string[] => (body as PageBody).data.map((booking) => booking.id);

  describe('POST /bookings', () => {
    it('creates the booking for the caller and answers it with Location and ETag', async () => {
      const response = await create(ana, NEW_BOOKING);
      const booking = response.body as BookingBody;

      expect(response.status).toBe(201);
      expect(booking).toEqual({
        id: expect.stringMatching(UUID_V7) as string,
        roomId: MAIN_ROOM_ID,
        title: 'Kickoff',
        startTime: '2030-06-10T12:00:00.000Z',
        endTime: '2030-06-10T13:30:00.000Z',
        status: 'CONFIRMED',
        organizer: ANA,
        guests: [BRUNO, CARLA],
        allowGuestsToEdit: false,
        version: 1,
        createdAt: expect.any(String) as string,
        updatedAt: expect.any(String) as string,
      });
      expect(response.headers.location).toBe(`/api/v1/bookings/${booking.id}`);
      expect(response.headers.etag).toBe('"1"');

      const created = await get(response.headers.location ?? '', bruno);

      expect(created.status).toBe(200);
      expect(created.body).toEqual(booking);
    });

    it('answers the booking again, as it is now, to a repeated Idempotency-Key', async () => {
      const key = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
      const first = await create(ana, NEW_BOOKING, key);
      const id = (first.body as BookingBody).id;

      // The same request, written another way: UTC times and the guests in another order.
      const again = await create(
        ana,
        {
          ...NEW_BOOKING,
          startTime: '2030-06-10T12:00:00Z',
          endTime: '2030-06-10T13:30:00Z',
          guestIds: [ACME_GUEST_ID, ACME_OTHER_GUEST_ID],
        },
        key,
      );

      expect(again.status).toBe(201);
      expect(again.body).toEqual(first.body);
      expect(again.headers.location).toBe(`/api/v1/bookings/${id}`);

      await edit(id, ana, { title: 'Kickoff (moved)' }, '"1"');
      const afterAnEdit = await create(ana, NEW_BOOKING, key);

      expect(afterAnEdit.body).toMatchObject({ id, title: 'Kickoff (moved)', version: 2 });
      expect(afterAnEdit.headers.etag).toBe('"2"');
      expect(await prisma.booking.count()).toBe(7);
    });

    it('refuses an Idempotency-Key already used for another request', async () => {
      const key = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
      await create(ana, NEW_BOOKING, key);

      const response = await create(ana, { ...NEW_BOOKING, title: 'Another kickoff' }, key);

      expect(response.status).toBe(422);
      expect(response.body).toMatchObject({ code: 'IDEMPOTENCY_KEY_REUSED' });
      expect(await prisma.booking.count()).toBe(7);
    });

    it('refuses an Idempotency-Key that is not a UUID', async () => {
      const response = await create(ana, NEW_BOOKING, 'kickoff-1');

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        code: 'VALIDATION_ERROR',
        errors: [{ field: 'Idempotency-Key', code: 'IS_UUID' }],
      });
    });

    it.each([
      [{ roomId: 'main' }, 'roomId', 'IS_UUID'],
      [{ title: 42 }, 'title', 'IS_STRING'],
      [{ startTime: '2030-06-10T09:00:00' }, 'startTime', 'IS_INSTANT'],
      [{ startTime: '2030-06-10 09:00' }, 'startTime', 'IS_INSTANT'],
      [{ endTime: '2030-02-30T10:00:00-03:00' }, 'endTime', 'IS_INSTANT'],
      [{ endTime: '2030-06-10T12:00:00Z' }, 'endTime', 'END_NOT_AFTER_START'],
      [{ guestIds: ACME_GUEST_ID }, 'guestIds', 'IS_ARRAY'],
      [{ guestIds: ['bruno'] }, 'guestIds', 'IS_UUID'],
      [
        { guestIds: Array.from({ length: 101 }, () => ACME_GUEST_ID) },
        'guestIds',
        'ARRAY_MAX_SIZE',
      ],
      [{ allowGuestsToEdit: 'yes' }, 'allowGuestsToEdit', 'IS_BOOLEAN'],
      [{ organizerId: ACME_GUEST_ID }, 'organizerId', 'UNKNOWN_FIELD'],
      [{ companyId: BETA_ID }, 'companyId', 'UNKNOWN_FIELD'],
    ])('refuses %j', async (change, field, code) => {
      const response = await create(ana, { ...NEW_BOOKING, ...change });

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({ code: 'VALIDATION_ERROR', errors: [{ field, code }] });
    });

    it('answers every broken rule of the domain at once', async () => {
      const response = await create(ana, {
        ...NEW_BOOKING,
        title: 'Hi',
        startTime: '2030-06-10T07:00:00-03:00',
        endTime: '2030-06-10T07:20:00-03:00',
        guestIds: [ACME_ORGANIZER_ID, BETA_ORGANIZER_ID],
      });

      expect(response.status).toBe(422);
      expect(response.body).toMatchObject({ code: 'RULE_VIOLATIONS' });
      expect(
        (response.body as { errors: { code: string }[] }).errors.map(({ code }) => code),
      ).toEqual([
        'OUTSIDE_BUSINESS_HOURS',
        'INVALID_TIME_GRANULARITY',
        'BOOKING_TOO_SHORT',
        'INVALID_GUEST',
        'ORGANIZER_CANNOT_BE_GUEST',
        'INVALID_BOOKING_TITLE',
      ]);
    });

    it.each([
      [
        'a day in the past',
        { startTime: '2020-06-10T09:00:00-03:00', endTime: '2020-06-10T10:00:00-03:00' },
        'BOOKING_IN_PAST',
      ],
      ['an inactive room', { roomId: CLOSED_ROOM_ID }, 'ROOM_INACTIVE'],
    ])('refuses %s', async (_case, change, code) => {
      const response = await create(ana, { ...NEW_BOOKING, ...change });

      expect(response.status).toBe(422);
      expect(response.body).toMatchObject({ code: 'RULE_VIOLATIONS', errors: [{ code }] });
    });

    // The database counts the title in Unicode characters, and so does the domain: an
    // emoji is one character, even if JavaScript stores it as two code units.
    it('counts the title in Unicode characters, as the database does', async () => {
      const tooShort = await create(ana, { ...NEW_BOOKING, title: '\u{1F680}\u{1F680}' });
      const longest = await create(ana, { ...NEW_BOOKING, title: '\u{1F680}'.repeat(100) });

      expect(tooShort.status).toBe(422);
      expect(tooShort.body).toMatchObject({ errors: [{ code: 'INVALID_BOOKING_TITLE' }] });
      expect(longest.status).toBe(201);
    });

    // The small room holds 4: Ana and four guests make 5. A guest listed twice counts once.
    it('refuses more people than the room holds', async () => {
      await prisma.user.createMany({
        data: [FABIO_ID, GABI_ID].map((id, index) => ({
          id,
          companyId: ACME_ID,
          name: index === 0 ? 'Fabio Acme' : 'Gabi Acme',
          email: index === 0 ? 'fabio.acme@example.com' : 'gabi.acme@example.com',
          passwordHash: 'not-a-real-hash',
          role: 'EMPLOYEE' as const,
        })),
      });
      const guestIds = [ACME_GUEST_ID, ACME_OTHER_GUEST_ID, FABIO_ID];

      const fits = await create(ana, {
        ...NEW_BOOKING,
        roomId: SMALL_ROOM_ID,
        guestIds: [...guestIds, FABIO_ID],
      });
      const tooMany = await create(ana, {
        ...NEW_BOOKING,
        roomId: SMALL_ROOM_ID,
        startTime: '2030-06-10T14:00:00-03:00',
        endTime: '2030-06-10T15:00:00-03:00',
        guestIds: [...guestIds, GABI_ID],
      });

      expect(fits.status).toBe(201);
      expect(tooMany.status).toBe(422);
      expect(tooMany.body).toMatchObject({
        code: 'RULE_VIOLATIONS',
        errors: [{ code: 'ROOM_CAPACITY_EXCEEDED' }],
      });
    });

    it('answers 404 for a room that does not exist', async () => {
      const response = await create(ana, { ...NEW_BOOKING, roomId: UNKNOWN_ID });

      expect(response.status).toBe(404);
      expect(response.body).toMatchObject({ code: 'ROOM_NOT_FOUND' });
    });

    // The Beta board meeting takes the main room from 11:00 to 12:00 local time.
    it('refuses a time another booking of the room already has, whatever its company', async () => {
      const response = await create(ana, {
        ...NEW_BOOKING,
        startTime: '2030-06-03T11:30:00-03:00',
        endTime: '2030-06-03T12:30:00-03:00',
      });

      expect(response.status).toBe(409);
      expect(response.body).toMatchObject({ code: 'BOOKING_CONFLICT' });
    });
  });

  describe('GET /bookings', () => {
    const LIST = '/api/v1/bookings?from=2030-06-03&to=2030-06-05';

    it('lists the confirmed bookings of the caller company by start time', async () => {
      const response = await get(LIST, carla);

      expect(response.status).toBe(200);
      expect(idsOf(response.body)).toEqual([PLANNING_ID, DESIGN_REVIEW_ID, LATE_REVIEW_ID]);
      expect((response.body as PageBody).data[0]).toEqual(PLANNING);
      expect((response.body as PageBody).nextCursor).toBeNull();

      const beta = await get(LIST, eva);

      expect(idsOf(beta.body)).toEqual([BOARD_ID]);
    });

    it('filters by status, room and participant', async () => {
      const cancelled = await get(`${LIST}&status=CANCELLED`, ana);
      const all = await get(`${LIST}&status=ALL`, acmeAdmin);
      const smallRoom = await get(`${LIST}&roomId=${SMALL_ROOM_ID}`, ana);
      const brunoTakesPart = await get(`${LIST}&participant=me`, bruno);
      const carlaTakesPart = await get(`${LIST}&participant=me`, carla);

      expect(idsOf(cancelled.body)).toEqual([RETRO_ID]);
      expect(idsOf(all.body)).toEqual([PLANNING_ID, DESIGN_REVIEW_ID, RETRO_ID, LATE_REVIEW_ID]);
      expect(idsOf(smallRoom.body)).toEqual([DESIGN_REVIEW_ID, LATE_REVIEW_ID]);
      expect(idsOf(brunoTakesPart.body)).toEqual([PLANNING_ID]);
      expect(idsOf(carlaTakesPart.body)).toEqual([DESIGN_REVIEW_ID]);
    });

    it('uses the local days of the building, not the UTC days', async () => {
      const fifth = await get('/api/v1/bookings?from=2030-06-05&to=2030-06-05', ana);
      const sixth = await get('/api/v1/bookings?from=2030-06-06&to=2030-06-06', ana);

      expect(idsOf(fifth.body)).toEqual([LATE_REVIEW_ID]);
      expect(idsOf(sixth.body)).toEqual([]);
    });

    it('answers a period of up to 31 days', async () => {
      const response = await get('/api/v1/bookings?from=2030-06-01&to=2030-07-01', ana);

      expect(response.status).toBe(200);
      expect(idsOf(response.body)).toEqual([PLANNING_ID, DESIGN_REVIEW_ID, LATE_REVIEW_ID]);
    });

    it('goes through the pages with the cursor', async () => {
      const first = await get(`${LIST}&limit=2`, ana);
      const { nextCursor } = first.body as PageBody;

      expect(idsOf(first.body)).toEqual([PLANNING_ID, DESIGN_REVIEW_ID]);
      expect(nextCursor).toEqual(expect.any(String));

      const second = await get(`${LIST}&limit=2&cursor=${nextCursor ?? ''}`, ana);

      expect(idsOf(second.body)).toEqual([LATE_REVIEW_ID]);
      expect((second.body as PageBody).nextCursor).toBeNull();
    });

    it.each([
      ['to=2030-06-05', 'from', 'IS_LOCAL_DATE'],
      ['from=2030-06-03', 'to', 'IS_LOCAL_DATE'],
      ['from=2030-06-03&to=2030-06-31', 'to', 'IS_LOCAL_DATE'],
      ['from=2030-06-05&to=2030-06-03', 'to', 'INVALID_PERIOD'],
      ['from=2030-06-01&to=2030-07-02', 'to', 'INVALID_PERIOD'],
      ['from=2030-06-03&to=2030-06-05&status=DONE', 'status', 'IS_IN'],
      ['from=2030-06-03&to=2030-06-05&participant=you', 'participant', 'IS_IN'],
      ['from=2030-06-03&to=2030-06-05&roomId=main', 'roomId', 'IS_UUID'],
      ['from=2030-06-03&to=2030-06-05&limit=101', 'limit', 'MAX'],
      ['from=2030-06-03&to=2030-06-05&cursor=page-2', 'cursor', 'IS_CURSOR'],
      [`from=2030-06-03&to=2030-06-05&companyId=${BETA_ID}`, 'companyId', 'UNKNOWN_FIELD'],
    ])('refuses ?%s', async (queryString, field, code) => {
      const response = await get(`/api/v1/bookings?${queryString}`, ana);

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({ code: 'VALIDATION_ERROR', errors: [{ field, code }] });
    });
  });

  describe('GET /bookings/{bookingId}', () => {
    it('answers a booking of the caller company with its ETag', async () => {
      const response = await get(`/api/v1/bookings/${PLANNING_ID}`, carla);

      expect(response.status).toBe(200);
      expect(response.headers.etag).toBe('"1"');
      expect(response.body).toEqual(PLANNING);
    });

    it('answers a booking of another company exactly like one that does not exist', async () => {
      for (const id of [BOARD_ID, UNKNOWN_ID]) {
        const response = await get(`/api/v1/bookings/${id}`, ana);

        expect(response.status).toBe(404);
        expect(response.body).toMatchObject({ code: 'BOOKING_NOT_FOUND' });
      }
    });

    it('refuses an id that is not a UUID', async () => {
      const response = await get('/api/v1/bookings/planning', ana);

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({ errors: [{ field: 'bookingId', code: 'IS_UUID' }] });
    });
  });

  describe('PATCH /bookings/{bookingId}', () => {
    it('edits the booking and answers it with the next ETag', async () => {
      const response = await edit(
        PLANNING_ID,
        ana,
        {
          title: 'Sprint planning (moved)',
          startTime: '2030-06-03T10:00:00-03:00',
          endTime: '2030-06-03T11:00:00-03:00',
          guestIds: [ACME_OTHER_GUEST_ID],
        },
        '"1"',
      );

      expect(response.status).toBe(200);
      expect(response.headers.etag).toBe('"2"');
      expect(response.body).toEqual({
        ...PLANNING,
        title: 'Sprint planning (moved)',
        startTime: '2030-06-03T13:00:00.000Z',
        endTime: '2030-06-03T14:00:00.000Z',
        guests: [CARLA],
        version: 2,
      });
    });

    it('lets the company admin edit any booking of the company', async () => {
      const response = await edit(DESIGN_REVIEW_ID, acmeAdmin, { allowGuestsToEdit: true }, '"1"');

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ allowGuestsToEdit: true, version: 2 });
    });

    it('lets a guest edit when the organizer allows it, but not change that permission', async () => {
      await prisma.booking.update({
        where: { id: PLANNING_ID },
        data: { allowGuestsToEdit: true },
      });

      const permission = await edit(PLANNING_ID, bruno, { allowGuestsToEdit: false }, '"1"');
      const title = await edit(PLANNING_ID, bruno, { title: 'Planning' }, '"1"');

      expect(permission.status).toBe(403);
      expect(permission.body).toMatchObject({ code: 'GUEST_CANNOT_CHANGE_FIELD' });
      expect(title.status).toBe(200);
      expect(title.body).toMatchObject({ title: 'Planning', version: 2 });
    });

    it('refuses a guest or a coworker the organizer did not allow', async () => {
      for (const actor of [bruno, carla]) {
        const response = await edit(PLANNING_ID, actor, { title: 'Planning' }, '"1"');

        expect(response.status).toBe(403);
        expect(response.body).toMatchObject({ code: 'BOOKING_EDIT_FORBIDDEN' });
      }
    });

    it('asks for If-Match and refuses one that is not the current version', async () => {
      const missing = await edit(PLANNING_ID, ana, { title: 'Planning' });

      expect(missing.status).toBe(428);
      expect(missing.body).toMatchObject({ code: 'IF_MATCH_REQUIRED' });

      for (const ifMatch of ['"2"', '1', 'W/"1"', '*', '"1", "2"']) {
        const response = await edit(PLANNING_ID, ana, { title: 'Planning' }, ifMatch);

        expect(response.status).toBe(412);
        expect(response.body).toMatchObject({ code: 'VERSION_MISMATCH' });
      }

      expect(await bookingRow(PLANNING_ID)).toMatchObject({ title: 'Sprint planning', version: 1 });
    });

    it.each([
      [{}, undefined, 'EMPTY_BODY'],
      [{ startTime: '2030-06-03T10:00:00-03:00' }, 'endTime', 'IS_DEFINED'],
      [{ endTime: '2030-06-03T11:00:00-03:00' }, 'startTime', 'IS_DEFINED'],
      [
        { startTime: '2030-06-03T10:00:00-03:00', endTime: '2030-06-03T13:00:00Z' },
        'endTime',
        'END_NOT_AFTER_START',
      ],
      [{ title: null }, 'title', 'IS_STRING'],
      [{ roomId: null }, 'roomId', 'IS_UUID'],
      [{ guestIds: null }, 'guestIds', 'IS_ARRAY'],
      [{ version: 2 }, 'version', 'UNKNOWN_FIELD'],
    ])('refuses %j', async (body, field, code) => {
      const response = await edit(PLANNING_ID, ana, body, '"1"');

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        code: 'VALIDATION_ERROR',
        errors: [field === undefined ? { code } : { field, code }],
      });
    });

    it('answers a booking of another company exactly like one that does not exist', async () => {
      const response = await edit(BOARD_ID, ana, { title: 'Planning' }, '"1"');

      expect(response.status).toBe(404);
      expect(response.body).toMatchObject({ code: 'BOOKING_NOT_FOUND' });
    });

    it('refuses a booking that already started and a time the room does not have', async () => {
      const started = await edit(PAST_SYNC_ID, ana, { title: 'Past sync (late)' }, '"1"');
      // The Beta board meeting takes the main room from 11:00 to 12:00 local time.
      const taken = await edit(
        PLANNING_ID,
        ana,
        { startTime: '2030-06-03T11:00:00-03:00', endTime: '2030-06-03T12:00:00-03:00' },
        '"1"',
      );

      expect(started.status).toBe(409);
      expect(started.body).toMatchObject({ code: 'BOOKING_ALREADY_STARTED' });
      expect(taken.status).toBe(409);
      expect(taken.body).toMatchObject({ code: 'BOOKING_CONFLICT' });
    });

    it('applies the rules of the domain to the new fields', async () => {
      const response = await edit(
        PLANNING_ID,
        ana,
        { startTime: '2030-06-03T22:30:00-03:00', endTime: '2030-06-03T23:30:00-03:00' },
        '"1"',
      );

      expect(response.status).toBe(422);
      expect(response.body).toMatchObject({
        code: 'RULE_VIOLATIONS',
        errors: [{ code: 'OUTSIDE_BUSINESS_HOURS' }],
      });
    });
  });

  describe('POST /bookings/{bookingId}/cancel', () => {
    it('cancels the booking and answers it with the next ETag', async () => {
      const response = await cancel(PLANNING_ID, ana, '"1"');

      expect(response.status).toBe(200);
      expect(response.headers.etag).toBe('"2"');
      expect(response.body).toEqual({ ...PLANNING, status: 'CANCELLED', version: 2 });
    });

    it('lets the company admin cancel any booking of the company', async () => {
      const response = await cancel(DESIGN_REVIEW_ID, acmeAdmin, '"1"');

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ status: 'CANCELLED' });
    });

    it('refuses a guest, even one allowed to edit', async () => {
      await prisma.booking.update({
        where: { id: PLANNING_ID },
        data: { allowGuestsToEdit: true },
      });

      const response = await cancel(PLANNING_ID, bruno, '"1"');

      expect(response.status).toBe(403);
      expect(response.body).toMatchObject({ code: 'BOOKING_CANCEL_FORBIDDEN' });
    });

    it('refuses a booking already cancelled or already started', async () => {
      const cancelled = await cancel(RETRO_ID, ana, '"1"');
      const started = await cancel(PAST_SYNC_ID, ana, '"1"');

      expect(cancelled.status).toBe(409);
      expect(cancelled.body).toMatchObject({ code: 'BOOKING_ALREADY_CANCELLED' });
      expect(started.status).toBe(409);
      expect(started.body).toMatchObject({ code: 'BOOKING_ALREADY_STARTED' });
    });

    it('asks for If-Match and refuses one that is not the current version', async () => {
      const missing = await cancel(PLANNING_ID, ana);
      const stale = await cancel(PLANNING_ID, ana, '"2"');

      expect(missing.status).toBe(428);
      expect(missing.body).toMatchObject({ code: 'IF_MATCH_REQUIRED' });
      expect(stale.status).toBe(412);
      expect(stale.body).toMatchObject({ code: 'VERSION_MISMATCH' });
      expect(await bookingRow(PLANNING_ID)).toMatchObject({ status: 'CONFIRMED', version: 1 });
    });

    it('answers a booking of another company exactly like one that does not exist', async () => {
      const response = await cancel(BOARD_ID, ana, '"1"');

      expect(response.status).toBe(404);
      expect(response.body).toMatchObject({ code: 'BOOKING_NOT_FOUND' });
      expect(await bookingRow(BOARD_ID)).toMatchObject({ status: 'CONFIRMED' });
    });
  });

  describe('who may call', () => {
    const routes = [
      ['POST /bookings', () => create(buildingAdmin, NEW_BOOKING)],
      ['GET /bookings', () => get('/api/v1/bookings?from=2030-06-03&to=2030-06-05', buildingAdmin)],
      ['GET /bookings/{id}', () => get(`/api/v1/bookings/${PLANNING_ID}`, buildingAdmin)],
      [
        'PATCH /bookings/{id}',
        () => edit(PLANNING_ID, buildingAdmin, { title: 'Planning' }, '"1"'),
      ],
      ['POST /bookings/{id}/cancel', () => cancel(PLANNING_ID, buildingAdmin, '"1"')],
    ] as const;

    it.each(routes)('keeps the building admin out of %s', async (_route, call) => {
      const response = await call();

      expect(response.status).toBe(403);
      expect(response.body).toMatchObject({ code: 'FORBIDDEN_ROLE' });
    });

    it('asks for an access token', async () => {
      const response = await server().get(`/api/v1/bookings/${PLANNING_ID}`);

      expect(response.status).toBe(401);
      expect(response.body).toMatchObject({ code: 'UNAUTHENTICATED' });
    });
  });
});
