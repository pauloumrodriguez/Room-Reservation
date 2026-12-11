import type { PrismaClient } from '../../../src/generated/prisma/client';
import { PrismaCompanyReader } from '../../../src/modules/iam/infrastructure/prisma-company-reader';
import {
  TenantContext,
  type Tenant,
} from '../../../src/shared/infrastructure/database/tenant-context';
import { TenantDatabase } from '../../../src/shared/infrastructure/database/tenant-database';
import { ACME_ADMIN, ACME_ID, BETA_ID, BUILDING_ADMIN, seedBuilding } from '../seed';
import { clearDatabase, connect, connectAsApi } from '../test-database';

const GAMMA_ID = '10000000-0000-4000-8000-000000000003';
const CREATED_AT = new Date('2026-11-30T12:00:00Z');

describe('PrismaCompanyReader', () => {
  let prisma: PrismaClient;
  let api: PrismaClient;
  let context: TenantContext;
  let companies: PrismaCompanyReader;

  const as = <T>(tenant: Tenant, work: () => Promise<T>): Promise<T> => context.run(tenant, work);
  const idsOf = (items: { id: string }[]) => items.map((item) => item.id);

  beforeAll(async () => {
    prisma = connect();
    api = connectAsApi();
    context = new TenantContext();
    companies = new PrismaCompanyReader(new TenantDatabase(api, context));
    await clearDatabase(prisma);
    await seedBuilding(prisma);
    await prisma.company.create({
      data: {
        id: GAMMA_ID,
        name: 'Gamma',
        isActive: false,
        deactivatedAt: new Date('2026-12-01T12:00:00Z'),
        createdAt: CREATED_AT,
      },
    });
  });

  afterAll(async () => {
    await api.$disconnect();
    await prisma.$disconnect();
  });

  it('reads a company in the shape of the API', async () => {
    await expect(as(BUILDING_ADMIN, () => companies.findById(GAMMA_ID))).resolves.toEqual({
      id: GAMMA_ID,
      name: 'Gamma',
      isActive: false,
      createdAt: CREATED_AT,
    });
  });

  it('does not show a company admin another company', async () => {
    await expect(as(ACME_ADMIN, () => companies.findById(BETA_ID))).resolves.toBeUndefined();
  });

  it('lists the companies in creation order, one page at a time', async () => {
    const first = await as(BUILDING_ADMIN, () => companies.list({}, { limit: 2 }));
    const second = await as(BUILDING_ADMIN, () =>
      companies.list({}, { limit: 2, afterId: first.nextAfterId ?? undefined }),
    );

    expect(idsOf(first.items)).toEqual([ACME_ID, BETA_ID]);
    expect(first.nextAfterId).toBe(BETA_ID);
    expect(idsOf(second.items)).toEqual([GAMMA_ID]);
    expect(second.nextAfterId).toBeNull();
  });

  it('filters by active or deactivated', async () => {
    const active = await as(BUILDING_ADMIN, () =>
      companies.list({ isActive: true }, { limit: 20 }),
    );
    const inactive = await as(BUILDING_ADMIN, () =>
      companies.list({ isActive: false }, { limit: 20 }),
    );

    expect(idsOf(active.items)).toEqual([ACME_ID, BETA_ID]);
    expect(idsOf(inactive.items)).toEqual([GAMMA_ID]);
  });
});
