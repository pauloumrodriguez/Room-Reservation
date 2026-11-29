import type { PrismaClient } from '../../../src/generated/prisma/client';
import { PrismaRoomReader } from '../../../src/modules/booking/infrastructure/prisma-room-reader';
import { TenantContext } from '../../../src/shared/infrastructure/database/tenant-context';
import { TenantDatabase } from '../../../src/shared/infrastructure/database/tenant-database';
import { BETA_EMPLOYEE, CLOSED_ROOM_ID, MAIN_ROOM_ID, seedBuilding } from '../seed';
import { clearDatabase, connect } from '../test-database';

const UNKNOWN_ROOM_ID = '30000000-0000-4000-8000-000000000099';

describe('PrismaRoomReader', () => {
  let prisma: PrismaClient;
  let context: TenantContext;
  let rooms: PrismaRoomReader;

  beforeAll(async () => {
    prisma = connect();
    context = new TenantContext();
    rooms = new PrismaRoomReader(new TenantDatabase(prisma, context));
    await clearDatabase(prisma);
    await seedBuilding(prisma);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('returns what a booking needs to know about a room', async () => {
    const room = await context.run(BETA_EMPLOYEE, () => rooms.findById(MAIN_ROOM_ID));

    expect(room).toEqual({ id: MAIN_ROOM_ID, capacity: 8, isActive: true });
  });

  it('returns an inactive room as well', async () => {
    const room = await context.run(BETA_EMPLOYEE, () => rooms.findById(CLOSED_ROOM_ID));

    expect(room).toEqual({ id: CLOSED_ROOM_ID, capacity: 6, isActive: false });
  });

  it('returns undefined for an unknown room', async () => {
    const room = await context.run(BETA_EMPLOYEE, () => rooms.findById(UNKNOWN_ROOM_ID));

    expect(room).toBeUndefined();
  });
});
