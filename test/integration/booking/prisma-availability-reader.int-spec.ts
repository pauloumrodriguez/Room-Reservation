import type { PrismaClient } from '../../../src/generated/prisma/client';
import { PrismaAvailabilityReader } from '../../../src/modules/booking/infrastructure/prisma-availability-reader';
import { violatedCheckConstraint } from '../../../src/shared/infrastructure/database/postgres-error-code';
import { TenantContext } from '../../../src/shared/infrastructure/database/tenant-context';
import {
  TenantDatabase,
  type TenantTransaction,
} from '../../../src/shared/infrastructure/database/tenant-database';
import { insertBookings } from '../booking-rows';
import {
  ACME_EMPLOYEE,
  ACME_GUEST_ID,
  ACME_ID,
  ACME_ORGANIZER_ID,
  ACME_OTHER_GUEST_ID,
  BETA_EMPLOYEE,
  BETA_ID,
  BETA_ORGANIZER_ID,
  BUILDING_ADMIN,
  CLOSED_ROOM_ID,
  MAIN_ROOM_ID,
  seedBuilding,
  SMALL_ROOM_ID,
} from '../seed';
import { clearDatabase, connect, connectAsApi } from '../test-database';

// The local day 2026-12-01 in the building, from midnight to midnight.
const DAY_START = new Date('2026-12-01T03:00:00Z');
const DAY_END = new Date('2026-12-02T03:00:00Z');

const ACME_PLANNING = '40000000-0000-4000-8000-000000000001';
const BETA_REVIEW = '40000000-0000-4000-8000-000000000002';
const ACME_SMALL = '40000000-0000-4000-8000-000000000003';
const UNKNOWN_ROOM_ID = '30000000-0000-4000-8000-000000000099';

const acme = { companyId: ACME_ID, organizerId: ACME_ORGANIZER_ID };

// What every company sees of each interval; the summaries are added per test.
const betaReviewTime = {
  roomId: MAIN_ROOM_ID,
  startTime: new Date('2026-12-01T12:00:00Z'),
  endTime: new Date('2026-12-01T13:00:00Z'),
};
const acmePlanningTime = {
  roomId: MAIN_ROOM_ID,
  startTime: new Date('2026-12-01T14:00:00Z'),
  endTime: new Date('2026-12-01T15:30:00Z'),
};
const acmeSmallTime = {
  roomId: SMALL_ROOM_ID,
  startTime: new Date('2026-12-01T14:00:00Z'),
  endTime: new Date('2026-12-01T15:00:00Z'),
};

const acmePlanningSummary = {
  id: ACME_PLANNING,
  title: 'Sprint planning',
  organizer: { id: ACME_ORGANIZER_ID, name: 'Ana Acme' },
  guestCount: 2,
};
const acmeSmallSummary = {
  id: ACME_SMALL,
  title: 'Weekly sync',
  organizer: { id: ACME_ORGANIZER_ID, name: 'Ana Acme' },
  guestCount: 0,
};
const betaReviewSummary = {
  id: BETA_REVIEW,
  title: 'Design review',
  organizer: { id: BETA_ORGANIZER_ID, name: 'Eva Beta' },
  guestCount: 0,
};

