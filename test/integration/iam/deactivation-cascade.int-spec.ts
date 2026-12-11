import type { PrismaClient } from '../../../src/generated/prisma/client';
import { ReleaseUpcomingBookings } from '../../../src/modules/booking/application/release-upcoming-bookings';
import { Booking } from '../../../src/modules/booking/domain/booking';
import { PrismaBookingRepository } from '../../../src/modules/booking/infrastructure/prisma-booking.repository';
import { DeactivateCompanyCommand } from '../../../src/modules/iam/application/commands/deactivate-company.command';
import { DeactivateCompanyHandler } from '../../../src/modules/iam/application/commands/deactivate-company.handler';
import { DeactivateUserCommand } from '../../../src/modules/iam/application/commands/deactivate-user.command';
import { DeactivateUserHandler } from '../../../src/modules/iam/application/commands/deactivate-user.handler';
import type { UpcomingBookingsReleaser } from '../../../src/modules/iam/application/ports/upcoming-bookings-releaser';
import { PrismaCompanyRepository } from '../../../src/modules/iam/infrastructure/prisma-company.repository';
import { PrismaRefreshTokenStore } from '../../../src/modules/iam/infrastructure/prisma-refresh-token.store';
import { PrismaUserRepository } from '../../../src/modules/iam/infrastructure/prisma-user.repository';
import type { Actor } from '../../../src/shared/domain/actor';
import { TenantContext } from '../../../src/shared/infrastructure/database/tenant-context';
import { TenantDatabase } from '../../../src/shared/infrastructure/database/tenant-database';
import {
  ACME_ADMIN,
  ACME_ADMIN_ID,
  ACME_EMPLOYEE,
  ACME_GUEST_ID,
  ACME_ID,
  ACME_ORGANIZER_ID,
  BETA_EMPLOYEE,
  BETA_ID,
  BETA_ORGANIZER_ID,
  BUILDING_ADMIN,
  BUILDING_ADMIN_ID,
  MAIN_ROOM_ID,
  SMALL_ROOM_ID,
  seedBuilding,
} from '../seed';
import { clearDatabase, connect, connectAsApi } from '../test-database';

const CREATED_AT = new Date('2026-11-30T12:00:00Z');
// 10:00 in the building: the 09:30 booking has started, the later ones have not.
const NOW = new Date('2026-12-01T13:00:00Z');

const ANA_UPCOMING = '40000000-0000-4000-8000-000000000001';
const BRUNO_UPCOMING = '40000000-0000-4000-8000-000000000002';
const ANA_STARTED = '40000000-0000-4000-8000-000000000003';
const BETA_UPCOMING = '40000000-0000-4000-8000-000000000004';

const buildingAdmin: Actor = { id: BUILDING_ADMIN_ID, companyId: null, role: 'BUILDING_ADMIN' };
const acmeAdmin: Actor = { id: ACME_ADMIN_ID, companyId: ACME_ID, role: 'COMPANY_ADMIN' };

function booking(options: {
  id: string;
  organizer: { id: string; companyId: string };
  roomId?: string;
  start: string;
  end: string;
  guestIds?: string[];
}): Booking {
  const guestIds = options.guestIds ?? [];

  return Booking.create({
    id: options.id,
    actor: { ...options.organizer, role: 'EMPLOYEE' },
    room: { id: options.roomId ?? MAIN_ROOM_ID, capacity: 8, isActive: true },
    title: 'Weekly sync',
    startTime: new Date(`2026-12-01T${options.start}:00Z`),
    endTime: new Date(`2026-12-01T${options.end}:00Z`),
    guestIds,
    guestCandidates: guestIds.map((id) => ({
      id,
      companyId: options.organizer.companyId,
      isActive: true,
    })),
    allowGuestsToEdit: false,
    now: CREATED_AT,
  });
}

