import type { PrismaClient } from '../../../src/generated/prisma/client';
import type { KeyReservation } from '../../../src/modules/booking/application/ports/idempotency-keys';
import { PrismaIdempotencyKeys } from '../../../src/modules/booking/infrastructure/prisma-idempotency-keys';
import { TenantContext } from '../../../src/shared/infrastructure/database/tenant-context';
import { TenantDatabase } from '../../../src/shared/infrastructure/database/tenant-database';
import { ACME_EMPLOYEE, ACME_GUEST_ID, ACME_ID, ACME_ORGANIZER_ID, seedBuilding } from '../seed';
import { clearDatabase, connect, connectAsApi } from '../test-database';
import { gate, sessionsWaitingForALock, waitUntil } from '../waiting';

const KEY = '50000000-0000-4000-8000-000000000001';
const FIRST_BOOKING_ID = '40000000-0000-4000-8000-000000000001';
const SECOND_BOOKING_ID = '40000000-0000-4000-8000-000000000002';
const NOW = new Date('2026-12-01T12:00:00Z');
const A_DAY_LATER = new Date('2026-12-02T12:00:00Z');

function reservation(overrides: Partial<KeyReservation> = {}): KeyReservation {
  return {
    userId: ACME_ORGANIZER_ID,
    companyId: ACME_ID,
    key: KEY,
    fingerprint: '{"title":"Sprint planning"}',
    bookingId: FIRST_BOOKING_ID,
    now: NOW,
    expiresAt: A_DAY_LATER,
    ...overrides,
  };
}

describe('PrismaIdempotencyKeys', () => {
  let prisma: PrismaClient;
  let api: PrismaClient;
  let context: TenantContext;
  let database: TenantDatabase;
  let keys: PrismaIdempotencyKeys;

  beforeAll(() => {
    prisma = connect();
    api = connectAsApi();
    context = new TenantContext();
    database = new TenantDatabase(api, context);
    keys = new PrismaIdempotencyKeys(database);
  });

  beforeEach(async () => {
    await clearDatabase(prisma);
    await seedBuilding(prisma);
  });

  afterAll(async () => {
    await api.$disconnect();
    await prisma.$disconnect();
  });

  // A key is reserved by the command that creates the booking, inside its unit of work.
  const reserve = (overrides: Partial<KeyReservation> = {}) =>
    context.run(ACME_EMPLOYEE, () => database.run(() => keys.reserve(reservation(overrides))));

  it('reserves a free key for the booking of the request, with the hash of the request', async () => {
    await expect(reserve()).resolves.toEqual({ bookingId: FIRST_BOOKING_ID, sameRequest: true });

    const stored = await prisma.idempotencyKey.findMany();
    expect(stored).toEqual([
      expect.objectContaining({
        userId: ACME_ORGANIZER_ID,
        key: KEY,
        companyId: ACME_ID,
        requestHash: expect.stringMatching(/^[0-9a-f]{64}$/) as unknown,
        responseStatus: 201,
        responseBody: { bookingId: FIRST_BOOKING_ID },
        createdAt: NOW,
        expiresAt: A_DAY_LATER,
      }),
    ]);
  });

  it('answers the same request again with the booking of the first one', async () => {
    await reserve();

    await expect(reserve({ bookingId: SECOND_BOOKING_ID })).resolves.toEqual({
      bookingId: FIRST_BOOKING_ID,
      sameRequest: true,
    });
  });

  it('tells a different request with the same key apart', async () => {
    await reserve();

    await expect(
      reserve({ bookingId: SECOND_BOOKING_ID, fingerprint: '{"title":"Retro"}' }),
    ).resolves.toEqual({ bookingId: FIRST_BOOKING_ID, sameRequest: false });
  });

  it('keeps the keys of each user apart', async () => {
    await reserve();

    await expect(reserve({ userId: ACME_GUEST_ID, bookingId: SECOND_BOOKING_ID })).resolves.toEqual(
      { bookingId: SECOND_BOOKING_ID, sameRequest: true },
    );
  });

  it('hands an expired key to the new request', async () => {
    await reserve();

    await expect(
      reserve({
        bookingId: SECOND_BOOKING_ID,
        fingerprint: '{"title":"Retro"}',
        now: A_DAY_LATER,
        expiresAt: new Date('2026-12-03T12:00:00Z'),
      }),
    ).resolves.toEqual({ bookingId: SECOND_BOOKING_ID, sameRequest: true });
  });

  it('frees the key when the transaction that reserved it rolls back', async () => {
    const failedCreation = context.run(ACME_EMPLOYEE, () =>
      database.run(async () => {
        await keys.reserve(reservation());
        throw new Error('The booking broke a rule.');
      }),
    );
    await expect(failedCreation).rejects.toThrow('The booking broke a rule.');

    await expect(reserve({ bookingId: SECOND_BOOKING_ID })).resolves.toEqual({
      bookingId: SECOND_BOOKING_ID,
      sameRequest: true,
    });
  });

  it('makes a second request with the same key wait for the first one', async () => {
    const firstDone = gate();
    let firstReserved = false;

    const first = context.run(ACME_EMPLOYEE, () =>
      database.run(async () => {
        await keys.reserve(reservation());
        firstReserved = true;
        await firstDone.opened;
      }),
    );
    await waitUntil(() => firstReserved);

    const second = reserve({ bookingId: SECOND_BOOKING_ID });
    await waitUntil(async () => (await sessionsWaitingForALock(prisma)) === 1);

    firstDone.open();
    await first;

    await expect(second).resolves.toEqual({ bookingId: FIRST_BOOKING_ID, sameRequest: true });
  });
});