describe('PrismaAvailabilityReader', () => {
  let prisma: PrismaClient;
  let api: PrismaClient;
  let context: TenantContext;
  let database: TenantDatabase;
  let reader: PrismaAvailabilityReader;

  beforeAll(async () => {
    prisma = connect();
    api = connectAsApi();
    context = new TenantContext();
    database = new TenantDatabase(api, context);
    reader = new PrismaAvailabilityReader(database);

    await clearDatabase(prisma);
    await seedBuilding(prisma);
    await insertBookings(prisma, [
      {
        id: ACME_PLANNING,
        ...acme,
        roomId: MAIN_ROOM_ID,
        title: 'Sprint planning',
        start: '2026-12-01T14:00:00Z',
        end: '2026-12-01T15:30:00Z',
        guestIds: [ACME_GUEST_ID, ACME_OTHER_GUEST_ID],
      },
      {
        id: BETA_REVIEW,
        companyId: BETA_ID,
        organizerId: BETA_ORGANIZER_ID,
        roomId: MAIN_ROOM_ID,
        title: 'Design review',
        start: '2026-12-01T12:00:00Z',
        end: '2026-12-01T13:00:00Z',
      },
      {
        id: ACME_SMALL,
        ...acme,
        roomId: SMALL_ROOM_ID,
        start: '2026-12-01T14:00:00Z',
        end: '2026-12-01T15:00:00Z',
      },
      // Cancelled: it frees the time.
      {
        id: '40000000-0000-4000-8000-000000000004',
        ...acme,
        roomId: MAIN_ROOM_ID,
        start: '2026-12-01T16:00:00Z',
        end: '2026-12-01T17:00:00Z',
        cancelled: true,
      },
      // 22:00 on 2026-11-30 in the building: already 2026-12-01 in UTC, but another local day.
      {
        id: '40000000-0000-4000-8000-000000000005',
        ...acme,
        roomId: MAIN_ROOM_ID,
        start: '2026-12-01T01:00:00Z',
        end: '2026-12-01T02:00:00Z',
      },
      // The next local day.
      {
        id: '40000000-0000-4000-8000-000000000006',
        ...acme,
        roomId: MAIN_ROOM_ID,
        start: '2026-12-02T12:00:00Z',
        end: '2026-12-02T13:00:00Z',
      },
    ]);
  });

  afterAll(async () => {
    await api.$disconnect();
    await prisma.$disconnect();
  });

  const bothRooms = [MAIN_ROOM_ID, SMALL_ROOM_ID];

  describe('findOccupancy', () => {
    it('shows an Acme employee the summary of the Acme bookings only', async () => {
      const occupancy = await context.run(ACME_EMPLOYEE, () =>
        reader.findOccupancy(bothRooms, DAY_START, DAY_END, ACME_ID),
      );

      expect(occupancy).toEqual([
        { ...betaReviewTime, booking: null },
        { ...acmePlanningTime, booking: acmePlanningSummary },
        { ...acmeSmallTime, booking: acmeSmallSummary },
      ]);
    });

    it('shows a Beta employee the summary of the Beta bookings only', async () => {
      const occupancy = await context.run(BETA_EMPLOYEE, () =>
        reader.findOccupancy(bothRooms, DAY_START, DAY_END, BETA_ID),
      );

      expect(occupancy).toEqual([
        { ...betaReviewTime, booking: betaReviewSummary },
        { ...acmePlanningTime, booking: null },
        { ...acmeSmallTime, booking: null },
      ]);
    });

    it('shows the building admin every interval with no summary', async () => {
      const occupancy = await context.run(BUILDING_ADMIN, () =>
        reader.findOccupancy(bothRooms, DAY_START, DAY_END, null),
      );

      expect(occupancy).toEqual([
        { ...betaReviewTime, booking: null },
        { ...acmePlanningTime, booking: null },
        { ...acmeSmallTime, booking: null },
      ]);
    });

    it('lets Row-Level Security hide another company summary even when asked for it', async () => {
      const occupancy = await context.run(ACME_EMPLOYEE, () =>
        reader.findOccupancy(bothRooms, DAY_START, DAY_END, BETA_ID),
      );

      expect(occupancy.map((interval) => interval.booking)).toEqual([null, null, null]);
    });

    it('reads only the rooms asked for', async () => {
      const occupancy = await context.run(ACME_EMPLOYEE, () =>
        reader.findOccupancy([SMALL_ROOM_ID], DAY_START, DAY_END, ACME_ID),
      );

      expect(occupancy).toEqual([{ ...acmeSmallTime, booking: acmeSmallSummary }]);
    });

    it('reads nothing when no room is asked for', async () => {
      await expect(
        context.run(ACME_EMPLOYEE, () => reader.findOccupancy([], DAY_START, DAY_END, ACME_ID)),
      ).resolves.toEqual([]);
    });
  });

  // The grid of a day must cost the same in a building that has been booked for years:
  // it reads the window it is asked for, not the history of the room.
  describe('findOccupancy, with the three rooms booked for a whole year', () => {
    const BOOKINGS_A_DAY = 10;
    // The local day 2027-07-01 in the building.
    const WINDOW_START = new Date('2027-07-01T03:00:00Z');
    const WINDOW_END = new Date('2027-07-02T03:00:00Z');

    interface Scans {
      ofTheTable: number;
      indexEntriesRead: number;
    }

    // What this session has read of bookings so far, as PostgreSQL counts it.
    const scansSoFar = async (tx: TenantTransaction): Promise<Scans> => {
      const rows = await tx.$queryRaw<Scans[]>`
        SELECT pg_stat_get_xact_numscans('bookings'::regclass)::integer AS "ofTheTable",
               pg_stat_get_xact_tuples_returned('bookings_room_start_confirmed_idx'::regclass)::integer
                 AS "indexEntriesRead"`;

      return rows[0] ?? { ofTheTable: Number.NaN, indexEntriesRead: Number.NaN };
    };

    beforeAll(async () => {
      // One-hour bookings from 08:00 to 18:00 in the building, every day of 2027.
      await prisma.$executeRaw`
        INSERT INTO bookings (id, company_id, room_id, organizer_id, title, start_time, end_time)
        SELECT gen_random_uuid(), ${ACME_ID}::uuid, r.id, ${ACME_ORGANIZER_ID}::uuid, 'Weekly sync',
               timestamptz '2027-01-01 11:00:00+00' + make_interval(days => d, hours => h),
               timestamptz '2027-01-01 12:00:00+00' + make_interval(days => d, hours => h)
        FROM rooms r, generate_series(0, 364) d, generate_series(0, ${BOOKINGS_A_DAY} - 1) h`;
      await prisma.$executeRaw`ANALYZE bookings`;
    });

    it('reads the window through the index of confirmed bookings by room and start, not the whole table', async () => {
      const { found, before, after } = await context.run(ACME_EMPLOYEE, () =>
        // One transaction, so that the query and the two counts run in the same session.
        database.transaction(async (tx) => {
          const before = await scansSoFar(tx);
          const occupancy = await reader.findOccupancy(
            [MAIN_ROOM_ID],
            WINDOW_START,
            WINDOW_END,
            ACME_ID,
          );

          return { found: occupancy.length, before, after: await scansSoFar(tx) };
        }),
      );

      expect(found).toBe(BOOKINGS_A_DAY);
      expect(after.ofTheTable - before.ofTheTable).toBe(0);
      // The day asked for and the day before it, where a booking still going on could
      // have started, plus one entry for the summary of each booking found.
      const indexEntriesRead = after.indexEntriesRead - before.indexEntriesRead;
      expect(indexEntriesRead).toBeGreaterThanOrEqual(2 * BOOKINGS_A_DAY);
      expect(indexEntriesRead).toBeLessThanOrEqual(3 * BOOKINGS_A_DAY);
    });

    it('still finds a booking that started before the window and goes on into it', async () => {
      const occupancy = await context.run(ACME_EMPLOYEE, () =>
        reader.findOccupancy(
          [MAIN_ROOM_ID],
          new Date('2027-07-01T11:30:00Z'),
          new Date('2027-07-01T12:00:00Z'),
          ACME_ID,
        ),
      );

      expect(occupancy).toEqual([
        expect.objectContaining({
          startTime: new Date('2027-07-01T11:00:00Z'),
          endTime: new Date('2027-07-01T12:00:00Z'),
        }),
      ]);
    });

    // The query looks one day back from the window and no further. The database is what
    // makes that enough: it holds no booking longer than a day.
    it('counts on the database to refuse a booking longer than a day', async () => {
      const refusal = await prisma.$executeRaw`
        INSERT INTO bookings (id, company_id, room_id, organizer_id, title, start_time, end_time)
        VALUES (gen_random_uuid(), ${ACME_ID}::uuid, ${MAIN_ROOM_ID}::uuid,
                ${ACME_ORGANIZER_ID}::uuid, 'Offsite',
                '2028-03-01T12:00:00Z', '2028-03-02T12:15:00Z')`.catch((error: unknown) => error);

      expect(violatedCheckConstraint(refusal, ['bookings_max_duration_ck'])).toBe(
        'bookings_max_duration_ck',
      );
    });
  });

  describe('rooms', () => {
    it('lists the active rooms by name', async () => {
      await expect(context.run(BETA_EMPLOYEE, () => reader.listActiveRooms())).resolves.toEqual([
        { id: MAIN_ROOM_ID, name: 'Main', capacity: 8, isActive: true },
        { id: SMALL_ROOM_ID, name: 'Small', capacity: 4, isActive: true },
      ]);
    });

    it('finds a room by id, inactive or not', async () => {
      await expect(
        context.run(BETA_EMPLOYEE, () => reader.findRoom(CLOSED_ROOM_ID)),
      ).resolves.toEqual({ id: CLOSED_ROOM_ID, name: 'Closed', capacity: 6, isActive: false });
    });

    it('returns undefined for an unknown room', async () => {
      await expect(
        context.run(BETA_EMPLOYEE, () => reader.findRoom(UNKNOWN_ROOM_ID)),
      ).resolves.toBeUndefined();
    });
  });
});
