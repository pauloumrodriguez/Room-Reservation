import type { Prisma, PrismaClient } from '../../../src/generated/prisma/client';
import { CompanyOutOfReachError } from '../../../src/shared/infrastructure/database/company-out-of-reach.error';
import { InactiveActorError } from '../../../src/shared/infrastructure/database/inactive-actor.error';
import { MissingTenantContextError } from '../../../src/shared/infrastructure/database/missing-tenant-context.error';
import { postgresErrorCode } from '../../../src/shared/infrastructure/database/postgres-error-code';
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
  ACME_ID,
  ACME_ORGANIZER_ID,
  BETA_ID,
  BETA_ORGANIZER_ID,
  BUILDING_ADMIN,
  BUILDING_ADMIN_ID,
  MAIN_ROOM_ID,
  seedBuilding,
} from '../seed';
import { clearDatabase, connect, connectAsApi } from '../test-database';
import { gate, sessionsWaitingForALock, waitUntil } from '../waiting';

const UNKNOWN_USER_ID = '20000000-0000-4000-8000-000000000099';
const DEACTIVATED_AT = new Date('2030-06-01T12:00:00Z');
const PERMISSION_DENIED = '42501';

interface SessionInfo {
  currentUser: string;
  userId: string | null;
  companyId: string | null;
  role: string | null;
}

