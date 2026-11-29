import type { PrismaClient } from '../../../src/generated/prisma/client';
import { PrismaUserDirectory } from '../../../src/modules/booking/infrastructure/prisma-user-directory';
import { TenantContext } from '../../../src/shared/infrastructure/database/tenant-context';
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
import { clearDatabase, connect } from '../test-database';

const UNKNOWN_USER_ID = '20000000-0000-4000-8000-000000000099';

describe('PrismaUserDirectory', () => {
  let prisma: PrismaClient;
  let context: TenantContext;
  let users: PrismaUserDirectory;

  beforeAll(async () => {
    prisma = connect();
    context = new TenantContext();
    users = new PrismaUserDirectory(new TenantDatabase(prisma, context));
    await clearDatabase(prisma);
    await seedBuilding(prisma);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('returns the users it finds, active or not', async () => {
    const found = await context.run(ACME_EMPLOYEE, () =>
      users.findByIds([ACME_FORMER_EMPLOYEE_ID, ACME_GUEST_ID, UNKNOWN_USER_ID]),
    );

    expect(found).toEqual(
      expect.arrayContaining([
        { id: ACME_GUEST_ID, companyId: ACME_ID, isActive: true },
        { id: ACME_FORMER_EMPLOYEE_ID, companyId: ACME_ID, isActive: false },
      ]),
    );
    expect(found).toHaveLength(2);
  });

  it('does not return people from another company', async () => {
    const found = await context.run(ACME_EMPLOYEE, () => users.findByIds([BETA_ORGANIZER_ID]));

    expect(found).toEqual([]);
  });

  it('does not return the building admin, who belongs to no company', async () => {
    const found = await context.run(BUILDING_ADMIN, () => users.findByIds([BUILDING_ADMIN_ID]));

    expect(found).toEqual([]);
  });
});
