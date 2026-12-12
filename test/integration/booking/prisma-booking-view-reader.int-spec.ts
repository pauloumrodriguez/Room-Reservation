import type { PrismaClient } from '../../../src/generated/prisma/client';
import type { BookingFilter } from '../../../src/modules/booking/application/ports/booking-view-reader';
import { PrismaBookingViewReader } from '../../../src/modules/booking/infrastructure/prisma-booking-view-reader';
import { TenantContext } from '../../../src/shared/infrastructure/database/tenant-context';
import { TenantDatabase } from '../../../src/shared/infrastructure/database/tenant-database';
import { insertBookings } from '../booking-rows';
import {
  ACME_EMPLOYEE,
  ACME_FORMER_EMPLOYEE_ID,
  ACME_GUEST_ID,
  ACME_ID,
  ACME_ORGANIZER_ID,
  ACME_OTHER_GUEST_ID,
  BETA_ID,
  BETA_ORGANIZER_ID,
  MAIN_ROOM_ID,
  SMALL_ROOM_ID,
  seedBuilding,
} from '../seed';
import { clearDatabase, connect, connectAsApi } from '../test-database';

// Ids in creation order (UUID v7 style): the list breaks ties on start time by id.
const PLANNING_ID = '40000000-0000-4000-8000-000000000001';
const REVIEW_ID = '40000000-0000-4000-8000-000000000002';
const RETRO_ID = '40000000-0000-4000-8000-000000000003';
const CANCELLED_ID = '40000000-0000-4000-8000-000000000004';
const LATER_ID = '40000000-0000-4000-8000-000000000005';
const BETA_BOOKING_ID = '40000000-0000-4000-8000-000000000006';
const UNKNOWN_ID = '40000000-0000-4000-8000-000000000099';

// December 1, 2026, in the building (UTC-3): the day starts at 03:00Z.
const DAY_ONE: Pick<BookingFilter, 'from' | 'to'> = {
  from: new Date('2026-12-01T03:00:00Z'),
  to: new Date('2026-12-02T03:00:00Z'),
};
const CONFIRMED_ON_DAY_ONE: BookingFilter = { ...DAY_ONE, statuses: ['CONFIRMED'] };

