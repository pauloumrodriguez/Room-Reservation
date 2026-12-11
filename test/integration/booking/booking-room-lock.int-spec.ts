import type { PrismaClient } from '../../../src/generated/prisma/client';
import { CreateBookingCommand } from '../../../src/modules/booking/application/commands/create-booking.command';
import { CreateBookingHandler } from '../../../src/modules/booking/application/commands/create-booking.handler';
import { PrismaBookingRepository } from '../../../src/modules/booking/infrastructure/prisma-booking.repository';
import { PrismaIdempotencyKeys } from '../../../src/modules/booking/infrastructure/prisma-idempotency-keys';
import { PrismaRoomReader } from '../../../src/modules/booking/infrastructure/prisma-room-reader';
import { PrismaUserDirectory } from '../../../src/modules/booking/infrastructure/prisma-user-directory';
import { DeactivateRoomCommand } from '../../../src/modules/room/application/commands/deactivate-room.command';
import { DeactivateRoomHandler } from '../../../src/modules/room/application/commands/deactivate-room.handler';
import { RoomHasFutureBookingsError } from '../../../src/modules/room/domain/errors/room-has-future-bookings.error';
import { PrismaRoomRepository } from '../../../src/modules/room/infrastructure/prisma-room.repository';
import { PrismaUpcomingRoomBookings } from '../../../src/modules/room/infrastructure/prisma-upcoming-room-bookings';
import { RuleViolationsError } from '../../../src/shared/domain/rule-violations-error';
import {
  TenantContext,
  type Tenant,
} from '../../../src/shared/infrastructure/database/tenant-context';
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
import { gate, sessionsWaitingForALock, waitUntil } from '../waiting';

const NOW = new Date('2026-12-01T12:00:00Z');
const BOOKING_ID = '40000000-0000-4000-8000-000000000001';

// A booking and a change to its room, written at the same time. Whichever locks the
// room first goes ahead; the other one waits and then decides on what the first left.
describe('Booking commands and room changes', () => {
  let prisma: PrismaClient;
  let api: PrismaClient;
  let context: TenantContext;
  let database: TenantDatabase;
  let createBooking: CreateBookingHandler;
  let deactivateRoom: DeactivateRoomHandler;
  let roomRepository: PrismaRoomRepository;

  beforeAll(() => {
    prisma = connect();
    api = connectAsApi();
    context = new TenantContext();
    database = new TenantDatabase(api, context);
    roomRepository = new PrismaRoomRepository(database);
    const clock = { now: () => NOW };

    createBooking = new CreateBookingHandler(
      database,
      new PrismaBookingRepository(database),
      new PrismaRoomReader(database),
      new PrismaUserDirectory(database),
      new PrismaIdempotencyKeys(database),
      clock,
      { generate: () => BOOKING_ID },
    );
    deactivateRoom = new DeactivateRoomHandler(
      database,
      roomRepository,
      new PrismaUpcomingRoomBookings(database),
      clock,
    );
  });

  beforeEach(async () => {
    await clearDatabase(prisma);
    await seedBuilding(prisma);
  });

  afterAll(async () => {
    await api.$disconnect();
    await prisma.$disconnect();
  });

  const inTransactionOf = <T>(tenant: Tenant, work: () => Promise<T>) =>
    context.run(tenant, () => database.run(work));

  // 11:00 to 12:00 in the building, the day after NOW.
  const bookMainRoom = () =>
    createBooking.execute(
      new CreateBookingCommand({
        actor: { id: ACME_ORGANIZER_ID, companyId: ACME_ID, role: 'EMPLOYEE' },
        roomId: MAIN_ROOM_ID,
        title: 'Sprint planning',
        startTime: new Date('2026-12-02T14:00:00Z'),
        endTime: new Date('2026-12-02T15:00:00Z'),
        guestIds: [],
        allowGuestsToEdit: false,
      }),
    );

  it('refuses a booking in a room deactivated while the booking waited for it', async () => {
    const deactivationDone = gate();
    let deactivated = false;

    const deactivation = inTransactionOf(BUILDING_ADMIN, async () => {
      const room = await roomRepository.findByIdForUpdate(MAIN_ROOM_ID);
      if (room?.deactivate(0, NOW) === true) {
        await roomRepository.save(room);
      }
      deactivated = true;
      await deactivationDone.opened;
    });
    await waitUntil(() => deactivated);

    const booking = context.run(ACME_EMPLOYEE, bookMainRoom).catch((error: unknown) => error);
    await waitUntil(async () => (await sessionsWaitingForALock(prisma)) === 1);

    deactivationDone.open();
    await deactivation;

    const error = await booking;
    expect(error).toBeInstanceOf(RuleViolationsError);
    expect((error as RuleViolationsError).violations.map((v) => v.code)).toEqual(['ROOM_INACTIVE']);
    expect(await prisma.booking.count()).toBe(0);
  });

  it('counts a booking written while the deactivation waited for the room', async () => {
    const bookingDone = gate();
    let booked = false;

    // The handler joins this transaction, which the test keeps open after the save.
    const booking = inTransactionOf(ACME_EMPLOYEE, async () => {
      await bookMainRoom();
      booked = true;
      await bookingDone.opened;
    });
    await waitUntil(() => booked);

    const deactivation = context
      .run(BUILDING_ADMIN, () =>
        deactivateRoom.execute(new DeactivateRoomCommand({ roomId: MAIN_ROOM_ID })),
      )
      .catch((error: unknown) => error);
    await waitUntil(async () => (await sessionsWaitingForALock(prisma)) === 1);

    bookingDone.open();
    await booking;

    expect(await deactivation).toBeInstanceOf(RoomHasFutureBookingsError);
    expect(await prisma.room.findUnique({ where: { id: MAIN_ROOM_ID } })).toMatchObject({
      isActive: true,
    });
  });
});
