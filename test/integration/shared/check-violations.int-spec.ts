import type { PrismaClient } from '../../../src/generated/prisma/client';
import { Booking } from '../../../src/modules/booking/domain/booking';
import { BookingTooShortError } from '../../../src/modules/booking/domain/errors/booking-too-short.error';
import { InvalidBookingTitleError } from '../../../src/modules/booking/domain/errors/invalid-booking-title.error';
import { InvalidTimeGranularityError } from '../../../src/modules/booking/domain/errors/invalid-time-granularity.error';
import { OutsideBusinessHoursError } from '../../../src/modules/booking/domain/errors/outside-business-hours.error';
import { PrismaBookingRepository } from '../../../src/modules/booking/infrastructure/prisma-booking.repository';
import { InvalidRoomCapacityError } from '../../../src/modules/room/domain/errors/invalid-room-capacity.error';
import { InvalidRoomNameError } from '../../../src/modules/room/domain/errors/invalid-room-name.error';
import { Room } from '../../../src/modules/room/domain/room';
import { PrismaRoomRepository } from '../../../src/modules/room/infrastructure/prisma-room.repository';
import { TenantContext } from '../../../src/shared/infrastructure/database/tenant-context';
import { TenantDatabase } from '../../../src/shared/infrastructure/database/tenant-database';
import {
  ACME_EMPLOYEE,
  ACME_ID,
  ACME_ORGANIZER_ID,
  BUILDING_ADMIN,
  MAIN_ROOM_ID,
  seedBuilding,
} from '../seed';
import { clearDatabase, connect, connectAsApi } from '../test-database';

const NOW = new Date('2026-11-30T12:00:00Z');
const NEW_ROOM_ID = '30000000-0000-4000-8000-000000000011';

// The domain and the CHECK constraints measure the same rules, so a value that breaks a
// CHECK never gets this far. If one ever does, it answers as the rule of the domain it
// breaks, never as a 500.
describe('CHECK violations', () => {
  let prisma: PrismaClient;
  let api: PrismaClient;
  let context: TenantContext;
  let database: TenantDatabase;

  beforeAll(() => {
    prisma = connect();
    api = connectAsApi();
    context = new TenantContext();
    database = new TenantDatabase(api, context);
  });

  beforeEach(async () => {
    await clearDatabase(prisma);
    await seedBuilding(prisma);
  });

  afterAll(async () => {
    await api.$disconnect();
    await prisma.$disconnect();
  });

  describe('of a room', () => {
    const rooms = () => new PrismaRoomRepository(database);
    const asBuildingAdmin = <T>(work: () => Promise<T>) =>
      context.run(BUILDING_ADMIN, () => database.run(work));

    // restore() takes the state as it is: it is how a value can skip the domain.
    const roomWith = (name: string, capacity: number) =>
      Room.restore({
        id: NEW_ROOM_ID,
        name,
        capacity,
        isActive: true,
        createdAt: NOW,
        updatedAt: NOW,
      });

    it('answers rooms_name_ck as INVALID_ROOM_NAME', async () => {
      await expect(asBuildingAdmin(() => rooms().add(roomWith(' I ', 4)))).rejects.toBeInstanceOf(
        InvalidRoomNameError,
      );
    });

    it('answers rooms_capacity_ck as INVALID_ROOM_CAPACITY', async () => {
      await expect(
        asBuildingAdmin(() => rooms().add(roomWith('Ipe Room', 0))),
      ).rejects.toBeInstanceOf(InvalidRoomCapacityError);
    });
  });

  describe('of a booking', () => {
    const BOOKING_CHECKS = {
      bookings_title_ck: 'char_length(btrim(title)) BETWEEN 3 AND 100',
      bookings_time_order_ck: 'end_time > start_time',
      bookings_min_duration_ck: "end_time - start_time >= interval '30 minutes'",
      bookings_grid_ck:
        'extract(epoch FROM start_time)::bigint % 900 = 0 AND extract(epoch FROM end_time)::bigint % 900 = 0',
      bookings_max_duration_ck: "end_time - start_time <= interval '1 day'",
    };
    type BookingCheck = keyof typeof BOOKING_CHECKS;

    const replaceCheck = async (name: BookingCheck, definition: string) => {
      await prisma.$executeRawUnsafe(
        `ALTER TABLE bookings DROP CONSTRAINT ${name}, ADD CONSTRAINT ${name} CHECK (${definition})`,
      );
    };

    const bookingAt = (start: string, end: string, title = 'Planning') =>
      Booking.create({
        id: '40000000-0000-4000-8000-000000000001',
        actor: { id: ACME_ORGANIZER_ID, companyId: ACME_ID, role: 'EMPLOYEE' },
        room: { id: MAIN_ROOM_ID, capacity: 8, isActive: true },
        title,
        startTime: new Date(start),
        endTime: new Date(end),
        guestIds: [],
        guestCandidates: [],
        now: NOW,
      });

    // No booking can break these CHECKs after the domain, so each test narrows one of
    // them for a moment to see how its violation is answered.
    it.each([
      {
        check: 'bookings_title_ck' as const,
        narrowed: 'char_length(btrim(title)) BETWEEN 3 AND 10',
        booking: () =>
          bookingAt('2026-12-01T14:00:00Z', '2026-12-01T15:00:00Z', 'A title longer than ten'),
        error: InvalidBookingTitleError,
      },
      {
        check: 'bookings_time_order_ck' as const,
        narrowed: "end_time > start_time + interval '1 hour'",
        booking: () => bookingAt('2026-12-01T14:00:00Z', '2026-12-01T15:00:00Z'),
        error: BookingTooShortError,
      },
      {
        check: 'bookings_min_duration_ck' as const,
        narrowed: "end_time - start_time >= interval '2 hours'",
        booking: () => bookingAt('2026-12-01T14:00:00Z', '2026-12-01T15:00:00Z'),
        error: BookingTooShortError,
      },
      {
        check: 'bookings_grid_ck' as const,
        narrowed: 'extract(epoch FROM start_time)::bigint % 3600 = 0',
        booking: () => bookingAt('2026-12-01T14:15:00Z', '2026-12-01T15:15:00Z'),
        error: InvalidTimeGranularityError,
      },
      {
        check: 'bookings_max_duration_ck' as const,
        narrowed: "end_time - start_time <= interval '30 minutes'",
        booking: () => bookingAt('2026-12-01T14:00:00Z', '2026-12-01T15:00:00Z'),
        error: OutsideBusinessHoursError,
      },
    ])('answers $check as $error.name', async ({ check, narrowed, booking, error }) => {
      const bookings = new PrismaBookingRepository(database);
      await replaceCheck(check, narrowed);

      try {
        await expect(
          context.run(ACME_EMPLOYEE, () => database.run(() => bookings.save(booking()))),
        ).rejects.toBeInstanceOf(error);
      } finally {
        await replaceCheck(check, BOOKING_CHECKS[check]);
      }
    });
  });
});
