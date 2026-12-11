import type { PrismaClient } from '../../../src/generated/prisma/client';
import { TenantContext } from '../../../src/shared/infrastructure/database/tenant-context';
import { TenantDatabase } from '../../../src/shared/infrastructure/database/tenant-database';
import { BUILDING_ADMIN, seedBuilding } from '../seed';
import { clearDatabase, connect, connectAsApi } from '../test-database';

const NOON_UTC = new Date('2030-06-03T12:00:00Z');
const NOON_UTC_EPOCH = 1906718400;
const NEW_ROOM_ID = '30000000-0000-4000-8000-000000000042';

// The API must behave the same whatever the settings of the database it is given, so
// every connection of its pool is born with its own session settings, fixed in the code.
// The driver sends and reads instants without an offset: they are only right while
// the session is in UTC.
describe('Database session of the API', () => {
  let prisma: PrismaClient;
  let api: PrismaClient;
  let context: TenantContext;
  let database: TenantDatabase;

  beforeAll(async () => {
    prisma = connect();
    api = connectAsApi();
    context = new TenantContext();
    database = new TenantDatabase(api, context);

    await clearDatabase(prisma);
    await seedBuilding(prisma);
  });

  afterAll(async () => {
    await api.$disconnect();
    await prisma.$disconnect();
  });

  it('finds the test database in another time zone, on purpose', async () => {
    const settings = await prisma.$queryRaw<{ settings: string[] }[]>`
      SELECT s.setconfig AS "settings"
      FROM pg_db_role_setting s
      JOIN pg_database d ON d.oid = s.setdatabase
      WHERE d.datname = current_database() AND s.setrole = 0`;

    expect(settings).toEqual([{ settings: ['TimeZone=America/Sao_Paulo'] }]);
  });

  it.each([
    ['TimeZone', 'UTC'],
    ['lock_timeout', '3s'],
    ['statement_timeout', '5s'],
    ['idle_in_transaction_session_timeout', '15s'],
  ])('is born with %s set to %s', async (setting, value) => {
    const rows = await api.$queryRaw<{ value: string }[]>`
      SELECT current_setting(${setting}) AS "value"`;

    expect(rows).toEqual([{ value }]);
  });

  it('gives the database the instant it was given', async () => {
    const rows = await api.$queryRaw<{ epoch: number }[]>`
      SELECT extract(epoch FROM ${NOON_UTC}::timestamptz)::integer AS "epoch"`;

    expect(rows).toEqual([{ epoch: NOON_UTC_EPOCH }]);
  });

  it('reads the instant the database holds', async () => {
    const rows = await api.$queryRaw<{ instant: Date }[]>`
      SELECT to_timestamp(${NOON_UTC_EPOCH}) AS "instant"`;

    expect(rows).toEqual([{ instant: NOON_UTC }]);
  });

  it('stores a row at the instant the code meant, checked in plain SQL', async () => {
    await context.run(BUILDING_ADMIN, () =>
      database.run(() =>
        database.transaction((tx) =>
          tx.room.create({
            data: {
              id: NEW_ROOM_ID,
              name: 'Noon',
              capacity: 4,
              createdAt: NOON_UTC,
              updatedAt: NOON_UTC,
            },
          }),
        ),
      ),
    );

    const rows = await prisma.$queryRaw<{ epoch: number }[]>`
      SELECT extract(epoch FROM created_at)::integer AS "epoch"
      FROM rooms WHERE id = ${NEW_ROOM_ID}::uuid`;

    expect(rows).toEqual([{ epoch: NOON_UTC_EPOCH }]);
  });
});
