import type { PrismaClient } from '../../../src/generated/prisma/client';
import { PrismaUserProfileReader } from '../../../src/modules/iam/infrastructure/prisma-user-profile-reader';
import { TenantContext } from '../../../src/shared/infrastructure/database/tenant-context';
import { TenantDatabase } from '../../../src/shared/infrastructure/database/tenant-database';
import {
  ACME_EMPLOYEE,
  ACME_ID,
  ACME_ORGANIZER_ID,
  BETA_ORGANIZER_ID,
  BUILDING_ADMIN,
  seedBuilding,
} from '../seed';
import { clearDatabase, connect, connectAsApi } from '../test-database';

describe('PrismaUserProfileReader', () => {
  let prisma: PrismaClient;
  let api: PrismaClient;
  let context: TenantContext;
  let profiles: PrismaUserProfileReader;

  beforeAll(async () => {
    prisma = connect();
    api = connectAsApi();
    context = new TenantContext();
    profiles = new PrismaUserProfileReader(new TenantDatabase(api, context));
    await clearDatabase(prisma);
    await seedBuilding(prisma);
  });

  afterAll(async () => {
    await api.$disconnect();
    await prisma.$disconnect();
  });

  it('reads a user of the caller company', async () => {
    const profile = await context.run(ACME_EMPLOYEE, () => profiles.findById(ACME_ORGANIZER_ID));

    expect(profile).toEqual({
      id: ACME_ORGANIZER_ID,
      name: 'Ana Acme',
      email: 'ana.acme@example.com',
      role: 'EMPLOYEE',
      companyId: ACME_ID,
    });
  });

  it('cannot see a user of another company', async () => {
    const profile = await context.run(ACME_EMPLOYEE, () => profiles.findById(BETA_ORGANIZER_ID));

    expect(profile).toBeUndefined();
  });

  it('lets the BUILDING_ADMIN see a user of any company', async () => {
    const profile = await context.run(BUILDING_ADMIN, () => profiles.findById(BETA_ORGANIZER_ID));

    expect(profile).toMatchObject({ id: BETA_ORGANIZER_ID });
  });
});
