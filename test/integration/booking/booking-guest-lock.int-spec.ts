import type { PrismaClient } from '../../../src/generated/prisma/client';
import { CreateBookingCommand } from '../../../src/modules/booking/application/commands/create-booking.command';
import { CreateBookingHandler } from '../../../src/modules/booking/application/commands/create-booking.handler';
import { UpdateBookingCommand } from '../../../src/modules/booking/application/commands/update-booking.command';
import { UpdateBookingHandler } from '../../../src/modules/booking/application/commands/update-booking.handler';
import { ReleaseUpcomingBookings } from '../../../src/modules/booking/application/release-upcoming-bookings';
import { PrismaBookingRepository } from '../../../src/modules/booking/infrastructure/prisma-booking.repository';
import { PrismaIdempotencyKeys } from '../../../src/modules/booking/infrastructure/prisma-idempotency-keys';
import { PrismaRoomReader } from '../../../src/modules/booking/infrastructure/prisma-room-reader';
import { PrismaUserDirectory } from '../../../src/modules/booking/infrastructure/prisma-user-directory';
import { DeactivateUserCommand } from '../../../src/modules/iam/application/commands/deactivate-user.command';
import { DeactivateUserHandler } from '../../../src/modules/iam/application/commands/deactivate-user.handler';
import type { UpcomingBookingsReleaser } from '../../../src/modules/iam/application/ports/upcoming-bookings-releaser';
import { PrismaRefreshTokenStore } from '../../../src/modules/iam/infrastructure/prisma-refresh-token.store';
import { PrismaUserRepository } from '../../../src/modules/iam/infrastructure/prisma-user.repository';
import { RuleViolationsError } from '../../../src/shared/domain/rule-violations-error';
import { TenantContext } from '../../../src/shared/infrastructure/database/tenant-context';
import { TenantDatabase } from '../../../src/shared/infrastructure/database/tenant-database';
import {
  ACME_EMPLOYEE,
  ACME_GUEST_ID,
  ACME_ID,
  ACME_ORGANIZER_ID,
  BUILDING_ADMIN,
  BUILDING_ADMIN_ID,
  MAIN_ROOM_ID,
  seedBuilding,
} from '../seed';
import { clearDatabase, connect, connectAsApi } from '../test-database';
import { gate, sessionsWaitingForALock, waitUntil } from '../waiting';

const NOW = new Date('2026-12-01T12:00:00Z');
const BOOKING_ID = '40000000-0000-4000-8000-000000000001';

