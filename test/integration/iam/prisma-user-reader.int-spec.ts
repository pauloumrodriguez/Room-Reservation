import type { PrismaClient } from '../../../src/generated/prisma/client';
import { PrismaUserReader } from '../../../src/modules/iam/infrastructure/prisma-user-reader';
import {
  TenantContext,
  type Tenant,
} from '../../../src/shared/infrastructure/database/tenant-context';
import { TenantDatabase } from '../../../src/shared/infrastructure/database/tenant-database';
import {
  ACME_ADMIN,
  ACME_ADMIN_ID,
  ACME_EMPLOYEE,
  ACME_FORMER_EMPLOYEE_ID,
  ACME_GUEST_ID,
  ACME_ID,
  ACME_ORGANIZER_ID,
  ACME_OTHER_GUEST_ID,
  BETA_ID,
  BETA_ORGANIZER_ID,
  BUILDING_ADMIN,
  seedBuilding,
} from '../seed';
import { clearDatabase, connect, connectAsApi } from '../test-database';

describe('PrismaUserReader', () => {
  let prisma: PrismaClient;
  let api: PrismaClient;
  let context: TenantContext;
  let users: PrismaUserReader;

  const as = <T>(tenant: Tenant, work: () => Promise<T>): Promise<T> => context.run(tenant, work);
  const idsOf = (items: { id: string }[]) => items.map((item) => item.id);

  beforeAll(async () => {
    prisma = connect();
    api = connectAsApi();
    context = new TenantContext();
    users = new PrismaUserReader(new TenantDatabase(api, context));
    await clearDatabase(prisma);
    await seedBuilding(prisma);
  });

  afterAll(async () => {
    await api.$disconnect();
    await prisma.$disconnect();
  });

  it('reads a user in the shape of the API', async () => {
    await expect(as(ACME_ADMIN, () => users.findById(ACME_ID, ACME_GUEST_ID))).resolves.toEqual({
      id: ACME_GUEST_ID,
      name: 'Bruno Acme',
      email: 'bruno.acme@example.com',
      role: 'EMPLOYEE',
      companyId: ACME_ID,
      isActive: true,
    });
  });

  it('finds a user only inside the company it is asked about', async () => {
    await expect(
      as(BUILDING_ADMIN, () => users.findById(BETA_ID, ACME_GUEST_ID)),
    ).resolves.toBeUndefined();
  });

  it('lists the users of one company in creation order, one page at a time', async () => {
    const first = await as(BUILDING_ADMIN, () => users.list(ACME_ID, {}, { limit: 3 }));
    const second = await as(BUILDING_ADMIN, () =>
      users.list(ACME_ID, {}, { limit: 3, afterId: first.nextAfterId ?? undefined }),
    );

    expect(idsOf(first.items)).toEqual([ACME_ORGANIZER_ID, ACME_GUEST_ID, ACME_OTHER_GUEST_ID]);
    expect(idsOf(second.items)).toEqual([ACME_FORMER_EMPLOYEE_ID, ACME_ADMIN_ID]);
    expect(second.nextAfterId).toBeNull();
  });

  it('shows nothing of another company to a company user', async () => {
    const page = await as(ACME_EMPLOYEE, () => users.list(BETA_ID, {}, { limit: 20 }));

    expect(page.items).toEqual([]);
  });

  it('filters by active or deactivated', async () => {
    const inactive = await as(ACME_ADMIN, () =>
      users.list(ACME_ID, { isActive: false }, { limit: 20 }),
    );

    expect(idsOf(inactive.items)).toEqual([ACME_FORMER_EMPLOYEE_ID]);
  });

  it('searches part of the name or of the email, ignoring case', async () => {
    const byName = await as(ACME_ADMIN, () =>
      users.list(ACME_ID, { search: 'BRUNO' }, { limit: 20 }),
    );
    const byEmail = await as(ACME_ADMIN, () =>
      users.list(ACME_ID, { search: 'carla.acme@' }, { limit: 20 }),
    );

    expect(idsOf(byName.items)).toEqual([ACME_GUEST_ID]);
    expect(idsOf(byEmail.items)).toEqual([ACME_OTHER_GUEST_ID]);
  });

  it('treats % and _ in the search as plain text', async () => {
    const page = await as(ACME_ADMIN, () => users.list(ACME_ID, { search: '%' }, { limit: 20 }));

    expect(page.items).toEqual([]);
  });

  it('lists the users of another company to the building admin only', async () => {
    const page = await as(BUILDING_ADMIN, () => users.list(BETA_ID, {}, { limit: 20 }));

    expect(idsOf(page.items)).toEqual([BETA_ORGANIZER_ID]);
  });
});