describe('TenantDatabase', () => {
  let prisma: PrismaClient;
  let api: PrismaClient;
  let context: TenantContext;
  let database: TenantDatabase;

  beforeAll(() => {
    prisma = connect();
    // A single connection makes every transaction reuse the same session,
    // which is what lets the leak test below see a value that stuck to it.
    api = connectAsApi({ maxConnections: 1 });
    context = new TenantContext();
    database = new TenantDatabase(api, context);
  });

  beforeEach(async () => {
    await clearDatabase(prisma);
    await seedBuilding(prisma);
  });

  afterAll(async () => {
    await api.$disconnect();
    await prisma.$disconnect();
  });

  const readSession = (client: Pick<PrismaClient, '$queryRaw'>): Promise<SessionInfo[]> =>
    client.$queryRaw<SessionInfo[]>`
      SELECT current_user AS "currentUser",
             app_user_id()::text AS "userId",
             app_company_id()::text AS "companyId",
             app_role() AS "role"`;

  it('runs the work as app_user with the tenant of the context', async () => {
    const session = await context.run(ACME_EMPLOYEE, () =>
      database.transaction((tx) => readSession(tx)),
    );

    expect(session).toEqual([
      { currentUser: 'app_user', userId: ACME_ORGANIZER_ID, companyId: ACME_ID, role: 'EMPLOYEE' },
    ]);
  });

  it('records no company for the BUILDING_ADMIN', async () => {
    const session = await context.run(BUILDING_ADMIN, () =>
      database.transaction((tx) => readSession(tx)),
    );

    expect(session).toEqual([
      {
        currentUser: 'app_user',
        userId: BUILDING_ADMIN_ID,
        companyId: null,
        role: 'BUILDING_ADMIN',
      },
    ]);
  });

  it('refuses to run without a tenant in the context', async () => {
    await expect(database.transaction((tx) => readSession(tx))).rejects.toBeInstanceOf(
      MissingTenantContextError,
    );
  });

  it('leaves nothing behind on the connection once the transaction ends', async () => {
    await context.run(ACME_EMPLOYEE, () => database.transaction((tx) => readSession(tx)));

    const session = await readSession(api);

    expect(session).toEqual([
      { currentUser: 'app_api', userId: null, companyId: null, role: null },
    ]);
  });

  it('lets Row-Level Security hide the other companies', async () => {
    const companies = await context.run(ACME_EMPLOYEE, () =>
      database.transaction((tx) => tx.company.findMany({ select: { name: true } })),
    );

    expect(companies).toEqual([{ name: 'Acme' }]);
  });

  it('runs anonymous work as app_auth with no tenant, even inside a tenant context', async () => {
    const session = await context.run(ACME_EMPLOYEE, () =>
      database.anonymousTransaction((tx) => readSession(tx)),
    );

    expect(session).toEqual([
      { currentUser: 'app_auth', userId: null, companyId: null, role: null },
    ]);
  });

  it.each<[string, (tx: Prisma.TransactionClient) => Promise<unknown>]>([
    ['companies', (tx) => tx.company.count()],
    ['users', (tx) => tx.user.count()],
  ])('keeps anonymous work away from %s', async (_table, read) => {
    const refusal = await database.anonymousTransaction(read).catch((error: unknown) => error);

    expect(postgresErrorCode(refusal)).toBe(PERMISSION_DENIED);
  });

  it('lets the BUILDING_ADMIN see every company', async () => {
    const companies = await context.run(BUILDING_ADMIN, () =>
      database.transaction((tx) =>
        tx.company.findMany({ select: { name: true }, orderBy: { name: 'asc' } }),
      ),
    );

    expect(companies).toEqual([{ name: 'Acme' }, { name: 'Beta' }]);
  });

  describe('the caller', () => {
    // Async functions, so the update starts when called: a Prisma query waits for an await.
    const deactivateUser = async (id: string): Promise<void> => {
      await prisma.user.update({
        where: { id },
        data: { isActive: false, deactivatedAt: DEACTIVATED_AT },
      });
    };

    const deactivateCompany = async (id: string): Promise<void> => {
      await prisma.company.update({
        where: { id },
        data: { isActive: false, deactivatedAt: DEACTIVATED_AT },
      });
    };

    const transactionOf = (tenant: Tenant) =>
      context.run(tenant, () => database.transaction((tx) => readSession(tx)));

    it('refuses a caller deactivated after the access token was issued, before the work runs', async () => {
      await deactivateUser(ACME_ORGANIZER_ID);
      const work = jest.fn(() => Promise.resolve());

      await expect(
        context.run(ACME_EMPLOYEE, () => database.transaction(work)),
      ).rejects.toBeInstanceOf(InactiveActorError);
      expect(work).not.toHaveBeenCalled();
    });

    it('refuses a caller whose company was deactivated', async () => {
      await deactivateCompany(ACME_ID);

      await expect(transactionOf(ACME_EMPLOYEE)).rejects.toBeInstanceOf(InactiveActorError);
    });

    it('refuses a deactivated BUILDING_ADMIN, inside a company too', async () => {
      await deactivateUser(BUILDING_ADMIN_ID);

      await expect(
        context.run(BUILDING_ADMIN, () =>
          database.runInCompany(ACME_ID, () => database.transaction((tx) => readSession(tx))),
        ),
      ).rejects.toBeInstanceOf(InactiveActorError);
    });

    it.each<[string, Tenant]>([
      ['a user who does not exist', { ...ACME_EMPLOYEE, userId: UNKNOWN_USER_ID }],
      ['a user who was already inactive', { ...ACME_EMPLOYEE, userId: ACME_FORMER_EMPLOYEE_ID }],
      ['a user of another company', { ...ACME_EMPLOYEE, userId: BETA_ORGANIZER_ID }],
      ['a role the user does not have', { ...ACME_EMPLOYEE, role: 'COMPANY_ADMIN' }],
      ['a company the user does not belong to', { ...ACME_EMPLOYEE, companyId: BETA_ID }],
      ['the BUILDING_ADMIN role for an employee', { ...BUILDING_ADMIN, userId: ACME_ORGANIZER_ID }],
    ])('refuses a tenant that names %s', async (_case, tenant) => {
      await expect(transactionOf(tenant)).rejects.toBeInstanceOf(InactiveActorError);
    });

    it('lets the scripts of the operator run with no caller', async () => {
      const session = await transactionOf({ ...BUILDING_ADMIN, userId: null });

      expect(session).toEqual([
        { currentUser: 'app_user', userId: null, companyId: null, role: 'BUILDING_ADMIN' },
      ]);
    });

    it('makes a deactivation wait for the transactions of the caller in progress', async () => {
      const workDone = gate();
      let started = false;

      const work = context.run(ACME_EMPLOYEE, () =>
        database.transaction(async () => {
          started = true;
          await workDone.opened;
        }),
      );
      await waitUntil(() => started);

      const deactivation = deactivateUser(ACME_ORGANIZER_ID);
      await waitUntil(async () => (await sessionsWaitingForALock(prisma)) === 1);

      workDone.open();
      await work;
      await deactivation;

      await expect(transactionOf(ACME_EMPLOYEE)).rejects.toBeInstanceOf(InactiveActorError);
    });

    it('makes a company deactivation wait for the transactions of its people in progress', async () => {
      const workDone = gate();
      let started = false;

      const work = context.run(ACME_EMPLOYEE, () =>
        database.transaction(async () => {
          started = true;
          await workDone.opened;
        }),
      );
      await waitUntil(() => started);

      const deactivation = deactivateCompany(ACME_ID);
      await waitUntil(async () => (await sessionsWaitingForALock(prisma)) === 1);

      workDone.open();
      await work;
      await deactivation;

      await expect(transactionOf(ACME_EMPLOYEE)).rejects.toBeInstanceOf(InactiveActorError);
    });

    it.each<[string, (tx: Prisma.TransactionClient) => Promise<unknown>]>([
      [
        'the caller',
        (tx) =>
          tx.user.update({
            where: { id: ACME_ORGANIZER_ID },
            data: { isActive: false, deactivatedAt: DEACTIVATED_AT },
          }),
      ],
      [
        'their company',
        (tx) =>
          tx.company.update({
            where: { id: ACME_ID },
            data: { isActive: false, deactivatedAt: DEACTIVATED_AT },
          }),
      ],
    ])(
      'waits for a deactivation of %s in progress, then refuses the caller',
      async (_case, deactivate) => {
        const deactivationDone = gate();
        let deactivated = false;

        const deactivation = prisma.$transaction(async (tx) => {
          await deactivate(tx);
          deactivated = true;
          await deactivationDone.opened;
        });
        await waitUntil(() => deactivated);

        const refused = transactionOf(ACME_EMPLOYEE).catch((error: unknown) => error);
        await waitUntil(async () => (await sessionsWaitingForALock(prisma)) === 1);

        deactivationDone.open();
        await deactivation;

        await expect(refused).resolves.toBeInstanceOf(InactiveActorError);
      },
    );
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
        {
          currentUser: 'app_user',
          userId: BUILDING_ADMIN_ID,
          companyId: BETA_ID,
          role: 'BUILDING_ADMIN',
        },
      ]);
    });

    it('lets a company admin act inside their own company', async () => {
      const session = await context.run(ACME_ADMIN, () =>
        database.runInCompany(ACME_ID, () => database.transaction((tx) => readSession(tx))),
      );

      expect(session).toEqual([
        {
          currentUser: 'app_user',
          userId: ACME_ADMIN_ID,
          companyId: ACME_ID,
          role: 'COMPANY_ADMIN',
        },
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
        {
          currentUser: 'app_user',
          userId: BUILDING_ADMIN_ID,
          companyId: null,
          role: 'BUILDING_ADMIN',
        },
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
