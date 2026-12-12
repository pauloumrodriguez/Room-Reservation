import { Prisma, type PrismaClient } from '../../../src/generated/prisma/client';
import { postgresErrorCode } from '../../../src/shared/infrastructure/database/postgres-error-code';
import {
  TenantContext,
  type Tenant,
} from '../../../src/shared/infrastructure/database/tenant-context';
import {
  TenantDatabase,
  type TenantTransaction,
} from '../../../src/shared/infrastructure/database/tenant-database';
import {
  ACME_ADMIN,
  ACME_EMPLOYEE,
  ACME_GUEST_ID,
  ACME_ORGANIZER_ID,
  BUILDING_ADMIN,
  MAIN_ROOM_ID,
  seedBuilding,
} from '../seed';
import { clearDatabase, connect, connectAsApi } from '../test-database';

const PERMISSION_DENIED = '42501';

type Work = (tx: TenantTransaction) => Promise<unknown>;

interface Named {
  name: string;
}

// What the database itself refuses to the API, whatever the code asks for. The API
// signs in as app_api, a role with nothing of its own, and every transaction narrows
// it to app_user (a tenant) or to app_auth (login, refresh and logout).
describe('Database privileges of the API', () => {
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

  // Inside a command, the transaction with the most a tenant ever gets: a read cannot even write.
  const as = (tenant: Tenant, work: Work): Promise<unknown> =>
    context.run(tenant, () => database.run(() => database.transaction(work)));

  const anonymously = (work: Work): Promise<unknown> => database.anonymousTransaction(work);

  // The SQLSTATE the database answered with, or undefined when it let the work through.
  const refusalOf = async (work: Promise<unknown>): Promise<string | undefined> =>
    postgresErrorCode(
      await work.then(
        () => undefined,
        (error: unknown) => error,
      ),
    );

  describe('the login role', () => {
    it('is no superuser, does not bypass RLS and cannot create roles or databases', async () => {
      const roles = await prisma.$queryRaw<Record<string, boolean>[]>`
        SELECT rolcanlogin AS "signsIn", rolsuper AS "superuser", rolbypassrls AS "bypassesRls",
               rolcreaterole AS "createsRoles", rolcreatedb AS "createsDatabases"
        FROM pg_roles WHERE rolname = 'app_api'`;

      expect(roles).toEqual([
        {
          signsIn: true,
          superuser: false,
          bypassesRls: false,
          createsRoles: false,
          createsDatabases: false,
        },
      ]);
    });

    it('borrows everything it can do from app_user and app_auth, and nothing from the owner', async () => {
      const memberships = await prisma.$queryRaw<Record<string, boolean>[]>`
        SELECT pg_has_role('app_api', 'app_user', 'USAGE') AS "tenant",
               pg_has_role('app_api', 'app_auth', 'USAGE') AS "auth",
               pg_has_role('app_api', 'app_owner', 'MEMBER') AS "owner"`;

      expect(memberships).toEqual([{ tenant: true, auth: true, owner: false }]);
    });

    it('sees no row of any tenant outside a transaction', async () => {
      await expect(api.company.count()).resolves.toBe(0);
      await expect(api.booking.count()).resolves.toBe(0);
    });
  });

  describe('a tenant transaction', () => {
    it.each<[string, Tenant]>([
      ['an employee', ACME_EMPLOYEE],
      ['a company admin', ACME_ADMIN],
      ['the BUILDING_ADMIN', BUILDING_ADMIN],
    ])('does not let %s read a password hash, their own included', async (_who, tenant) => {
      await expect(
        refusalOf(as(tenant, (tx) => tx.$queryRaw`SELECT password_hash FROM users`)),
      ).resolves.toBe(PERMISSION_DENIED);
    });

    it('still reads every other column of the users it may see', async () => {
      const users = await as(
        ACME_EMPLOYEE,
        (tx) => tx.$queryRaw`
          SELECT id, company_id, name, email, role, is_active, deactivated_at, created_at, updated_at
          FROM users WHERE id = ${ACME_GUEST_ID}::uuid`,
      );

      expect(users).toEqual([expect.objectContaining({ id: ACME_GUEST_ID, name: 'Bruno Acme' })]);
    });

    it.each([
      ['password_hash', Prisma.sql`password_hash = 'a-hash-the-admin-knows'`],
      ['email', Prisma.sql`email = 'someone.else@example.com'`],
      ['role', Prisma.sql`role = 'COMPANY_ADMIN'`],
      ['company_id', Prisma.sql`company_id = company_id`],
      ['name', Prisma.sql`name = 'Someone Else'`],
    ])('cannot change the %s of a user it may deactivate', async (_column, change) => {
      await expect(
        refusalOf(
          as(
            ACME_ADMIN,
            (tx) => tx.$executeRaw`UPDATE users SET ${change} WHERE id = ${ACME_GUEST_ID}::uuid`,
          ),
        ),
      ).resolves.toBe(PERMISSION_DENIED);
    });

    it.each([
      ['by email', Prisma.sql`auth_find_user_by_email('ana.acme@example.com')`],
      ['by id', Prisma.sql`auth_find_user_by_id(${ACME_ORGANIZER_ID}::uuid)`],
    ])('cannot call the function that login finds a user %s with', async (_how, call) => {
      await expect(
        refusalOf(as(BUILDING_ADMIN, (tx) => tx.$queryRaw`SELECT * FROM ${call}`)),
      ).resolves.toBe(PERMISSION_DENIED);
    });

    it.each([
      ['read the hash of a refresh token', Prisma.sql`SELECT token_hash FROM refresh_tokens`],
      ['list the sessions of anyone', Prisma.sql`SELECT id, family_id FROM refresh_tokens`],
      [
        'add a refresh token',
        Prisma.sql`INSERT INTO refresh_tokens (id, user_id, family_id, token_hash, expires_at)
                   VALUES (gen_random_uuid(), ${ACME_ORGANIZER_ID}::uuid, gen_random_uuid(),
                           repeat('a', 64), now() + interval '7 days')`,
      ],
      [
        'change anything of a refresh token but its revocation',
        Prisma.sql`UPDATE refresh_tokens SET used_at = NULL`,
      ],
    ])('cannot %s', async (_what, statement) => {
      await expect(refusalOf(as(BUILDING_ADMIN, (tx) => tx.$executeRaw(statement)))).resolves.toBe(
        PERMISSION_DENIED,
      );
    });

    it.each([
      ['read the login attempts', Prisma.sql`SELECT count(*)::integer FROM login_attempts`],
      ['erase the login attempts', Prisma.sql`DELETE FROM login_attempts`],
      [
        'count a login attempt',
        Prisma.sql`SELECT login_attempt_acquire(sha256('email'), sha256('ip'), now())`,
      ],
      [
        'forgive the login attempts of anyone',
        Prisma.sql`SELECT login_attempt_succeeded(sha256('email'), sha256('ip'), now())`,
      ],
    ])('cannot %s, which belongs to login', async (_what, statement) => {
      await expect(refusalOf(as(BUILDING_ADMIN, (tx) => tx.$executeRaw(statement)))).resolves.toBe(
        PERMISSION_DENIED,
      );
    });

    it('cannot create a temporary table, which could stand in for a real one', async () => {
      await expect(
        refusalOf(as(ACME_EMPLOYEE, (tx) => tx.$executeRaw`CREATE TEMP TABLE users (id uuid)`)),
      ).resolves.toBe(PERMISSION_DENIED);
    });
  });

  describe('an anonymous transaction', () => {
    it.each([
      'companies',
      'users',
      'rooms',
      'bookings',
      'booking_guests',
      'idempotency_keys',
      'room_occupancy',
      'login_attempts',
    ])('cannot read %s', async (table) => {
      await expect(
        refusalOf(
          anonymously((tx) => tx.$queryRaw`SELECT count(*)::integer FROM ${Prisma.raw(table)}`),
        ),
      ).resolves.toBe(PERMISSION_DENIED);
    });

    it.each([
      ['app_lock_actor', Prisma.sql`app_lock_actor()`],
      ['app_check_actor', Prisma.sql`app_check_actor()`],
      [
        'room_has_conflict',
        Prisma.sql`room_has_conflict(${MAIN_ROOM_ID}::uuid, now(), now() + interval '1 hour')`,
      ],
      ['room_lock_for_booking', Prisma.sql`room_lock_for_booking(${MAIN_ROOM_ID}::uuid)`],
    ])('cannot call %s, made for tenants', async (_name, call) => {
      await expect(refusalOf(anonymously((tx) => tx.$queryRaw`SELECT ${call}`))).resolves.toBe(
        PERMISSION_DENIED,
      );
    });

    it('reads one user at a time, through the functions made for login', async () => {
      const users = await anonymously(
        (tx) => tx.$queryRaw`SELECT id FROM auth_find_user_by_email('ana.acme@example.com')`,
      );

      expect(users).toEqual([{ id: ACME_ORGANIZER_ID }]);
    });

    it('counts and forgives login attempts through two functions, and cannot touch their table', async () => {
      await expect(
        anonymously(
          (tx) => tx.$queryRaw`
            SELECT login_attempt_acquire(sha256('email'), sha256('ip'), now()) AS "secondsToWait"`,
        ),
      ).resolves.toEqual([{ secondsToWait: 0 }]);
      await expect(
        refusalOf(
          anonymously(
            (tx) =>
              tx.$executeRaw`SELECT login_attempt_succeeded(sha256('email'), sha256('ip'), now())`,
          ),
        ),
      ).resolves.toBeUndefined();

      for (const statement of [
        Prisma.sql`DELETE FROM login_attempts`,
        Prisma.sql`INSERT INTO login_attempts (key_hash, attempted_at) VALUES (sha256('email'), now())`,
        Prisma.sql`SELECT login_attempt_lock(sha256('email'), sha256('ip'))`,
      ]) {
        await expect(refusalOf(anonymously((tx) => tx.$executeRaw(statement)))).resolves.toBe(
          PERMISSION_DENIED,
        );
      }
    });

    it('cannot create a temporary table either', async () => {
      await expect(
        refusalOf(anonymously((tx) => tx.$executeRaw`CREATE TEMP TABLE users (id uuid)`)),
      ).resolves.toBe(PERMISSION_DENIED);
    });
  });

  describe('the tables', () => {
    it('all have Row-Level Security, except the history of the migrations', async () => {
      const unprotected = await prisma.$queryRaw<Named[]>`
        SELECT c.relname::text AS "name"
        FROM pg_class c
        WHERE c.relnamespace = 'public'::regnamespace
          AND c.relkind = 'r'
          AND NOT c.relrowsecurity`;

      expect(unprotected).toEqual([{ name: '_prisma_migrations' }]);
    });

    it('keep the history of the migrations away from the API', async () => {
      await expect(
        refusalOf(api.$queryRaw`SELECT count(*)::integer FROM _prisma_migrations`),
      ).resolves.toBe(PERMISSION_DENIED);
    });
  });

  describe('the SECURITY DEFINER functions', () => {
    it('all resolve names in public first and in pg_temp last', async () => {
      const loose = await prisma.$queryRaw<Named[]>`
        SELECT p.proname AS "name"
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public'
          AND p.prosecdef
          AND NOT COALESCE('search_path=public, pg_temp' = ANY(p.proconfig), false)`;

      expect(loose).toEqual([]);
    });

    it('are all closed to PUBLIC', async () => {
      const open = await prisma.$queryRaw<Named[]>`
        SELECT p.proname AS "name"
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public'
          AND p.prosecdef
          AND has_function_privilege('public', p.oid, 'EXECUTE')`;

      expect(open).toEqual([]);
    });
  });
});
