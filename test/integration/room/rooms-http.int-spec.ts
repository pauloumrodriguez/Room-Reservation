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
  BUILDING_ADMIN_ID,
  CLOSED_ROOM_ID,
  MAIN_ROOM_ID,
  SMALL_ROOM_ID,
  seedBuilding,
} from '../seed';
import { clearDatabase, connect } from '../test-database';

const ACME_ADMIN_ID = '20000000-0000-4000-8000-000000000007';
const UNKNOWN_ID = '30000000-0000-4000-8000-000000000099';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const buildingAdmin: Actor = { id: BUILDING_ADMIN_ID, companyId: null, role: 'BUILDING_ADMIN' };
const acmeAdmin: Actor = { id: ACME_ADMIN_ID, companyId: ACME_ID, role: 'COMPANY_ADMIN' };
const acmeEmployee: Actor = { id: ACME_ORGANIZER_ID, companyId: ACME_ID, role: 'EMPLOYEE' };

const MAIN = { id: MAIN_ROOM_ID, name: 'Main', capacity: 8, isActive: true };
const SMALL = { id: SMALL_ROOM_ID, name: 'Small', capacity: 4, isActive: true };
const CLOSED = { id: CLOSED_ROOM_ID, name: 'Closed', capacity: 6, isActive: false };

interface RoomBody {
  id: string;
  name: string;
  capacity: number;
  isActive: boolean;
}

