import type { PrismaClient } from '../../../src/generated/prisma/client';
import { UpdateBookingCommand } from '../../../src/modules/booking/application/commands/update-booking.command';
import { UpdateBookingHandler } from '../../../src/modules/booking/application/commands/update-booking.handler';
import { ReleaseUpcomingBookings } from '../../../src/modules/booking/application/release-upcoming-bookings';
import { ConcurrentModificationError } from '../../../src/modules/booking/domain/errors/concurrent-modification.error';
import { PrismaBookingRepository } from '../../../src/modules/booking/infrastructure/prisma-booking.repository';
import { PrismaRoomReader } from '../../../src/modules/booking/infrastructure/prisma-room-reader';
import { PrismaUserDirectory } from '../../../src/modules/booking/infrastructure/prisma-user-directory';
import { DeactivateUserCommand } from '../../../src/modules/iam/application/commands/deactivate-user.command';
import { DeactivateUserHandler } from '../../../src/modules/iam/application/commands/deactivate-user.handler';
import type { UpcomingBookingsReleaser } from '../../../src/modules/iam/application/ports/upcoming-bookings-releaser';
import { PrismaRefreshTokenStore } from '../../../src/modules/iam/infrastructure/prisma-refresh-token.store';
import { PrismaUserRepository } from '../../../src/modules/iam/infrastructure/prisma-user.repository';
import { TenantContext } from '../../../src/shared/infrastructure/database/tenant-context';
import { TenantDatabase } from '../../../src/shared/infrastructure/database/tenant-database';
import { insertBookings } from '../booking-rows';
import {
  ACME_ADMIN,
  ACME_ADMIN_ID,
  ACME_EMPLOYEE,
  ACME_GUEST_ID,
  ACME_ID,
  ACME_ORGANIZER_ID,
  MAIN_ROOM_ID,
  seedBuilding,
} from '../seed';
import { clearDatabase, connect, connectAsApi } from '../test-database';
import { gate, sessionsWaitingForALock, waitUntil } from '../waiting';

const NOW = new Date('2026-12-01T12:00:00Z');
const PLANNING_ID = '40000000-0000-4000-8000-000000000001';

// The deactivation of Bruno and an edit of a booking he is invited to, written at the
// same time. The cascade holds the bookings it changes, so whichever comes second waits
// and then works on what the first left: the deactivation always goes through, and an
// edit that came too late is refused as outdated, never saved over the cascade.
describe('Deactivation cascades and edits of the same booking', () => {
  let prisma: PrismaClient;
  let api: PrismaClient;
  let context: TenantContext;
  let database: TenantDatabase;
  let bookings: PrismaBookingRepository;
  let updateBooking: UpdateBookingHandler;

  const clock = { now: () => NOW };

  beforeAll(() => {
    prisma = connect();
    api = connectAsApi();
    context = new TenantContext();
    database = new TenantDatabase(api, context);
    bookings = new PrismaBookingRepository(database);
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
    // 11:00 to 12:00 in the building, the day after NOW. Ana organizes, Bruno is invited.
    await insertBookings(prisma, [
      {
        id: PLANNING_ID,
        companyId: ACME_ID,
        organizerId: ACME_ORGANIZER_ID,
        roomId: MAIN_ROOM_ID,
        title: 'Sprint planning',
        start: '2026-12-02T14:00:00Z',
        end: '2026-12-02T15:00:00Z',
        guestIds: [ACME_GUEST_ID],
      },
    ]);
  });

  afterAll(async () => {
    await api.$disconnect();
    await prisma.$disconnect();
  });

  const renamePlanning = () =>
    updateBooking.execute(
      new UpdateBookingCommand({
        actor: { id: ACME_ORGANIZER_ID, companyId: ACME_ID, role: 'EMPLOYEE' },
        bookingId: PLANNING_ID,
        expectedVersion: 1,
        changes: { title: 'Sprint planning (moved)' },
      }),
    );

  const deactivateBruno = (releaser: UpcomingBookingsReleaser) =>
    context.run(ACME_ADMIN, () =>
      new DeactivateUserHandler(
        database,
        new PrismaUserRepository(database),
        new PrismaRefreshTokenStore(database),
        releaser,
        clock,
      ).execute(
        new DeactivateUserCommand({
          actor: { id: ACME_ADMIN_ID, companyId: ACME_ID, role: 'COMPANY_ADMIN' },
          companyId: ACME_ID,
          userId: ACME_GUEST_ID,
        }),
      ),
    );

  const planning = () =>
    prisma.booking.findUniqueOrThrow({
      where: { id: PLANNING_ID },
      select: { title: true, version: true, guests: { select: { userId: true } } },
    });

  it('waits for an edit in progress and then takes the guest off the edited booking', async () => {
    const editDone = gate();
    let edited = false;

    // The handler joins this transaction, which the test keeps open after the save.
    const edit = context.run(ACME_EMPLOYEE, () =>
      database.run(async () => {
        await renamePlanning();
        edited = true;
        await editDone.opened;
      }),
    );
    await waitUntil(() => edited);

    const deactivation = deactivateBruno(new ReleaseUpcomingBookings(bookings));
    await waitUntil(async () => (await sessionsWaitingForALock(prisma)) === 1);

    editDone.open();
    await edit;
    await expect(deactivation).resolves.toBeUndefined();

    await expect(planning()).resolves.toEqual({
      title: 'Sprint planning (moved)',
      version: 3,
      guests: [],
    });
  });

  it('makes an edit that comes during the cascade wait for it, then refuses it as outdated', async () => {
    const cascadeDone = gate();
    let released = false;
    const real = new ReleaseUpcomingBookings(bookings);

    const deactivation = deactivateBruno({
      withdrawUpcomingOfCompany: (companyId, now) => real.withdrawUpcomingOfCompany(companyId, now),
      releaseUser: async (userId, now) => {
        await real.releaseUser(userId, now);
        released = true;
        await cascadeDone.opened;
      },
    });
    await waitUntil(() => released);

    const edit = context.run(ACME_EMPLOYEE, renamePlanning).catch((error: unknown) => error);
    await waitUntil(async () => (await sessionsWaitingForALock(prisma)) === 1);

    cascadeDone.open();
    await deactivation;

    await expect(edit).resolves.toBeInstanceOf(ConcurrentModificationError);
    await expect(planning()).resolves.toEqual({
      title: 'Sprint planning',
      version: 2,
      guests: [],
    });
  });
});
