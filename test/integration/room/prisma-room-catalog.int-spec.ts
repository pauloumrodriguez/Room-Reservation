import type { PrismaClient } from '../../../src/generated/prisma/client';
import { PrismaRoomCatalog } from '../../../src/modules/room/infrastructure/prisma-room-catalog';
import { TenantContext } from '../../../src/shared/infrastructure/database/tenant-context';
import { TenantDatabase } from '../../../src/shared/infrastructure/database/tenant-database';
import { BETA_EMPLOYEE, CLOSED_ROOM_ID, MAIN_ROOM_ID, seedBuilding, SMALL_ROOM_ID } from '../seed';
import { clearDatabase, connect, connectAsApi } from '../test-database';

const UNKNOWN_ROOM_ID = '30000000-0000-4000-8000-000000000099';

const MAIN = { id: MAIN_ROOM_ID, name: 'Main', capacity: 8, isActive: true };
const SMALL = { id: SMALL_ROOM_ID, name: 'Small', capacity: 4, isActive: true };
const CLOSED = { id: CLOSED_ROOM_ID, name: 'Closed', capacity: 6, isActive: false };

describe('PrismaRoomCatalog', () => {
  let prisma: PrismaClient;
  let api: PrismaClient;
  let context: TenantContext;
  let catalog: PrismaRoomCatalog;

  beforeAll(async () => {
    prisma = connect();
    api = connectAsApi();
    context = new TenantContext();
    catalog = new PrismaRoomCatalog(new TenantDatabase(api, context));
    await clearDatabase(prisma);
    await seedBuilding(prisma);
  });

  afterAll(async () => {
    await api.$disconnect();
    await prisma.$disconnect();
  });

  // Rooms belong to no company: an employee of any company reads all of them.
  const asEmployee = <T>(work: () => Promise<T>) => context.run(BETA_EMPLOYEE, work);

  it('lists the active rooms by name', async () => {
    await expect(asEmployee(() => catalog.list({ includeInactive: false }))).resolves.toEqual([
      MAIN,
      SMALL,
    ]);
  });

  it('lists the inactive rooms too when asked', async () => {
    await expect(asEmployee(() => catalog.list({ includeInactive: true }))).resolves.toEqual([
      CLOSED,
      MAIN,
      SMALL,
    ]);
  });

  it('keeps only the rooms that hold at least the minimum capacity', async () => {
    await expect(
      asEmployee(() => catalog.list({ minCapacity: 6, includeInactive: false })),
    ).resolves.toEqual([MAIN]);
    await expect(
      asEmployee(() => catalog.list({ minCapacity: 6, includeInactive: true })),
    ).resolves.toEqual([CLOSED, MAIN]);
  });

  it('finds a room by id, inactive or not', async () => {
    await expect(asEmployee(() => catalog.findById(MAIN_ROOM_ID))).resolves.toEqual(MAIN);
    await expect(asEmployee(() => catalog.findById(CLOSED_ROOM_ID))).resolves.toEqual(CLOSED);
  });

  it('returns undefined for an unknown room', async () => {
    await expect(asEmployee(() => catalog.findById(UNKNOWN_ROOM_ID))).resolves.toBeUndefined();
  });
});
