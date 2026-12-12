import type { Prisma, PrismaClient } from '../../../src/generated/prisma/client';
import { CompanyOutOfReachError } from '../../../src/shared/infrastructure/database/company-out-of-reach.error';
import { DatabaseBusyError } from '../../../src/shared/infrastructure/database/database-busy.error';
import { InactiveActorError } from '../../../src/shared/infrastructure/database/inactive-actor.error';
import { MissingTenantContextError } from '../../../src/shared/infrastructure/database/missing-tenant-context.error';
import { NestedTransactionError } from '../../../src/shared/infrastructure/database/nested-transaction.error';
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
const READ_ONLY_TRANSACTION = '25006';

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

  // A read is any work started outside a unit of work; a command runs inside one.
  const read = <T>(tenant: Tenant, work: () => Promise<T>): Promise<T> =>
    context.run(tenant, () => database.transaction(work));
  const command = <T>(tenant: Tenant, work: () => Promise<T>): Promise<T> =>
    context.run(tenant, () => database.run(work));
  const session = (): Promise<SessionInfo[]> => database.transaction((tx) => readSession(tx));

  describe.each([
    ['a read', read],
    ['a command', command],
  ])('the caller of %s', (_kind, open) => {
    it('is refused once deactivated, before the work runs', async () => {
      await deactivateUser(ACME_ORGANIZER_ID);
      const work = jest.fn(() => Promise.resolve());

      await expect(open(ACME_EMPLOYEE, work)).rejects.toBeInstanceOf(InactiveActorError);
      expect(work).not.toHaveBeenCalled();
    });

    it('is refused once their company is deactivated', async () => {
      await deactivateCompany(ACME_ID);

      await expect(open(ACME_EMPLOYEE, session)).rejects.toBeInstanceOf(InactiveActorError);
    });

    it.each<[string, Tenant]>([
      ['a user who does not exist', { ...ACME_EMPLOYEE, userId: UNKNOWN_USER_ID }],
      ['a user who was already inactive', { ...ACME_EMPLOYEE, userId: ACME_FORMER_EMPLOYEE_ID }],
      ['a user of another company', { ...ACME_EMPLOYEE, userId: BETA_ORGANIZER_ID }],
      ['a role the user does not have', { ...ACME_EMPLOYEE, role: 'COMPANY_ADMIN' }],
      ['a company the user does not belong to', { ...ACME_EMPLOYEE, companyId: BETA_ID }],
      ['the BUILDING_ADMIN role for an employee', { ...BUILDING_ADMIN, userId: ACME_ORGANIZER_ID }],
    ])('is refused when the tenant names %s', async (_case, tenant) => {
      await expect(open(tenant, session)).rejects.toBeInstanceOf(InactiveActorError);
    });

    it('may be missing, for the scripts of the operator', async () => {
      await expect(open({ ...BUILDING_ADMIN, userId: null }, session)).resolves.toEqual([
        { currentUser: 'app_user', userId: null, companyId: null, role: 'BUILDING_ADMIN' },
      ]);
    });
  });

  it('refuses a deactivated BUILDING_ADMIN inside a company too', async () => {
    await deactivateUser(BUILDING_ADMIN_ID);

    await expect(
      context.run(BUILDING_ADMIN, () => database.runInCompany(ACME_ID, session)),
    ).rejects.toBeInstanceOf(InactiveActorError);
  });

  // A command holds its caller and the caller's company until it commits, so what it
  // writes was decided by someone who was active the whole time.
  describe('a command', () => {
    it.each<[string, () => Promise<void>]>([
      ['the caller', () => deactivateUser(ACME_ORGANIZER_ID)],
      ['their company', () => deactivateCompany(ACME_ID)],
    ])('makes a deactivation of %s wait until it ends', async (_case, deactivate) => {
      const workDone = gate();
      let started = false;

      const work = command(ACME_EMPLOYEE, async () => {
        started = true;
        await workDone.opened;
      });
      await waitUntil(() => started);

      const deactivation = deactivate();
      await waitUntil(async () => (await sessionsWaitingForALock(prisma)) === 1);

      workDone.open();
      await work;
      await deactivation;

      await expect(command(ACME_EMPLOYEE, session)).rejects.toBeInstanceOf(InactiveActorError);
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

        const refused = command(ACME_EMPLOYEE, session).catch((error: unknown) => error);
        await waitUntil(async () => (await sessionsWaitingForALock(prisma)) === 1);

        deactivationDone.open();
        await deactivation;

        await expect(refused).resolves.toBeInstanceOf(InactiveActorError);
      },
    );
  });

  // A read only asks whether its caller is active. It holds nobody, so reads that never
  // stop coming cannot keep a deactivation waiting, and it changes nothing.
  describe('a read', () => {
    it.each<[string, () => Promise<void>]>([
      ['the caller', () => deactivateUser(ACME_ORGANIZER_ID)],
      ['their company', () => deactivateCompany(ACME_ID)],
    ])('does not make a deactivation of %s wait', async (_case, deactivate) => {
      const workDone = gate();
      let started = false;

      const work = read(ACME_EMPLOYEE, async () => {
        started = true;
        await workDone.opened;
      });
      await waitUntil(() => started);

      await deactivate();

      workDone.open();
      await work;
      await expect(read(ACME_EMPLOYEE, session)).rejects.toBeInstanceOf(InactiveActorError);
    });

    it('does not wait for a deactivation in progress: the caller is active until it commits', async () => {
      const deactivationDone = gate();
      let deactivated = false;

      const deactivation = prisma.$transaction(async (tx) => {
        await tx.user.update({
          where: { id: ACME_ORGANIZER_ID },
          data: { isActive: false, deactivatedAt: DEACTIVATED_AT },
        });
        deactivated = true;
        await deactivationDone.opened;
      });
      await waitUntil(() => deactivated);

      await expect(read(ACME_EMPLOYEE, session)).resolves.toHaveLength(1);

      deactivationDone.open();
      await deactivation;
      await expect(read(ACME_EMPLOYEE, session)).rejects.toBeInstanceOf(InactiveActorError);
    });

    it.each<[string, (tx: Prisma.TransactionClient) => Promise<unknown>]>([
      ['write', (tx) => tx.room.update({ where: { id: MAIN_ROOM_ID }, data: { name: 'Other' } })],
      [
        'lock a row',
        (tx) => tx.$queryRaw`SELECT id FROM rooms WHERE id = ${MAIN_ROOM_ID}::uuid FOR UPDATE`,
      ],
    ])('cannot %s: that takes a unit of work', async (_case, work) => {
      const refusal = await context
        .run(BUILDING_ADMIN, () => database.transaction(work))
        .catch((error: unknown) => error);

      expect(postgresErrorCode(refusal)).toBe(READ_ONLY_TRANSACTION);
    });
  });

  // The pool under test has a single connection: a second transaction opened while one
  // is in progress would wait for a connection that is not coming back.
  describe('a transaction asked for inside another', () => {
    it('joins the unit of work in progress', async () => {
      const sessions = await command(BUILDING_ADMIN, () =>
        database.run(() => database.transaction((tx) => readSession(tx))),
      );

      expect(sessions).toHaveLength(1);
    });

    it.each<[string, (work: () => Promise<void>) => Promise<void>]>([
      ['a unit of work inside a read', (work) => database.transaction(() => database.run(work))],
      [
        'a unit of work of a company inside a read',
        (work) => database.transaction(() => database.runInCompany(ACME_ID, work)),
      ],
      [
        'a unit of work of a company inside another unit of work',
        (work) => database.run(() => database.runInCompany(ACME_ID, work)),
      ],
      [
        'anonymous work inside a unit of work',
        (work) => database.run(() => database.anonymousTransaction(work)),
      ],
      [
        'anonymous work inside a read',
        (work) => database.transaction(() => database.anonymousTransaction(work)),
      ],
    ])('refuses %s, at once', async (_case, nest) => {
      const work = jest.fn(() => Promise.resolve());

      await expect(context.run(BUILDING_ADMIN, () => nest(work))).rejects.toBeInstanceOf(
        NestedTransactionError,
      );
      expect(work).not.toHaveBeenCalled();
    });
  });

  // The limits themselves are in prisma-client.ts. They are shortened here, so the
  // tests do not wait for the real ones.
  describe('a database that takes too long', () => {
    let hurried: PrismaClient;
    let hurriedDatabase: TenantDatabase;

    beforeAll(() => {
      hurried = connectAsApi({
        maxConnections: 1,
        limits: { lockMs: 200, statementMs: 400, connectionWaitMs: 200, transactionMs: 600 },
      });
      hurriedDatabase = new TenantDatabase(hurried, context);
    });

    afterAll(async () => {
      await hurried.$disconnect();
    });

    const pause = (milliseconds: number): Promise<void> =>
      new Promise((resolve) => setTimeout(resolve, milliseconds));

    it('gives up on a row another transaction keeps locked', async () => {
      const holderDone = gate();
      let locked = false;

      const holder = prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM rooms WHERE id = ${MAIN_ROOM_ID}::uuid FOR UPDATE`;
        locked = true;
        await holderDone.opened;
      });
      await waitUntil(() => locked);

      await expect(
        context.run(BUILDING_ADMIN, () =>
          hurriedDatabase.run(() =>
            hurriedDatabase.transaction(
              (tx) =>
                tx.$queryRaw`SELECT id FROM rooms WHERE id = ${MAIN_ROOM_ID}::uuid FOR UPDATE`,
            ),
          ),
        ),
      ).rejects.toBeInstanceOf(DatabaseBusyError);

      holderDone.open();
      await holder;
    });

    it('gives up on a statement that runs past its limit', async () => {
      await expect(
        context.run(ACME_EMPLOYEE, () =>
          hurriedDatabase.transaction((tx) => tx.$queryRaw`SELECT pg_sleep(2)`),
        ),
      ).rejects.toBeInstanceOf(DatabaseBusyError);
    });

    it('gives up on a transaction that stays open past its limit, and keeps nothing of it', async () => {
      await expect(
        context.run(BUILDING_ADMIN, () =>
          hurriedDatabase.run(async () => {
            await hurriedDatabase.transaction((tx) =>
              tx.room.update({ where: { id: MAIN_ROOM_ID }, data: { name: 'Too late' } }),
            );
            await pause(900);
          }),
        ),
      ).rejects.toBeInstanceOf(DatabaseBusyError);

      await expect(
        prisma.room.findUniqueOrThrow({ where: { id: MAIN_ROOM_ID }, select: { name: true } }),
      ).resolves.toEqual({ name: 'Main' });
    });

    it('gives up waiting for a connection when every one of them is in use', async () => {
      const workDone = gate();
      let started = false;

      const work = context.run(ACME_EMPLOYEE, () =>
        hurriedDatabase.transaction(async () => {
          started = true;
          await workDone.opened;
        }),
      );
      await waitUntil(() => started);

      await expect(
        context.run(ACME_EMPLOYEE, () => hurriedDatabase.transaction((tx) => readSession(tx))),
      ).rejects.toBeInstanceOf(DatabaseBusyError);

      workDone.open();
      await work;
    });

    it('keeps the reason, for the logs', async () => {
      const refusal = await context
        .run(ACME_EMPLOYEE, () =>
          hurriedDatabase.transaction((tx) => tx.$queryRaw`SELECT pg_sleep(2)`),
        )
        .catch((error: unknown) => error);

      expect(postgresErrorCode((refusal as Error).cause)).toBe('57014');
    });

    it('passes on any other error as it is', async () => {
      const failure = new Error('Something broke in the work.');

      await expect(
        context.run(ACME_EMPLOYEE, () =>
          hurriedDatabase.transaction(() => Promise.reject(failure)),
        ),
      ).rejects.toBe(failure);
    });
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
