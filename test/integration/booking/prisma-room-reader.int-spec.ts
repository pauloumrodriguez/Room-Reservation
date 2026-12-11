import type { PrismaClient } from '../../../src/generated/prisma/client';
import { PrismaRoomReader } from '../../../src/modules/booking/infrastructure/prisma-room-reader';
import { PrismaRoomRepository } from '../../../src/modules/room/infrastructure/prisma-room.repository';
import {
  type Tenant,
  TenantContext,
} from '../../../src/shared/infrastructure/database/tenant-context';
import { TenantDatabase } from '../../../src/shared/infrastructure/database/tenant-database';
import {
  ACME_EMPLOYEE,
  BETA_EMPLOYEE,
  BUILDING_ADMIN,
  CLOSED_ROOM_ID,
  MAIN_ROOM_ID,
  seedBuilding,
} from '../seed';
import { clearDatabase, connect, connectAsApi } from '../test-database';
import { gate, sessionsWaitingForALock, waitUntil } from '../waiting';

const NOW = new Date('2026-12-01T12:00:00Z');
const UNKNOWN_ROOM_ID = '30000000-0000-4000-8000-000000000099';

describe('PrismaRoomReader', () => {
  let prisma: PrismaClient;
  let api: PrismaClient;
  let context: TenantContext;
  let database: TenantDatabase;
  let rooms: PrismaRoomReader;
  let roomRepository: PrismaRoomRepository;

  beforeAll(() => {
    prisma = connect();
    api = connectAsApi();
    context = new TenantContext();
    database = new TenantDatabase(api, context);
    rooms = new PrismaRoomReader(database);
    roomRepository = new PrismaRoomRepository(database);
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

  it('returns what a booking needs to know about a room', async () => {
    const room = await inTransactionOf(BETA_EMPLOYEE, () => rooms.lockForBooking(MAIN_ROOM_ID));

    expect(room).toEqual({ id: MAIN_ROOM_ID, capacity: 8, isActive: true });
  });

  it('returns an inactive room as well', async () => {
    const room = await inTransactionOf(BETA_EMPLOYEE, () => rooms.lockForBooking(CLOSED_ROOM_ID));

    expect(room).toEqual({ id: CLOSED_ROOM_ID, capacity: 6, isActive: false });
  });

  it('returns undefined for an unknown room', async () => {
    const room = await inTransactionOf(BETA_EMPLOYEE, () => rooms.lockForBooking(UNKNOWN_ROOM_ID));

    expect(room).toBeUndefined();
  });

  it('makes a change to the room wait until the booking transaction ends', async () => {
    const events: string[] = [];
    const bookingDone = gate();

    const booking = inTransactionOf(ACME_EMPLOYEE, async () => {
      await rooms.lockForBooking(MAIN_ROOM_ID);
      events.push('booking locked the room');
      await bookingDone.opened;
      events.push('booking ended');
    });
    await waitUntil(() => events.includes('booking locked the room'));

    const change = inTransactionOf(BUILDING_ADMIN, async () => {
      await roomRepository.findByIdForUpdate(MAIN_ROOM_ID);
      events.push('change locked the room');
    });
    await waitUntil(async () => (await sessionsWaitingForALock(prisma)) === 1);

    expect(events).toEqual(['booking locked the room']);

    bookingDone.open();
    await Promise.all([booking, change]);

    expect(events).toEqual(['booking locked the room', 'booking ended', 'change locked the room']);
  });

  it('reads the room as a change in progress leaves it', async () => {
    const changeDone = gate();
    let changeSaved = false;

    const change = inTransactionOf(BUILDING_ADMIN, async () => {
      const room = await roomRepository.findByIdForUpdate(MAIN_ROOM_ID);
      room?.deactivate(0, NOW);
      if (room !== undefined) {
        await roomRepository.save(room);
      }
      changeSaved = true;
      await changeDone.opened;
    });
    await waitUntil(() => changeSaved);

    const reading = inTransactionOf(ACME_EMPLOYEE, () => rooms.lockForBooking(MAIN_ROOM_ID));
    await waitUntil(async () => (await sessionsWaitingForALock(prisma)) === 1);

    changeDone.open();
    await change;

    await expect(reading).resolves.toEqual({ id: MAIN_ROOM_ID, capacity: 8, isActive: false });
  });

  it('lets two bookings of the same room lock it at the same time', async () => {
    const events: string[] = [];
    const firstDone = gate();

    const first = inTransactionOf(ACME_EMPLOYEE, async () => {
      await rooms.lockForBooking(MAIN_ROOM_ID);
      events.push('first locked the room');
      await firstDone.opened;
    });
    await waitUntil(() => events.includes('first locked the room'));

    await inTransactionOf(BETA_EMPLOYEE, async () => {
      await rooms.lockForBooking(MAIN_ROOM_ID);
      events.push('second locked the room');
    });

    expect(events).toEqual(['first locked the room', 'second locked the room']);

    firstDone.open();
    await first;
  });
});
