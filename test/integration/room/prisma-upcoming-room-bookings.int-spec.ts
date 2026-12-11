import type { PrismaClient } from '../../../src/generated/prisma/client';
import { PrismaUpcomingRoomBookings } from '../../../src/modules/room/infrastructure/prisma-upcoming-room-bookings';
import { postgresErrorCode } from '../../../src/shared/infrastructure/database/postgres-error-code';
import { TenantContext } from '../../../src/shared/infrastructure/database/tenant-context';
import { TenantDatabase } from '../../../src/shared/infrastructure/database/tenant-database';
import { insertBookings } from '../booking-rows';
import {
  ACME_ADMIN,
  ACME_EMPLOYEE,
  ACME_GUEST_ID,
  ACME_ID,
  ACME_ORGANIZER_ID,
  ACME_OTHER_GUEST_ID,
  BETA_ID,
  BETA_ORGANIZER_ID,
  BUILDING_ADMIN,
  MAIN_ROOM_ID,
  SMALL_ROOM_ID,
  seedBuilding,
} from '../seed';
import { clearDatabase, connect, connectAsApi } from '../test-database';

// 10:00 in the building: the 09:30 booking has started, the later ones have not.
const NOW = new Date('2026-12-01T13:00:00Z');
const BETA_GUEST_ID = '20000000-0000-4000-8000-000000000021';

describe('PrismaUpcomingRoomBookings', () => {
  let prisma: PrismaClient;
  let api: PrismaClient;
  let context: TenantContext;
  let database: TenantDatabase;
  let bookings: PrismaUpcomingRoomBookings;

  beforeAll(async () => {
    prisma = connect();
    api = connectAsApi();
    context = new TenantContext();
    database = new TenantDatabase(api, context);
    bookings = new PrismaUpcomingRoomBookings(database);

    await clearDatabase(prisma);
    await seedBuilding(prisma);
    await prisma.user.create({
      data: {
        id: BETA_GUEST_ID,
        companyId: BETA_ID,
        name: 'Fabio Beta',
        email: 'fabio.beta@example.com',
        passwordHash: 'not-a-real-hash',
        role: 'EMPLOYEE',
      },
    });

    const acme = { companyId: ACME_ID, organizerId: ACME_ORGANIZER_ID };
    const twoAcmeGuests = [ACME_GUEST_ID, ACME_OTHER_GUEST_ID];

    await insertBookings(prisma, [
      // Already started: it no longer counts.
      {
        id: '40000000-0000-4000-8000-000000000001',
        ...acme,
        roomId: MAIN_ROOM_ID,
        start: '2026-12-01T12:30:00Z',
        end: '2026-12-01T13:30:00Z',
        guestIds: twoAcmeGuests,
      },
      // 3 participants.
      {
        id: '40000000-0000-4000-8000-000000000002',
        ...acme,
        roomId: MAIN_ROOM_ID,
        start: '2026-12-01T14:00:00Z',
        end: '2026-12-01T15:00:00Z',
        guestIds: twoAcmeGuests,
      },
      // 2 participants, from another company.
      {
        id: '40000000-0000-4000-8000-000000000003',
        companyId: BETA_ID,
        organizerId: BETA_ORGANIZER_ID,
        roomId: MAIN_ROOM_ID,
        start: '2026-12-01T16:00:00Z',
        end: '2026-12-01T17:00:00Z',
        guestIds: [BETA_GUEST_ID],
      },
      // Cancelled: it no longer counts.
      {
        id: '40000000-0000-4000-8000-000000000004',
        ...acme,
        roomId: MAIN_ROOM_ID,
        start: '2026-12-01T18:00:00Z',
        end: '2026-12-01T19:00:00Z',
        cancelled: true,
        guestIds: twoAcmeGuests,
      },
      // Another room.
      {
        id: '40000000-0000-4000-8000-000000000005',
        ...acme,
        roomId: SMALL_ROOM_ID,
        start: '2026-12-01T14:00:00Z',
        end: '2026-12-01T15:00:00Z',
        guestIds: twoAcmeGuests,
      },
    ]);
  });

  afterAll(async () => {
    await api.$disconnect();
    await prisma.$disconnect();
  });

  const asBuildingAdmin = <T>(work: () => Promise<T>) => context.run(BUILDING_ADMIN, work);

  it('counts the future confirmed bookings of the room, of every company', async () => {
    await expect(asBuildingAdmin(() => bookings.countUpcoming(MAIN_ROOM_ID, NOW))).resolves.toBe(2);
  });

  it('counts them although the building admin cannot read any booking itself', async () => {
    const visible = await asBuildingAdmin(() => database.transaction((tx) => tx.booking.count()));

    expect(visible).toBe(0);
  });

  it('counts nothing once every booking of the room has started', async () => {
    await expect(
      asBuildingAdmin(() => bookings.countUpcoming(MAIN_ROOM_ID, new Date('2026-12-01T20:00:00Z'))),
    ).resolves.toBe(0);
  });

  it('counts the future bookings with more participants than a capacity', async () => {
    await expect(
      asBuildingAdmin(() => bookings.countOverCapacity(MAIN_ROOM_ID, 2, NOW)),
    ).resolves.toBe(1);
  });

  it('counts the organizer and the guests of every company as participants', async () => {
    await expect(
      asBuildingAdmin(() => bookings.countOverCapacity(MAIN_ROOM_ID, 1, NOW)),
    ).resolves.toBe(2);
  });

  it('counts nothing when every future booking fits', async () => {
    await expect(
      asBuildingAdmin(() => bookings.countOverCapacity(MAIN_ROOM_ID, 3, NOW)),
    ).resolves.toBe(0);
  });

  // The count covers every company, and only the commands of a room need it.
  it.each([
    ['a company admin', ACME_ADMIN],
    ['an employee', ACME_EMPLOYEE],
  ])('refuses the count over a capacity to %s', async (_who, tenant) => {
    const refusal = await context
      .run(tenant, () => bookings.countOverCapacity(MAIN_ROOM_ID, 1, NOW))
      .catch((error: unknown) => error);

    expect(postgresErrorCode(refusal)).toBe('42501');
  });
});
