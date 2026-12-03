import type { PrismaClient } from '../../../src/generated/prisma/client';
import { CompanyOutOfReachError } from '../../../src/shared/infrastructure/database/company-out-of-reach.error';
import { MissingTenantContextError } from '../../../src/shared/infrastructure/database/missing-tenant-context.error';
import { TenantContext } from '../../../src/shared/infrastructure/database/tenant-context';
import { TenantDatabase } from '../../../src/shared/infrastructure/database/tenant-database';
import {
  ACME_ADMIN,
  ACME_EMPLOYEE,
  ACME_ID,
  BETA_ID,
  BUILDING_ADMIN,
  MAIN_ROOM_ID,
  seedBuilding,
} from '../seed';
import { clearDatabase, connect } from '../test-database';

interface SessionInfo {
  currentUser: string;
  companyId: string | null;
  role: string | null;
}

describe('TenantDatabase', () => {
  let prisma: PrismaClient;
  let context: TenantContext;
  let database: TenantDatabase;

  beforeAll(() => {
    // A single connection makes every transaction reuse the same session,
    // which is what lets the leak test below see a value that stuck to it.
    prisma = connect({ maxConnections: 1 });
    context = new TenantContext();
    database = new TenantDatabase(prisma, context);
  });

  beforeEach(async () => {
    await clearDatabase(prisma);
    await seedBuilding(prisma);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  const readSession = (client: Pick<PrismaClient, '$queryRaw'>): Promise<SessionInfo[]> =>
    client.$queryRaw<SessionInfo[]>`
      SELECT current_user AS "currentUser",
             app_company_id()::text AS "companyId",
             app_role() AS "role"`;

  it('runs the work as app_user with the tenant of the context', async () => {
    const session = await context.run(ACME_EMPLOYEE, () =>
      database.transaction((tx) => readSession(tx)),
    );

    expect(session).toEqual([{ currentUser: 'app_user', companyId: ACME_ID, role: 'EMPLOYEE' }]);
  });

  it('records no company for the BUILDING_ADMIN', async () => {
    const session = await context.run(BUILDING_ADMIN, () =>
      database.transaction((tx) => readSession(tx)),
    );

    expect(session).toEqual([{ currentUser: 'app_user', companyId: null, role: 'BUILDING_ADMIN' }]);
  });

  it('refuses to run without a tenant in the context', async () => {
    await expect(database.transaction((tx) => readSession(tx))).rejects.toBeInstanceOf(
      MissingTenantContextError,
    );
  });

  it('leaves nothing behind on the connection once the transaction ends', async () => {
    await context.run(ACME_EMPLOYEE, () => database.transaction((tx) => readSession(tx)));

    const session = await readSession(prisma);

    expect(session).toEqual([{ currentUser: 'postgres', companyId: null, role: null }]);
  });

  it('lets Row-Level Security hide the other companies', async () => {
    const companies = await context.run(ACME_EMPLOYEE, () =>
      database.transaction((tx) => tx.company.findMany({ select: { name: true } })),
    );

    expect(companies).toEqual([{ name: 'Acme' }]);
  });

  it('runs anonymous work as app_user with no tenant, even inside a tenant context', async () => {
    const session = await context.run(ACME_EMPLOYEE, () =>
      database.anonymousTransaction((tx) => readSession(tx)),
    );

    expect(session).toEqual([{ currentUser: 'app_user', companyId: null, role: null }]);
  });

  it('lets anonymous work see no company and no user', async () => {
    const rows = await database.anonymousTransaction(async (tx) => ({
      companies: await tx.company.count(),
      users: await tx.user.count(),
    }));

    expect(rows).toEqual({ companies: 0, users: 0 });
  });

  it('lets the BUILDING_ADMIN see every company', async () => {
    const companies = await context.run(BUILDING_ADMIN, () =>
      database.transaction((tx) =>
        tx.company.findMany({ select: { name: true }, orderBy: { name: 'asc' } }),
      ),
    );

    expect(companies).toEqual([{ name: 'Acme' }, { name: 'Beta' }]);
  });

  describe('runInCompany', () => {
    const renameAcme = (name: string) =>
      database.transaction((tx) => tx.company.update({ where: { id: ACME_ID }, data: { name } }));

    const acmeName = async () =>
      (await prisma.company.findUniqueOrThrow({ where: { id: ACME_ID } })).name;

    it('lets the BUILDING_ADMIN act inside the given company', async () => {
      const session = await context.run(BUILDING_ADMIN, () =>
        database.runInCompany(BETA_ID, () => database.transaction((tx) => readSession(tx))),
      );

      expect(session).toEqual([
        { currentUser: 'app_user', companyId: BETA_ID, role: 'BUILDING_ADMIN' },
      ]);
    });

    it('lets a company admin act inside their own company', async () => {
      const session = await context.run(ACME_ADMIN, () =>
        database.runInCompany(ACME_ID, () => database.transaction((tx) => readSession(tx))),
      );

      expect(session).toEqual([
        { currentUser: 'app_user', companyId: ACME_ID, role: 'COMPANY_ADMIN' },
      ]);
    });

    it('refuses to move anyone else into another company, before touching the database', async () => {
      const work = jest.fn(() => Promise.resolve());

      await expect(
        context.run(ACME_ADMIN, () => database.runInCompany(BETA_ID, work)),
      ).rejects.toBeInstanceOf(CompanyOutOfReachError);
      expect(work).not.toHaveBeenCalled();
    });

    it('keeps every write of the work when it succeeds', async () => {
      await context.run(BUILDING_ADMIN, () =>
        database.runInCompany(ACME_ID, async () => {
          await renameAcme('Acme One');
          await renameAcme('Acme Two');
        }),
      );

      await expect(acmeName()).resolves.toBe('Acme Two');
    });

    it('undoes every write of the work when it fails halfway', async () => {
      await expect(
        context.run(BUILDING_ADMIN, () =>
          database.runInCompany(ACME_ID, async () => {
            await renameAcme('Acme One');
            throw new Error('Something broke after the first write.');
          }),
        ),
      ).rejects.toThrow('Something broke');

      await expect(acmeName()).resolves.toBe('Acme');
    });
  });

  describe('run', () => {
    const renameMainRoom = (name: string) =>
      database.transaction((tx) => tx.room.update({ where: { id: MAIN_ROOM_ID }, data: { name } }));

    const mainRoomName = async () =>
      (await prisma.room.findUniqueOrThrow({ where: { id: MAIN_ROOM_ID } })).name;

    it('runs the work with the tenant of the context, in no other company', async () => {
      const session = await context.run(BUILDING_ADMIN, () =>
        database.run(() => database.transaction((tx) => readSession(tx))),
      );

      expect(session).toEqual([
        { currentUser: 'app_user', companyId: null, role: 'BUILDING_ADMIN' },
      ]);
    });

    it('keeps every write of the work when it succeeds', async () => {
      await context.run(BUILDING_ADMIN, () =>
        database.run(async () => {
          await renameMainRoom('Main One');
          await renameMainRoom('Main Two');
        }),
      );

      await expect(mainRoomName()).resolves.toBe('Main Two');
    });

    it('undoes every write of the work when it fails halfway', async () => {
      await expect(
        context.run(BUILDING_ADMIN, () =>
          database.run(async () => {
            await renameMainRoom('Main One');
            throw new Error('Something broke after the first write.');
          }),
        ),
      ).rejects.toThrow('Something broke');

      await expect(mainRoomName()).resolves.toBe('Main');
    });
  });
});