describe('PrismaBookingViewReader', () => {
  let prisma: PrismaClient;
  let api: PrismaClient;
  let context: TenantContext;
  let reader: PrismaBookingViewReader;

  beforeAll(async () => {
    prisma = connect();
    api = connectAsApi();
    context = new TenantContext();
    reader = new PrismaBookingViewReader(new TenantDatabase(api, context));
    await clearDatabase(prisma);
    await seedBuilding(prisma);
    await insertBookings(prisma, [
      {
        id: PLANNING_ID,
        companyId: ACME_ID,
        organizerId: ACME_ORGANIZER_ID,
        roomId: MAIN_ROOM_ID,
        title: 'Sprint planning',
        start: '2026-12-01T14:00:00Z',
        end: '2026-12-01T15:00:00Z',
        guestIds: [ACME_OTHER_GUEST_ID, ACME_FORMER_EMPLOYEE_ID, ACME_GUEST_ID],
      },
      {
        id: REVIEW_ID,
        companyId: ACME_ID,
        organizerId: ACME_GUEST_ID,
        roomId: SMALL_ROOM_ID,
        start: '2026-12-01T14:00:00Z',
        end: '2026-12-01T15:00:00Z',
      },
      {
        id: RETRO_ID,
        companyId: ACME_ID,
        organizerId: ACME_OTHER_GUEST_ID,
        roomId: MAIN_ROOM_ID,
        start: '2026-12-01T12:00:00Z',
        end: '2026-12-01T13:00:00Z',
        guestIds: [ACME_ORGANIZER_ID],
      },
      {
        id: CANCELLED_ID,
        companyId: ACME_ID,
        organizerId: ACME_ORGANIZER_ID,
        roomId: MAIN_ROOM_ID,
        start: '2026-12-01T18:00:00Z',
        end: '2026-12-01T19:00:00Z',
        cancelled: true,
      },
      {
        id: LATER_ID,
        companyId: ACME_ID,
        organizerId: ACME_ORGANIZER_ID,
        roomId: MAIN_ROOM_ID,
        start: '2026-12-02T14:00:00Z',
        end: '2026-12-02T15:00:00Z',
      },
      {
        id: BETA_BOOKING_ID,
        companyId: BETA_ID,
        organizerId: BETA_ORGANIZER_ID,
        roomId: MAIN_ROOM_ID,
        start: '2026-12-01T16:00:00Z',
        end: '2026-12-01T17:00:00Z',
      },
    ]);
  });

  afterAll(async () => {
    await api.$disconnect();
    await prisma.$disconnect();
  });

  const asAcme = <T>(work: () => Promise<T>) => context.run(ACME_EMPLOYEE, work);

  const idsOf = async (filter: BookingFilter, limit = 20, afterId?: string) => {
    const page = await asAcme(() =>
      reader.listOfCompany(ACME_ID, filter, afterId === undefined ? { limit } : { limit, afterId }),
    );

    return { ids: page.items.map((item) => item.id), nextAfterId: page.nextAfterId };
  };

  describe('findOfCompany', () => {
    it('returns the booking with the names of its organizer and guests', async () => {
      const view = await asAcme(() => reader.findOfCompany(ACME_ID, PLANNING_ID));

      expect(view).toMatchObject({
        id: PLANNING_ID,
        roomId: MAIN_ROOM_ID,
        title: 'Sprint planning',
        startTime: new Date('2026-12-01T14:00:00Z'),
        endTime: new Date('2026-12-01T15:00:00Z'),
        status: 'CONFIRMED',
        organizer: { id: ACME_ORGANIZER_ID, name: 'Ana Acme' },
        allowGuestsToEdit: false,
        version: 1,
      });
      expect(view?.createdAt).toBeInstanceOf(Date);
      expect(view?.updatedAt).toBeInstanceOf(Date);
    });

    it('sorts the guests by name and keeps the ones deactivated since', async () => {
      const view = await asAcme(() => reader.findOfCompany(ACME_ID, PLANNING_ID));

      expect(view?.guests).toEqual([
        { id: ACME_GUEST_ID, name: 'Bruno Acme' },
        { id: ACME_OTHER_GUEST_ID, name: 'Carla Acme' },
        { id: ACME_FORMER_EMPLOYEE_ID, name: 'Davi Acme' },
      ]);
    });

    it('returns undefined for an unknown booking', async () => {
      await expect(
        asAcme(() => reader.findOfCompany(ACME_ID, UNKNOWN_ID)),
      ).resolves.toBeUndefined();
    });

    it('does not find a booking of another company by its id', async () => {
      await expect(
        asAcme(() => reader.findOfCompany(ACME_ID, BETA_BOOKING_ID)),
      ).resolves.toBeUndefined();
    });

    it('lets Row-Level Security hide another company even when the code asks for it', async () => {
      await expect(
        asAcme(() => reader.findOfCompany(BETA_ID, BETA_BOOKING_ID)),
      ).resolves.toBeUndefined();
    });
  });

  describe('listOfCompany', () => {
    it('lists the confirmed bookings of the company that start in the period, by start time', async () => {
      await expect(idsOf(CONFIRMED_ON_DAY_ONE)).resolves.toEqual({
        ids: [RETRO_ID, PLANNING_ID, REVIEW_ID],
        nextAfterId: null,
      });
    });

    it('lists the cancelled ones, or both', async () => {
      const cancelled = await idsOf({ ...DAY_ONE, statuses: ['CANCELLED'] });
      const both = await idsOf({ ...DAY_ONE, statuses: ['CONFIRMED', 'CANCELLED'] });

      expect(cancelled.ids).toEqual([CANCELLED_ID]);
      expect(both.ids).toEqual([RETRO_ID, PLANNING_ID, REVIEW_ID, CANCELLED_ID]);
    });

    it('filters by room', async () => {
      const { ids } = await idsOf({ ...CONFIRMED_ON_DAY_ONE, roomId: SMALL_ROOM_ID });

      expect(ids).toEqual([REVIEW_ID]);
    });

    it('keeps the bookings a user organizes or is invited to', async () => {
      const { ids } = await idsOf({ ...CONFIRMED_ON_DAY_ONE, participantId: ACME_ORGANIZER_ID });

      expect(ids).toEqual([RETRO_ID, PLANNING_ID]);
    });

    it('pages through bookings that start at the same time', async () => {
      const first = await idsOf(CONFIRMED_ON_DAY_ONE, 2);
      const second = await idsOf(CONFIRMED_ON_DAY_ONE, 2, first.nextAfterId ?? undefined);

      expect(first).toEqual({ ids: [RETRO_ID, PLANNING_ID], nextAfterId: PLANNING_ID });
      expect(second).toEqual({ ids: [REVIEW_ID], nextAfterId: null });
    });

    it('gives an empty page after a booking it cannot find', async () => {
      await expect(idsOf(CONFIRMED_ON_DAY_ONE, 20, BETA_BOOKING_ID)).resolves.toEqual({
        ids: [],
        nextAfterId: null,
      });
    });
  });
});
