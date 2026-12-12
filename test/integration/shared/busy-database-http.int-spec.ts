import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types';

import type { PrismaClient } from '../../../src/generated/prisma/client';
import type { Actor } from '../../../src/shared/domain/actor';
import { DATABASE_LIMITS } from '../../../src/shared/infrastructure/database/prisma-client';
import { accessTokenFor, startApp } from '../http-app';
import { ACME_GUEST_ID, ACME_ID, ACME_ORGANIZER_ID, MAIN_ROOM_ID, seedBuilding } from '../seed';
import { clearDatabase, connect } from '../test-database';
import { gate, waitUntil } from '../waiting';

const ana: Actor = { id: ACME_ORGANIZER_ID, companyId: ACME_ID, role: 'EMPLOYEE' };

const NEW_BOOKING = {
  roomId: MAIN_ROOM_ID,
  title: 'Kickoff',
  startTime: '2030-06-10T09:00:00-03:00',
  endTime: '2030-06-10T10:00:00-03:00',
  guestIds: [ACME_GUEST_ID],
};

// The API as it runs in production, with the limits it really has: a request that waits
// for a lock gives up after 3 seconds, so this file takes about that long on purpose.
describe('A busy database over HTTP', () => {
  let app: INestApplication<App>;
  let prisma: PrismaClient;
  let token: string;

  beforeAll(async () => {
    prisma = connect();
    app = await startApp();
    token = await accessTokenFor(ana);

    await clearDatabase(prisma);
    await seedBuilding(prisma);
  });

  afterAll(async () => {
    await app.close();
    await prisma.$disconnect();
  });

  const book = () =>
    request(app.getHttpServer())
      .post('/api/v1/bookings')
      .set('Authorization', `Bearer ${token}`)
      .send(NEW_BOOKING);

  it('answers 503 with Retry-After while the room stays locked, and books it once it is free', async () => {
    const released = gate();
    let locked = false;
    const someoneElse = prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM rooms WHERE id = ${MAIN_ROOM_ID}::uuid FOR UPDATE`;
      locked = true;
      await released.opened;
    });
    await waitUntil(() => locked);

    const startedAt = Date.now();
    const refused = await book();
    const waited = Date.now() - startedAt;

    expect(refused.status).toBe(503);
    expect(refused.headers['retry-after']).toBe('1');
    expect(refused.headers['content-type']).toMatch(/^application\/problem\+json/);
    expect(refused.body).toMatchObject({
      type: 'https://docs.room-booking.dev/errors/service-unavailable',
      title: 'Service unavailable',
      status: 503,
      code: 'SERVICE_UNAVAILABLE',
      detail: 'The service is busy. Try again in a moment.',
      instance: '/api/v1/bookings',
    });
    expect(waited).toBeGreaterThanOrEqual(DATABASE_LIMITS.lockMs);
    expect(waited).toBeLessThan(DATABASE_LIMITS.statementMs);
    await expect(prisma.booking.count()).resolves.toBe(0);

    released.open();
    await someoneElse;

    expect((await book()).status).toBe(201);
  }, 15_000);
});
