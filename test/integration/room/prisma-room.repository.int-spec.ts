import type { PrismaClient } from '../../../src/generated/prisma/client';
import { RoomNameAlreadyInUseError } from '../../../src/modules/room/domain/errors/room-name-already-in-use.error';
import { Room } from '../../../src/modules/room/domain/room';
import { PrismaRoomRepository } from '../../../src/modules/room/infrastructure/prisma-room.repository';
import { TenantContext } from '../../../src/shared/infrastructure/database/tenant-context';
import { TenantDatabase } from '../../../src/shared/infrastructure/database/tenant-database';
import { ACME_ADMIN, BUILDING_ADMIN, MAIN_ROOM_ID, seedBuilding } from '../seed';
import { clearDatabase, connect } from '../test-database';

const NOW = new Date('2026-12-01T12:00:00Z');
const NEW_ROOM_ID = '30000000-0000-4000-8000-000000000011';
const UNKNOWN_ROOM_ID = '30000000-0000-4000-8000-000000000099';

describe('PrismaRoomRepository', () => {
  let prisma: PrismaClient;
  let context: TenantContext;
  let database: TenantDatabase;
  let rooms: PrismaRoomRepository;

  beforeAll(() => {
    prisma = connect();
    context = new TenantContext();
    database = new TenantDatabase(prisma, context);
    rooms = new PrismaRoomRepository(database);
  });

  beforeEach(async () => {
    await clearDatabase(prisma);
    await seedBuilding(prisma);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  const asBuildingAdmin = <T>(work: () => Promise<T>) =>
    context.run(BUILDING_ADMIN, () => database.run(work));

  const newRoom = (name: string) => Room.create({ id: NEW_ROOM_ID, name, capacity: 10, now: NOW });

  const mainRoom = async () => {
    const room = await asBuildingAdmin(() => rooms.findByIdForUpdate(MAIN_ROOM_ID));

    if (room === undefined) {
      throw new Error('The seed has no main room.');
    }

    return room;
  };

  it('adds a room that reads back the same', async () => {
    const room = newRoom('Ipe Room');

    await asBuildingAdmin(() => rooms.add(room));

    const stored = await asBuildingAdmin(() => rooms.findByIdForUpdate(NEW_ROOM_ID));
    expect(stored?.toState()).toEqual(room.toState());
  });

  it('refuses the name of another room, ignoring case', async () => {
    await expect(asBuildingAdmin(() => rooms.add(newRoom('MAIN')))).rejects.toBeInstanceOf(
      RoomNameAlreadyInUseError,
    );
  });

  it('refuses the name of an inactive room', async () => {
    await expect(asBuildingAdmin(() => rooms.add(newRoom('closed')))).rejects.toBeInstanceOf(
      RoomNameAlreadyInUseError,
    );
  });

  it('saves the name, the capacity and the active flag', async () => {
    const room = await mainRoom();
    room.rename('Main Hall', NOW);
    room.changeCapacity(12, 0, NOW);
    room.deactivate(0, NOW);

    await asBuildingAdmin(() => rooms.save(room));

    expect((await mainRoom()).toState()).toEqual(room.toState());
  });

  it('lets a room change only the case of its own name', async () => {
    const room = await mainRoom();
    room.rename('MAIN', NOW);

    await asBuildingAdmin(() => rooms.save(room));

    expect((await mainRoom()).toState().name).toBe('MAIN');
  });

  it('refuses to rename a room to the name of another one', async () => {
    const room = await mainRoom();
    room.rename('small', NOW);

    await expect(asBuildingAdmin(() => rooms.save(room))).rejects.toBeInstanceOf(
      RoomNameAlreadyInUseError,
    );
  });

  it('returns undefined for an unknown room', async () => {
    await expect(
      asBuildingAdmin(() => rooms.findByIdForUpdate(UNKNOWN_ROOM_ID)),
    ).resolves.toBeUndefined();
  });

  it('lets Row-Level Security refuse a room added by anyone but the building admin', async () => {
    await expect(
      context.run(ACME_ADMIN, () => database.run(() => rooms.add(newRoom('Ipe Room')))),
    ).rejects.toThrow();
    expect(await prisma.room.count({ where: { id: NEW_ROOM_ID } })).toBe(0);
  });

  it('makes a second change to the same room wait until the first one ends', async () => {
    const events: string[] = [];
    let endFirst: (() => void) | undefined;
    const firstMayEnd = new Promise<void>((resolve) => {
      endFirst = resolve;
    });

    const first = asBuildingAdmin(async () => {
      await rooms.findByIdForUpdate(MAIN_ROOM_ID);
      events.push('first locked the room');
      await firstMayEnd;
      events.push('first ended');
    });
    await waitUntil(() => events.includes('first locked the room'));

    const second = asBuildingAdmin(async () => {
      await rooms.findByIdForUpdate(MAIN_ROOM_ID);
      events.push('second locked the room');
    });
    await waitUntil(async () => (await sessionsWaitingForALock(prisma)) === 1);

    expect(events).toEqual(['first locked the room']);

    endFirst?.();
    await Promise.all([first, second]);

    expect(events).toEqual(['first locked the room', 'first ended', 'second locked the room']);
  });
});

async function sessionsWaitingForALock(prisma: PrismaClient): Promise<number> {
  const rows = await prisma.$queryRaw<{ waiting: number }[]>`
    SELECT count(*)::integer AS "waiting"
    FROM pg_stat_activity
    WHERE datname = current_database() AND wait_event_type = 'Lock'`;

  return rows[0]?.waiting ?? 0;
}

async function waitUntil(condition: () => boolean | Promise<boolean>): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (await condition()) {
      return;
    }

    await new Promise((resolve) => setTimeout(resolve, 20));
  }

  throw new Error('The condition never became true.');
}