// A booking that invites Bruno and the deactivation of Bruno, written at the same time.
// The booking holds its guests until it commits, so whichever comes second waits and
// then decides on what the first left: Bruno is never left on the guest list of a
// booking once he is gone.
describe('Booking guests and their deactivation', () => {
  let prisma: PrismaClient;
  let api: PrismaClient;
  let context: TenantContext;
  let database: TenantDatabase;
  let createBooking: CreateBookingHandler;
  let updateBooking: UpdateBookingHandler;
  let bookings: PrismaBookingRepository;

  const clock = { now: () => NOW };

  const deactivateUser = (releaser: UpcomingBookingsReleaser) =>
    new DeactivateUserHandler(
      database,
      new PrismaUserRepository(database),
      new PrismaRefreshTokenStore(database),
      releaser,
      clock,
    );

  beforeAll(() => {
    prisma = connect();
    api = connectAsApi();
    context = new TenantContext();
    database = new TenantDatabase(api, context);
    bookings = new PrismaBookingRepository(database);

    createBooking = new CreateBookingHandler(
      database,
      bookings,
      new PrismaRoomReader(database),
      new PrismaUserDirectory(database),
      new PrismaIdempotencyKeys(database),
      clock,
      { generate: () => BOOKING_ID },
    );
    updateBooking = new UpdateBookingHandler(
      database,
      bookings,
      new PrismaRoomReader(database),
      new PrismaUserDirectory(database),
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

  const organizer = { id: ACME_ORGANIZER_ID, companyId: ACME_ID, role: 'EMPLOYEE' } as const;

  // 11:00 to 12:00 in the building, the day after NOW.
  const book = (guestIds: string[]) =>
    createBooking.execute(
      new CreateBookingCommand({
        actor: organizer,
        roomId: MAIN_ROOM_ID,
        title: 'Sprint planning',
        startTime: new Date('2026-12-02T14:00:00Z'),
        endTime: new Date('2026-12-02T15:00:00Z'),
        guestIds,
        allowGuestsToEdit: false,
      }),
    );

  const inviteBruno = () => book([ACME_GUEST_ID]);

  // The same booking, created with no guest, gets Bruno through an edit.
  const inviteBrunoByEdit = () =>
    updateBooking.execute(
      new UpdateBookingCommand({
        actor: organizer,
        bookingId: BOOKING_ID,
        expectedVersion: 1,
        changes: { guestIds: [ACME_GUEST_ID] },
      }),
    );

  const deactivateBruno = (releaser: UpcomingBookingsReleaser) =>
    context.run(BUILDING_ADMIN, () =>
      deactivateUser(releaser).execute(
        new DeactivateUserCommand({
          actor: { id: BUILDING_ADMIN_ID, companyId: null, role: 'BUILDING_ADMIN' },
          companyId: ACME_ID,
          userId: ACME_GUEST_ID,
        }),
      ),
    );

  const guestsOf = async (bookingId: string) =>
    (await prisma.bookingGuest.findMany({ where: { bookingId } })).map((guest) => guest.userId);

  it('takes a guest off the booking when the deactivation waited for it to commit', async () => {
    const bookingDone = gate();
    let booked = false;

    // The handler joins this transaction, which the test keeps open after the save.
    const booking = context.run(ACME_EMPLOYEE, () =>
      database.run(async () => {
        await inviteBruno();
        booked = true;
        await bookingDone.opened;
      }),
    );
    await waitUntil(() => booked);

    const deactivation = deactivateBruno(new ReleaseUpcomingBookings(bookings));
    await waitUntil(async () => (await sessionsWaitingForALock(prisma)) === 1);

    bookingDone.open();
    await booking;
    await deactivation;

    await expect(guestsOf(BOOKING_ID)).resolves.toEqual([]);
    await expect(
      prisma.booking.findUniqueOrThrow({ where: { id: BOOKING_ID } }),
    ).resolves.toMatchObject({ status: 'CONFIRMED', version: 2 });
  });

  it('refuses a guest whose deactivation was in progress when the booking came', async () => {
    const deactivationDone = gate();
    let deactivated = false;
    const real = new ReleaseUpcomingBookings(bookings);

    const deactivation = deactivateBruno({
      withdrawUpcomingOfCompany: (companyId, now) => real.withdrawUpcomingOfCompany(companyId, now),
      releaseUser: async (userId, now) => {
        await real.releaseUser(userId, now);
        deactivated = true;
        await deactivationDone.opened;
      },
    });
    await waitUntil(() => deactivated);

    const booking = context.run(ACME_EMPLOYEE, inviteBruno).catch((error: unknown) => error);
    await waitUntil(async () => (await sessionsWaitingForALock(prisma)) === 1);

    deactivationDone.open();
    await deactivation;

    const error = await booking;
    expect(error).toBeInstanceOf(RuleViolationsError);
    expect((error as RuleViolationsError).violations.map((v) => v.code)).toEqual(['INVALID_GUEST']);
    expect(await prisma.booking.count()).toBe(0);
  });

  describe('when an edit invites him', () => {
    beforeEach(async () => {
      await context.run(ACME_EMPLOYEE, () => book([]));
    });

    it('takes him off the booking when the deactivation waited for the edit', async () => {
      const editDone = gate();
      let edited = false;

      const edit = context.run(ACME_EMPLOYEE, () =>
        database.run(async () => {
          await inviteBrunoByEdit();
          edited = true;
          await editDone.opened;
        }),
      );
      await waitUntil(() => edited);

      const deactivation = deactivateBruno(new ReleaseUpcomingBookings(bookings));
      await waitUntil(async () => (await sessionsWaitingForALock(prisma)) === 1);

      editDone.open();
      await edit;
      await deactivation;

      await expect(guestsOf(BOOKING_ID)).resolves.toEqual([]);
      await expect(
        prisma.booking.findUniqueOrThrow({ where: { id: BOOKING_ID } }),
      ).resolves.toMatchObject({ status: 'CONFIRMED', version: 3 });
    });

    it('refuses him when his deactivation was in progress when the edit came', async () => {
      const deactivationDone = gate();
      let deactivated = false;
      const real = new ReleaseUpcomingBookings(bookings);

      const deactivation = deactivateBruno({
        withdrawUpcomingOfCompany: (companyId, now) =>
          real.withdrawUpcomingOfCompany(companyId, now),
        releaseUser: async (userId, now) => {
          await real.releaseUser(userId, now);
          deactivated = true;
          await deactivationDone.opened;
        },
      });
      await waitUntil(() => deactivated);

      const edit = context.run(ACME_EMPLOYEE, inviteBrunoByEdit).catch((error: unknown) => error);
      await waitUntil(async () => (await sessionsWaitingForALock(prisma)) === 1);

      deactivationDone.open();
      await deactivation;

      const error = await edit;
      expect(error).toBeInstanceOf(RuleViolationsError);
      expect((error as RuleViolationsError).violations.map((v) => v.code)).toEqual([
        'INVALID_GUEST',
      ]);
      await expect(guestsOf(BOOKING_ID)).resolves.toEqual([]);
      await expect(
        prisma.booking.findUniqueOrThrow({ where: { id: BOOKING_ID } }),
      ).resolves.toMatchObject({ version: 1 });
    });
  });
});
