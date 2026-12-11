import type { PrismaClient } from '../../../src/generated/prisma/client';
import { PrismaAvailabilityReader } from '../../../src/modules/booking/infrastructure/prisma-availability-reader';
import { TenantContext } from '../../../src/shared/infrastructure/database/tenant-context';
import { TenantDatabase } from '../../../src/shared/infrastructure/database/tenant-database';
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
  let reader: PrismaAvailabilityReader;

  beforeAll(async () => {
    prisma = connect();
    api = connectAsApi();
    context = new TenantContext();
    reader = new PrismaAvailabilityReader(new TenantDatabase(api, context));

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