// One request per rule of the permission matrix, from the access token to the database.
describe('Rooms over HTTP', () => {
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
  });

  afterAll(async () => {
    await app.close();
    await prisma.$disconnect();
  });

  const bearer = (actor: Actor): string => `Bearer ${tokens.get(actor) ?? ''}`;
  const get = (url: string, actor: Actor) =>
    request(app.getHttpServer()).get(url).set('Authorization', bearer(actor));
  const post = (url: string, actor: Actor, body?: object) =>
    request(app.getHttpServer()).post(url).set('Authorization', bearer(actor)).send(body);
  const patch = (url: string, actor: Actor, body: object) =>
    request(app.getHttpServer()).patch(url).set('Authorization', bearer(actor)).send(body);

  const roomRow = (id: string) => prisma.room.findUniqueOrThrow({ where: { id } });

  // Ana's weekly sync in the main room, with two guests: three participants.
  const bookMainRoomForThree = (start: string, end: string) =>
    insertBookings(prisma, [
      {
        id: '40000000-0000-4000-8000-000000000001',
        companyId: ACME_ID,
        organizerId: ACME_ORGANIZER_ID,
        roomId: MAIN_ROOM_ID,
        start,
        end,
        guestIds: [ACME_GUEST_ID, ACME_OTHER_GUEST_ID],
      },
    ]);

  describe('POST /rooms', () => {
    it('creates the room and answers it with its Location', async () => {
      const response = await post('/api/v1/rooms', buildingAdmin, {
        name: '  Ipe Room  ',
        capacity: 10,
      });
      const room = response.body as RoomBody;

      expect(response.status).toBe(201);
      expect(room).toEqual({
        id: expect.stringMatching(UUID) as string,
        name: 'Ipe Room',
        capacity: 10,
        isActive: true,
      });
      expect(response.headers.location).toBe(`/api/v1/rooms/${room.id}`);

      const created = await get(response.headers.location ?? '', acmeEmployee);

      expect(created.status).toBe(200);
      expect(created.body).toEqual(room);
    });

    it('refuses the name of another room, ignoring case, even an inactive one', async () => {
      for (const name of ['MAIN', 'closed']) {
        const response = await post('/api/v1/rooms', buildingAdmin, { name, capacity: 4 });

        expect(response.status).toBe(409);
        expect(response.headers['content-type']).toMatch(/^application\/problem\+json/);
        expect(response.body).toMatchObject({
          code: 'ROOM_NAME_ALREADY_IN_USE',
          detail: 'Another room already uses this name.',
        });
      }

      expect(await prisma.room.count()).toBe(3);
    });

    it.each([
      [{ capacity: 4 }, 'name', 'IS_STRING'],
      [{ name: 'Ipe Room' }, 'capacity', 'IS_INT'],
      [{ name: 'Ipe Room', capacity: '4' }, 'capacity', 'IS_INT'],
      [{ name: 'Ipe Room', capacity: 4.5 }, 'capacity', 'IS_INT'],
      [{ name: 'Ipe Room', capacity: 4, isActive: false }, 'isActive', 'UNKNOWN_FIELD'],
    ])('refuses %j', async (body, field, code) => {
      const response = await post('/api/v1/rooms', buildingAdmin, body);

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({ code: 'VALIDATION_ERROR', errors: [{ field, code }] });
      expect((response.body as { errors: unknown[] }).errors).toHaveLength(1);
    });

    // Well-written requests that break a rule of the room: 422, not 400.
    it.each([
      [{ name: ' I ', capacity: 4 }, ['INVALID_ROOM_NAME']],
      [{ name: 'x'.repeat(61), capacity: 4 }, ['INVALID_ROOM_NAME']],
      [{ name: 'Ipe Room', capacity: 0 }, ['INVALID_ROOM_CAPACITY']],
      [{ name: 'Ipe Room', capacity: 101 }, ['INVALID_ROOM_CAPACITY']],
      [{ name: 'I', capacity: 101 }, ['INVALID_ROOM_NAME', 'INVALID_ROOM_CAPACITY']],
    ])('refuses the rules broken by %j', async (body, codes) => {
      const response = await post('/api/v1/rooms', buildingAdmin, body);

      expect(response.status).toBe(422);
      expect(response.body).toMatchObject({ code: 'RULE_VIOLATIONS' });
      expect(
        (response.body as { errors: { code: string }[] }).errors.map(({ code }) => code),
      ).toEqual(codes);
      expect(await prisma.room.count()).toBe(3);
    });

    it('accepts the limits of the name and of the capacity', async () => {
      const shortest = await post('/api/v1/rooms', buildingAdmin, { name: 'Ip', capacity: 1 });
      const longest = await post('/api/v1/rooms', buildingAdmin, {
        name: 'x'.repeat(60),
        capacity: 100,
      });

      expect(shortest.status).toBe(201);
      expect(longest.status).toBe(201);
    });

    it('is only for the building admin', async () => {
      for (const actor of [acmeAdmin, acmeEmployee]) {
        const response = await post('/api/v1/rooms', actor, { name: 'Ipe Room', capacity: 4 });

        expect(response.status).toBe(403);
        expect(response.body).toMatchObject({ code: 'FORBIDDEN_ROLE' });
      }

      expect(await prisma.room.count()).toBe(3);
    });

    it('asks for an access token before checking the role', async () => {
      const response = await request(app.getHttpServer())
        .post('/api/v1/rooms')
        .send({ name: 'Ipe Room', capacity: 4 });

      expect(response.status).toBe(401);
      expect(response.body).toMatchObject({ code: 'UNAUTHENTICATED' });
    });
  });

  describe('GET /rooms', () => {
    it('lists the active rooms by name, without pagination', async () => {
      for (const actor of [acmeEmployee, acmeAdmin, buildingAdmin]) {
        const response = await get('/api/v1/rooms', actor);

        expect(response.status).toBe(200);
        expect(response.body).toEqual({ data: [MAIN, SMALL] });
      }
    });

    it('filters by the smallest capacity', async () => {
      const five = await get('/api/v1/rooms?minCapacity=5', acmeEmployee);
      const four = await get('/api/v1/rooms?minCapacity=4', acmeEmployee);

      expect(five.body).toEqual({ data: [MAIN] });
      expect(four.body).toEqual({ data: [MAIN, SMALL] });
    });

    it('adds the inactive rooms when the building admin asks for them', async () => {
      const response = await get('/api/v1/rooms?includeInactive=true', buildingAdmin);

      expect(response.body).toEqual({ data: [CLOSED, MAIN, SMALL] });
    });

    it('ignores includeInactive from anyone else', async () => {
      for (const actor of [acmeEmployee, acmeAdmin]) {
        const response = await get('/api/v1/rooms?includeInactive=true', actor);

        expect(response.status).toBe(200);
        expect(response.body).toEqual({ data: [MAIN, SMALL] });
      }
    });

    it.each([
      ['minCapacity=0', 'minCapacity', 'MIN'],
      ['minCapacity=101', 'minCapacity', 'MAX'],
      ['minCapacity=six', 'minCapacity', 'IS_INT'],
      ['includeInactive=yes', 'includeInactive', 'IS_BOOLEAN'],
      ['limit=10', 'limit', 'UNKNOWN_FIELD'],
    ])('refuses ?%s', async (queryString, field, code) => {
      const response = await get(`/api/v1/rooms?${queryString}`, acmeEmployee);

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({ code: 'VALIDATION_ERROR', errors: [{ field, code }] });
    });

    it('asks for an access token', async () => {
      const response = await request(app.getHttpServer()).get('/api/v1/rooms');

      expect(response.status).toBe(401);
    });
  });

  describe('GET /rooms/:roomId', () => {
    it('shows an active room to everyone', async () => {
      for (const actor of [acmeEmployee, acmeAdmin, buildingAdmin]) {
        const response = await get(`/api/v1/rooms/${MAIN_ROOM_ID}`, actor);

        expect(response.status).toBe(200);
        expect(response.body).toEqual(MAIN);
      }
    });

    it('shows an inactive room to the building admin only', async () => {
      const admin = await get(`/api/v1/rooms/${CLOSED_ROOM_ID}`, buildingAdmin);
      const employee = await get(`/api/v1/rooms/${CLOSED_ROOM_ID}`, acmeEmployee);
      const unknown = await get(`/api/v1/rooms/${UNKNOWN_ID}`, acmeEmployee);

      expect(admin.status).toBe(200);
      expect(admin.body).toEqual(CLOSED);
      // An inactive room answers exactly like one that does not exist.
      expect(employee.status).toBe(404);
      expect(employee.body).toMatchObject({ code: 'ROOM_NOT_FOUND' });
      expect(unknown.status).toBe(404);
      expect((unknown.body as { detail: string }).detail).toBe(
        (employee.body as { detail: string }).detail,
      );
    });

    it('refuses an id that is not a UUID', async () => {
      const response = await get('/api/v1/rooms/main', acmeEmployee);

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        code: 'VALIDATION_ERROR',
        errors: [{ field: 'roomId', code: 'IS_UUID' }],
      });
    });
  });

  describe('PATCH /rooms/:roomId', () => {
    it('changes the name and the capacity and answers the room', async () => {
      const response = await patch(`/api/v1/rooms/${MAIN_ROOM_ID}`, buildingAdmin, {
        name: ' Ipe Room ',
        capacity: 12,
      });

      expect(response.status).toBe(200);
      expect(response.body).toEqual({ ...MAIN, name: 'Ipe Room', capacity: 12 });
      await expect(roomRow(MAIN_ROOM_ID)).resolves.toMatchObject({
        name: 'Ipe Room',
        capacity: 12,
      });
    });

    it('changes one field and leaves the other as it was', async () => {
      const capacity = await patch(`/api/v1/rooms/${MAIN_ROOM_ID}`, buildingAdmin, {
        capacity: 10,
      });
      const name = await patch(`/api/v1/rooms/${SMALL_ROOM_ID}`, buildingAdmin, { name: 'Tiny' });

      expect(capacity.body).toEqual({ ...MAIN, capacity: 10 });
      expect(name.body).toEqual({ ...SMALL, name: 'Tiny' });
    });

    it('lets a room change the case of its own name', async () => {
      const response = await patch(`/api/v1/rooms/${MAIN_ROOM_ID}`, buildingAdmin, {
        name: 'MAIN',
      });

      expect(response.status).toBe(200);
      expect(response.body).toEqual({ ...MAIN, name: 'MAIN' });
    });

    it('refuses the name of another room, even an inactive one', async () => {
      const response = await patch(`/api/v1/rooms/${MAIN_ROOM_ID}`, buildingAdmin, {
        name: 'closed',
      });

      expect(response.status).toBe(409);
      expect(response.body).toMatchObject({ code: 'ROOM_NAME_ALREADY_IN_USE' });
      await expect(roomRow(MAIN_ROOM_ID)).resolves.toMatchObject({ name: 'Main' });
    });

    it('refuses a capacity below the participants of a future booking', async () => {
      await bookMainRoomForThree('2030-06-03T13:00:00Z', '2030-06-03T14:00:00Z');

      const response = await patch(`/api/v1/rooms/${MAIN_ROOM_ID}`, buildingAdmin, {
        capacity: 2,
      });

      expect(response.status).toBe(409);
      expect(response.body).toMatchObject({
        code: 'ROOM_HAS_FUTURE_BOOKINGS',
        detail: '1 future booking has more participants than the new capacity of 2.',
      });
      await expect(roomRow(MAIN_ROOM_ID)).resolves.toMatchObject({ capacity: 8 });
    });

    it('accepts a capacity that still fits every future booking', async () => {
      await bookMainRoomForThree('2030-06-03T13:00:00Z', '2030-06-03T14:00:00Z');

      const response = await patch(`/api/v1/rooms/${MAIN_ROOM_ID}`, buildingAdmin, {
        capacity: 3,
      });

      expect(response.status).toBe(200);
      expect(response.body).toEqual({ ...MAIN, capacity: 3 });
    });

    it('ignores the bookings that have already started', async () => {
      await bookMainRoomForThree('2026-11-02T13:00:00Z', '2026-11-02T14:00:00Z');

      const response = await patch(`/api/v1/rooms/${MAIN_ROOM_ID}`, buildingAdmin, {
        capacity: 1,
      });

      expect(response.status).toBe(200);
    });

    it('changes nothing when one of the two fields is refused', async () => {
      await bookMainRoomForThree('2030-06-03T13:00:00Z', '2030-06-03T14:00:00Z');

      const response = await patch(`/api/v1/rooms/${MAIN_ROOM_ID}`, buildingAdmin, {
        name: 'Ipe Room',
        capacity: 2,
      });

      expect(response.status).toBe(409);
      await expect(roomRow(MAIN_ROOM_ID)).resolves.toMatchObject({ name: 'Main', capacity: 8 });
    });

    it('needs at least one field', async () => {
      const response = await patch(`/api/v1/rooms/${MAIN_ROOM_ID}`, buildingAdmin, {});

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        code: 'VALIDATION_ERROR',
        errors: [{ code: 'EMPTY_BODY', message: 'The body must have a name, a capacity or both.' }],
      });
    });

    it.each([
      [{ name: null }, 'name', 'IS_STRING'],
      [{ capacity: null }, 'capacity', 'IS_INT'],
      [{ capacity: '6' }, 'capacity', 'IS_INT'],
      [{ isActive: false }, 'isActive', 'UNKNOWN_FIELD'],
    ])('refuses %j', async (body, field, code) => {
      const response = await patch(`/api/v1/rooms/${MAIN_ROOM_ID}`, buildingAdmin, body);

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({ code: 'VALIDATION_ERROR', errors: [{ field, code }] });
    });

    it.each([
      [{ name: 'I' }, ['INVALID_ROOM_NAME']],
      [{ name: 'x'.repeat(61) }, ['INVALID_ROOM_NAME']],
      [{ capacity: 0 }, ['INVALID_ROOM_CAPACITY']],
      [{ capacity: 101 }, ['INVALID_ROOM_CAPACITY']],
      [{ name: 'I', capacity: 0 }, ['INVALID_ROOM_NAME', 'INVALID_ROOM_CAPACITY']],
    ])('refuses the rules broken by %j', async (body, codes) => {
      const response = await patch(`/api/v1/rooms/${MAIN_ROOM_ID}`, buildingAdmin, body);

      expect(response.status).toBe(422);
      expect(response.body).toMatchObject({ code: 'RULE_VIOLATIONS' });
      expect(
        (response.body as { errors: { code: string }[] }).errors.map(({ code }) => code),
      ).toEqual(codes);
    });

    it('answers 404 for a room that does not exist', async () => {
      const response = await patch(`/api/v1/rooms/${UNKNOWN_ID}`, buildingAdmin, { capacity: 4 });

      expect(response.status).toBe(404);
      expect(response.body).toMatchObject({ code: 'ROOM_NOT_FOUND' });
    });

    it('is only for the building admin', async () => {
      const response = await patch(`/api/v1/rooms/${MAIN_ROOM_ID}`, acmeAdmin, { capacity: 4 });

      expect(response.status).toBe(403);
      expect(response.body).toMatchObject({ code: 'FORBIDDEN_ROLE' });
      await expect(roomRow(MAIN_ROOM_ID)).resolves.toMatchObject({ capacity: 8 });
    });
  });

  describe('POST /rooms/:roomId/deactivate', () => {
    it('deactivates a room without future bookings', async () => {
      await bookMainRoomForThree('2026-11-02T13:00:00Z', '2026-11-02T14:00:00Z');

      const response = await post(`/api/v1/rooms/${MAIN_ROOM_ID}/deactivate`, buildingAdmin);

      expect(response.status).toBe(204);
      expect(response.text).toBe('');
      await expect(roomRow(MAIN_ROOM_ID)).resolves.toMatchObject({ isActive: false });
    });

    it('refuses a room with a future booking', async () => {
      await bookMainRoomForThree('2030-06-03T13:00:00Z', '2030-06-03T14:00:00Z');

      const response = await post(`/api/v1/rooms/${MAIN_ROOM_ID}/deactivate`, buildingAdmin);

      expect(response.status).toBe(409);
      expect(response.body).toMatchObject({
        code: 'ROOM_HAS_FUTURE_BOOKINGS',
        detail: 'The room has 1 future booking.',
      });
      await expect(roomRow(MAIN_ROOM_ID)).resolves.toMatchObject({ isActive: true });
    });

    it('answers 204 again for a room that is already inactive, changing nothing', async () => {
      const before = await roomRow(CLOSED_ROOM_ID);

      const response = await post(`/api/v1/rooms/${CLOSED_ROOM_ID}/deactivate`, buildingAdmin);

      expect(response.status).toBe(204);
      await expect(roomRow(CLOSED_ROOM_ID)).resolves.toEqual(before);
    });

    it('answers 404 for a room that does not exist', async () => {
      const response = await post(`/api/v1/rooms/${UNKNOWN_ID}/deactivate`, buildingAdmin);

      expect(response.status).toBe(404);
      expect(response.body).toMatchObject({ code: 'ROOM_NOT_FOUND' });
    });

    it('is only for the building admin', async () => {
      const response = await post(`/api/v1/rooms/${MAIN_ROOM_ID}/deactivate`, acmeEmployee);

      expect(response.status).toBe(403);
      await expect(roomRow(MAIN_ROOM_ID)).resolves.toMatchObject({ isActive: true });
    });
  });

  describe('POST /rooms/:roomId/activate', () => {
    it('activates an inactive room, which everyone can see again', async () => {
      const response = await post(`/api/v1/rooms/${CLOSED_ROOM_ID}/activate`, buildingAdmin);

      expect(response.status).toBe(204);
      expect(response.text).toBe('');

      const shown = await get(`/api/v1/rooms/${CLOSED_ROOM_ID}`, acmeEmployee);

      expect(shown.body).toEqual({ ...CLOSED, isActive: true });
    });

    it('answers 204 again for a room that is already active, changing nothing', async () => {
      const before = await roomRow(MAIN_ROOM_ID);

      const response = await post(`/api/v1/rooms/${MAIN_ROOM_ID}/activate`, buildingAdmin);

      expect(response.status).toBe(204);
      await expect(roomRow(MAIN_ROOM_ID)).resolves.toEqual(before);
    });

    it('answers 404 for a room that does not exist', async () => {
      const response = await post(`/api/v1/rooms/${UNKNOWN_ID}/activate`, buildingAdmin);

      expect(response.status).toBe(404);
      expect(response.body).toMatchObject({ code: 'ROOM_NOT_FOUND' });
    });

    it('refuses an id that is not a UUID', async () => {
      const response = await post('/api/v1/rooms/closed/activate', buildingAdmin);

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({ errors: [{ field: 'roomId', code: 'IS_UUID' }] });
    });

    it('is only for the building admin', async () => {
      const response = await post(`/api/v1/rooms/${CLOSED_ROOM_ID}/activate`, acmeAdmin);

      expect(response.status).toBe(403);
      await expect(roomRow(CLOSED_ROOM_ID)).resolves.toMatchObject({ isActive: false });
    });
  });
});
