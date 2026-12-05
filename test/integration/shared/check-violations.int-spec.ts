import type { PrismaClient } from '../../../src/generated/prisma/client';
import { Booking } from '../../../src/modules/booking/domain/booking';
import { InvalidBookingTitleError } from '../../../src/modules/booking/domain/errors/invalid-booking-title.error';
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
import { clearDatabase, connect } from '../test-database';

const NOW = new Date('2026-11-30T12:00:00Z');
const NEW_ROOM_ID = '30000000-0000-4000-8000-000000000011';

// The domain and the CHECK constraints measure the same rules, so a value that breaks a
// CHECK never gets this far. If one ever does, it answers as the rule of the domain it
// breaks, never as a 500.
describe('CHECK violations', () => {
  let prisma: PrismaClient;
  let context: TenantContext;
  let database: TenantDatabase;

  beforeAll(() => {
    prisma = connect();
    context = new TenantContext();
    database = new TenantDatabase(prisma, context);
  });

  beforeEach(async () => {
    await clearDatabase(prisma);
    await seedBuilding(prisma);
  });

  afterAll(async () => {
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
    // No title can break bookings_title_ck after the domain, so the test narrows the
    // CHECK for a moment to see how its violation is answered.
    beforeEach(async () => {
      await prisma.$executeRawUnsafe(`
        ALTER TABLE bookings DROP CONSTRAINT bookings_title_ck,
          ADD CONSTRAINT bookings_title_ck CHECK (char_length(btrim(title)) BETWEEN 3 AND 10)`);
    });

    afterEach(async () => {
      await prisma.$executeRawUnsafe(`
        ALTER TABLE bookings DROP CONSTRAINT bookings_title_ck,
          ADD CONSTRAINT bookings_title_ck CHECK (char_length(btrim(title)) BETWEEN 3 AND 100)`);
    });

    it('answers bookings_title_ck as INVALID_BOOKING_TITLE', async () => {
      const booking = Booking.create({
        id: '40000000-0000-4000-8000-000000000001',
        actor: { id: ACME_ORGANIZER_ID, companyId: ACME_ID, role: 'EMPLOYEE' },
        room: { id: MAIN_ROOM_ID, capacity: 8, isActive: true },
        title: 'A title longer than ten characters',
        startTime: new Date('2026-12-01T14:00:00Z'),
        endTime: new Date('2026-12-01T15:00:00Z'),
        guestIds: [],
        guestCandidates: [],
        now: NOW,
      });
      const bookings = new PrismaBookingRepository(database);

      await expect(
        context.run(ACME_EMPLOYEE, () => database.run(() => bookings.save(booking))),
      ).rejects.toBeInstanceOf(InvalidBookingTitleError);
    });
  });
});
