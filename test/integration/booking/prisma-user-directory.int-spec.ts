import type { PrismaClient } from '../../../src/generated/prisma/client';
import { PrismaUserDirectory } from '../../../src/modules/booking/infrastructure/prisma-user-directory';
import {
  TenantContext,
  type Tenant,
} from '../../../src/shared/infrastructure/database/tenant-context';
import { TenantDatabase } from '../../../src/shared/infrastructure/database/tenant-database';
import {
  ACME_EMPLOYEE,
  ACME_FORMER_EMPLOYEE_ID,
  ACME_GUEST_ID,
  ACME_ID,
  BETA_ORGANIZER_ID,
  BUILDING_ADMIN,
  BUILDING_ADMIN_ID,
  seedBuilding,
} from '../seed';
import { clearDatabase, connect, connectAsApi } from '../test-database';
import { gate, sessionsWaitingForALock, waitUntil } from '../waiting';

const UNKNOWN_USER_ID = '20000000-0000-4000-8000-000000000099';

describe('PrismaUserDirectory', () => {
  let prisma: PrismaClient;
  let api: PrismaClient;
  let context: TenantContext;
  let database: TenantDatabase;
  let users: PrismaUserDirectory;

  beforeAll(() => {
    prisma = connect();
    api = connectAsApi();
    context = new TenantContext();
    database = new TenantDatabase(api, context);
    users = new PrismaUserDirectory(database);
  });

  beforeEach(async () => {
    await clearDatabase(prisma);
    await seedBuilding(prisma);
  });

  afterAll(async () => {
    await api.$disconnect();
    await prisma.$disconnect();
  });

  // The users are locked by the command that books them, inside its unit of work.
  const lockAs = (tenant: Tenant, userIds: string[]) =>
    context.run(tenant, () => database.run(() => users.lockForBooking(userIds)));

  it('returns the users it finds, active or not', async () => {
    const found = await lockAs(ACME_EMPLOYEE, [
      ACME_FORMER_EMPLOYEE_ID,
      ACME_GUEST_ID,
      UNKNOWN_USER_ID,
    ]);

    expect(found).toEqual(
      expect.arrayContaining([
        { id: ACME_GUEST_ID, companyId: ACME_ID, isActive: true },
        { id: ACME_FORMER_EMPLOYEE_ID, companyId: ACME_ID, isActive: false },
      ]),
    );
    expect(found).toHaveLength(2);
  });

  it('does not return people from another company', async () => {
    const found = await lockAs(ACME_EMPLOYEE, [BETA_ORGANIZER_ID]);

    expect(found).toEqual([]);
  });

  it('does not return the building admin, who belongs to no company', async () => {
    const found = await lockAs(BUILDING_ADMIN, [BUILDING_ADMIN_ID]);

    expect(found).toEqual([]);
  });

  it('holds the users it returns until the transaction ends', async () => {
    const lockDone = gate();
    let locked = false;

    const booking = context.run(ACME_EMPLOYEE, () =>
      database.run(async () => {
        await users.lockForBooking([ACME_GUEST_ID]);
        locked = true;
        await lockDone.opened;
      }),
    );
    await waitUntil(() => locked);

    const deactivation = (async () => {
      await prisma.user.update({
        where: { id: ACME_GUEST_ID },
        data: { isActive: false, deactivatedAt: new Date('2030-06-01T12:00:00Z') },
      });
    })();
    await waitUntil(async () => (await sessionsWaitingForALock(prisma)) === 1);

    lockDone.open();
    await booking;
    await deactivation;
  });
});