describe('Deactivation cascades', () => {
  let prisma: PrismaClient;
  let api: PrismaClient;
  let context: TenantContext;
  let database: TenantDatabase;
  let bookings: PrismaBookingRepository;
  let refreshTokens: PrismaRefreshTokenStore;

  const clock = { now: () => NOW };
  const release = () => new ReleaseUpcomingBookings(bookings);

  const companyHandler = (releaser: UpcomingBookingsReleaser = release()) =>
    new DeactivateCompanyHandler(
      database,
      new PrismaCompanyRepository(database),
      new PrismaUserRepository(database),
      refreshTokens,
      releaser,
      clock,
    );

  const userHandler = () =>
    new DeactivateUserHandler(
      database,
      new PrismaUserRepository(database),
      refreshTokens,
      release(),
      clock,
    );

  const statusOf = async (bookingId: string) =>
    prisma.booking.findUniqueOrThrow({
      where: { id: bookingId },
      select: { status: true, version: true, cancelledAt: true },
    });

  const guestsOf = async (bookingId: string) =>
    (await prisma.bookingGuest.findMany({ where: { bookingId } })).map((guest) => guest.userId);

  const revokedAt = async (userId: string) =>
    (await prisma.refreshToken.findFirstOrThrow({ where: { userId } })).revokedAt;

  beforeAll(() => {
    prisma = connect();
    api = connectAsApi();
    context = new TenantContext();
    database = new TenantDatabase(api, context);
    bookings = new PrismaBookingRepository(database);
    refreshTokens = new PrismaRefreshTokenStore(database);
  });

  beforeEach(async () => {
    await clearDatabase(prisma);
    await seedBuilding(prisma);

    const ana = { id: ACME_ORGANIZER_ID, companyId: ACME_ID };
    const bruno = { id: ACME_GUEST_ID, companyId: ACME_ID };

    await context.run(ACME_EMPLOYEE, () =>
      database.run(async () => {
        await bookings.save(
          booking({
            id: ANA_UPCOMING,
            organizer: ana,
            start: '14:00',
            end: '15:00',
            guestIds: [bruno.id],
          }),
        );
        await bookings.save(
          booking({ id: BRUNO_UPCOMING, organizer: bruno, start: '16:00', end: '17:00' }),
        );
        await bookings.save(
          booking({
            id: ANA_STARTED,
            organizer: ana,
            roomId: SMALL_ROOM_ID,
            start: '12:30',
            end: '13:30',
          }),
        );
      }),
    );
    await context.run(BETA_EMPLOYEE, () =>
      database.run(() =>
        bookings.save(
          booking({
            id: BETA_UPCOMING,
            organizer: { id: BETA_ORGANIZER_ID, companyId: BETA_ID },
            start: '18:00',
            end: '19:00',
          }),
        ),
      ),
    );

    for (const [index, userId] of [ACME_ORGANIZER_ID, ACME_GUEST_ID, BETA_ORGANIZER_ID].entries()) {
      await refreshTokens.save({
        id: `50000000-0000-4000-8000-00000000000${String(index)}`,
        userId,
        familyId: `60000000-0000-4000-8000-00000000000${String(index)}`,
        token: `rt_token-${String(index)}`,
        expiresAt: new Date('2026-12-08T12:00:00Z'),
      });
    }
  });

  afterAll(async () => {
    await api.$disconnect();
    await prisma.$disconnect();
  });

  describe('deactivating a company', () => {
    const deactivateAcme = (releaser?: UpcomingBookingsReleaser) =>
      context.run(BUILDING_ADMIN, () =>
        companyHandler(releaser).execute(
          new DeactivateCompanyCommand({ actor: buildingAdmin, companyId: ACME_ID }),
        ),
      );

    it('deactivates the company, its users and their sessions', async () => {
      await deactivateAcme();

      await expect(
        prisma.company.findUniqueOrThrow({ where: { id: ACME_ID } }),
      ).resolves.toMatchObject({
        isActive: false,
        deactivatedAt: NOW,
      });
      await expect(
        prisma.user.count({ where: { companyId: ACME_ID, isActive: true } }),
      ).resolves.toBe(0);
      await expect(revokedAt(ACME_ORGANIZER_ID)).resolves.toEqual(NOW);
      await expect(revokedAt(ACME_GUEST_ID)).resolves.toEqual(NOW);
    });

    it('cancels the upcoming bookings of the company and keeps the one in progress', async () => {
      await deactivateAcme();

      await expect(statusOf(ANA_UPCOMING)).resolves.toEqual({
        status: 'CANCELLED',
        version: 2,
        cancelledAt: NOW,
      });
      await expect(statusOf(BRUNO_UPCOMING)).resolves.toMatchObject({ status: 'CANCELLED' });
      await expect(statusOf(ANA_STARTED)).resolves.toMatchObject({
        status: 'CONFIRMED',
        version: 1,
      });
    });

    it('leaves the other company alone', async () => {
      await deactivateAcme();

      await expect(
        prisma.company.findUniqueOrThrow({ where: { id: BETA_ID } }),
      ).resolves.toMatchObject({
        isActive: true,
      });
      await expect(statusOf(BETA_UPCOMING)).resolves.toMatchObject({ status: 'CONFIRMED' });
      await expect(revokedAt(BETA_ORGANIZER_ID)).resolves.toBeNull();
    });

    it('changes nothing at all when a step fails halfway', async () => {
      const real = release();
      const failing: UpcomingBookingsReleaser = {
        async withdrawUpcomingOfCompany(companyId, now) {
          await real.withdrawUpcomingOfCompany(companyId, now);
          throw new Error('The last step failed.');
        },
        releaseUser: (userId, now) => real.releaseUser(userId, now),
      };

      await expect(deactivateAcme(failing)).rejects.toThrow('The last step failed.');

      await expect(
        prisma.company.findUniqueOrThrow({ where: { id: ACME_ID } }),
      ).resolves.toMatchObject({
        isActive: true,
      });
      await expect(
        prisma.user.count({ where: { companyId: ACME_ID, isActive: true } }),
      ).resolves.toBe(4);
      await expect(revokedAt(ACME_ORGANIZER_ID)).resolves.toBeNull();
      await expect(statusOf(ANA_UPCOMING)).resolves.toMatchObject({
        status: 'CONFIRMED',
        version: 1,
      });
    });
  });

  describe('deactivating a user', () => {
    it('cancels what they organize and takes them off the guest list of the rest', async () => {
      await context.run(ACME_ADMIN, () =>
        userHandler().execute(
          new DeactivateUserCommand({
            actor: acmeAdmin,
            companyId: ACME_ID,
            userId: ACME_GUEST_ID,
          }),
        ),
      );

      await expect(
        prisma.user.findUniqueOrThrow({ where: { id: ACME_GUEST_ID } }),
      ).resolves.toMatchObject({
        isActive: false,
      });
      await expect(revokedAt(ACME_GUEST_ID)).resolves.toEqual(NOW);
      await expect(statusOf(BRUNO_UPCOMING)).resolves.toMatchObject({ status: 'CANCELLED' });
      await expect(statusOf(ANA_UPCOMING)).resolves.toMatchObject({
        status: 'CONFIRMED',
        version: 2,
      });
      await expect(guestsOf(ANA_UPCOMING)).resolves.toEqual([]);
    });

    it('lets the building admin do the same from outside the company', async () => {
      await context.run(BUILDING_ADMIN, () =>
        userHandler().execute(
          new DeactivateUserCommand({
            actor: buildingAdmin,
            companyId: ACME_ID,
            userId: ACME_ORGANIZER_ID,
          }),
        ),
      );

      await expect(statusOf(ANA_UPCOMING)).resolves.toMatchObject({ status: 'CANCELLED' });
      await expect(statusOf(ANA_STARTED)).resolves.toMatchObject({ status: 'CONFIRMED' });
      await expect(revokedAt(ACME_GUEST_ID)).resolves.toBeNull();
    });
  });
});
