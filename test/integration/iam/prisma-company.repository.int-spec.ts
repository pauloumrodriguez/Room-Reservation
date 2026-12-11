import type { PrismaClient } from '../../../src/generated/prisma/client';
import { Company } from '../../../src/modules/iam/domain/company';
import { CompanyNameAlreadyInUseError } from '../../../src/modules/iam/domain/errors/company-name-already-in-use.error';
import { PrismaCompanyRepository } from '../../../src/modules/iam/infrastructure/prisma-company.repository';
import {
  TenantContext,
  type Tenant,
} from '../../../src/shared/infrastructure/database/tenant-context';
import { TenantDatabase } from '../../../src/shared/infrastructure/database/tenant-database';
import { ACME_ADMIN, ACME_EMPLOYEE, ACME_ID, BETA_ID, BUILDING_ADMIN, seedBuilding } from '../seed';
import { clearDatabase, connect, connectAsApi } from '../test-database';
import { gate, sessionsWaitingForALock, waitUntil } from '../waiting';

const NEW_ID = '10000000-0000-4000-8000-000000000003';
const OTHER_NEW_ID = '10000000-0000-4000-8000-000000000004';
const NOW = new Date('2026-12-01T12:00:00Z');
const LATER = new Date('2026-12-01T13:00:00Z');

describe('PrismaCompanyRepository', () => {
  let prisma: PrismaClient;
  let api: PrismaClient;
  let context: TenantContext;
  let database: TenantDatabase;
  let companies: PrismaCompanyRepository;

  const as = <T>(tenant: Tenant, work: () => Promise<T>): Promise<T> => context.run(tenant, work);
  const newCompany = (id: string, name: string) => Company.create({ id, name, now: NOW });

  beforeAll(() => {
    prisma = connect();
    api = connectAsApi();
    context = new TenantContext();
    database = new TenantDatabase(api, context);
    companies = new PrismaCompanyRepository(database);
  });

  beforeEach(async () => {
    await clearDatabase(prisma);
    await seedBuilding(prisma);
  });

  afterAll(async () => {
    await api.$disconnect();
    await prisma.$disconnect();
  });

  it('stores a new company and reads it back', async () => {
    const company = newCompany(NEW_ID, 'Gamma Labs');

    await as(BUILDING_ADMIN, () => companies.add(company));

    const loaded = await as(BUILDING_ADMIN, () => companies.findById(NEW_ID));
    expect(loaded?.toState()).toEqual(company.toState());
  });

  it('refuses the name of an active company, ignoring case', async () => {
    await expect(
      as(BUILDING_ADMIN, () => companies.add(newCompany(NEW_ID, 'ACME'))),
    ).rejects.toBeInstanceOf(CompanyNameAlreadyInUseError);
  });

  it('lets a new company take the name of a deactivated one', async () => {
    const old = newCompany(NEW_ID, 'Gamma Labs');
    await as(BUILDING_ADMIN, () => companies.add(old));
    old.deactivate(LATER);
    await as(BUILDING_ADMIN, () => companies.save(old));

    await as(BUILDING_ADMIN, () => companies.add(newCompany(OTHER_NEW_ID, 'gamma labs')));

    await expect(
      prisma.company.count({ where: { name: { equals: 'gamma labs', mode: 'insensitive' } } }),
    ).resolves.toBe(2);
  });

  it('stores a deactivation', async () => {
    const acme = await as(BUILDING_ADMIN, () => companies.findById(ACME_ID));
    acme?.deactivate(LATER);

    await as(BUILDING_ADMIN, async () => {
      if (acme !== undefined) await companies.save(acme);
    });

    const row = await prisma.company.findUniqueOrThrow({ where: { id: ACME_ID } });
    expect(row).toMatchObject({ isActive: false, deactivatedAt: LATER, updatedAt: LATER });
  });

  it('does not find another company for a company user', async () => {
    await expect(as(ACME_EMPLOYEE, () => companies.findById(BETA_ID))).resolves.toBeUndefined();
  });

  it('is stopped by RLS when anyone but the BUILDING_ADMIN creates a company', async () => {
    await expect(
      as(ACME_ADMIN, () => companies.add(newCompany(NEW_ID, 'Gamma Labs'))),
    ).rejects.toThrow();
    await expect(prisma.company.count()).resolves.toBe(2);
  });

  describe('findByIdForShare', () => {
    it.each<[string, Tenant]>([
      ['the BUILDING_ADMIN', BUILDING_ADMIN],
      ['its own admin', ACME_ADMIN],
    ])('reads the company the transaction acts in for %s', async (_case, tenant) => {
      const acme = await as(tenant, () =>
        database.runInCompany(ACME_ID, () => companies.findByIdForShare(ACME_ID)),
      );

      expect(acme?.toState()).toMatchObject({ id: ACME_ID, name: 'Acme', isActive: true });
    });

    it('finds no company outside the one the transaction acts in', async () => {
      await expect(
        as(BUILDING_ADMIN, () =>
          database.runInCompany(ACME_ID, () => companies.findByIdForShare(BETA_ID)),
        ),
      ).resolves.toBeUndefined();
      await expect(
        as(BUILDING_ADMIN, () => database.run(() => companies.findByIdForShare(ACME_ID))),
      ).resolves.toBeUndefined();
    });

    it('holds nothing for an employee, who adds nobody', async () => {
      await expect(
        as(ACME_EMPLOYEE, () =>
          database.runInCompany(ACME_ID, () => companies.findByIdForShare(ACME_ID)),
        ),
      ).resolves.toBeUndefined();
    });

    it('holds the company until the transaction ends', async () => {
      const holdDone = gate();
      let held = false;

      const creation = as(BUILDING_ADMIN, () =>
        database.runInCompany(ACME_ID, async () => {
          await companies.findByIdForShare(ACME_ID);
          held = true;
          await holdDone.opened;
        }),
      );
      await waitUntil(() => held);

      const deactivation = (async () => {
        await prisma.company.update({
          where: { id: ACME_ID },
          data: { isActive: false, deactivatedAt: LATER },
        });
      })();
      await waitUntil(async () => (await sessionsWaitingForALock(prisma)) === 1);

      holdDone.open();
      await creation;
      await deactivation;
    });
  });
});
