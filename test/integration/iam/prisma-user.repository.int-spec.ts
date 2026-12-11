import type { PrismaClient } from '../../../src/generated/prisma/client';
import { EmailAlreadyInUseError } from '../../../src/modules/iam/domain/errors/email-already-in-use.error';
import { type CompanyUserRole, User } from '../../../src/modules/iam/domain/user';
import { PrismaUserRepository } from '../../../src/modules/iam/infrastructure/prisma-user.repository';
import {
  TenantContext,
  type Tenant,
} from '../../../src/shared/infrastructure/database/tenant-context';
import { TenantDatabase } from '../../../src/shared/infrastructure/database/tenant-database';
import {
  ACME_ADMIN,
  ACME_ADMIN_ID,
  ACME_FORMER_EMPLOYEE_ID,
  ACME_GUEST_ID,
  ACME_ID,
  ACME_ORGANIZER_ID,
  ACME_OTHER_GUEST_ID,
  BETA_ID,
  BETA_ORGANIZER_ID,
  BUILDING_ADMIN,
  BUILDING_ADMIN_ID,
  seedBuilding,
} from '../seed';
import { clearDatabase, connect, connectAsApi } from '../test-database';

const NEW_ID = '20000000-0000-4000-8000-000000000010';
const ACME_COMPANY_ADMIN_ID = '20000000-0000-4000-8000-000000000011';
const NOW = new Date('2026-12-01T12:00:00Z');
const LATER = new Date('2026-12-01T13:00:00Z');
const PASSWORD_HASH = 'argon2-hash';

function newUser(email: string, role: CompanyUserRole = 'EMPLOYEE'): User {
  return User.create({
    id: NEW_ID,
    companyId: ACME_ID,
    name: 'Bruno Lima',
    email,
    role,
    now: NOW,
  });
}

describe('PrismaUserRepository', () => {
  let prisma: PrismaClient;
  let api: PrismaClient;
  let context: TenantContext;
  let users: PrismaUserRepository;

  const as = <T>(tenant: Tenant, work: () => Promise<T>): Promise<T> => context.run(tenant, work);

  beforeAll(() => {
    prisma = connect();
    api = connectAsApi();
    context = new TenantContext();
    users = new PrismaUserRepository(new TenantDatabase(api, context));
  });

  beforeEach(async () => {
    await clearDatabase(prisma);
    await seedBuilding(prisma);
    await prisma.user.create({
      data: {
        id: ACME_COMPANY_ADMIN_ID,
        companyId: ACME_ID,
        name: 'Fabio Acme',
        email: 'fabio.acme@example.com',
        passwordHash: 'not-a-real-hash',
        role: 'COMPANY_ADMIN',
      },
    });
  });

  afterAll(async () => {
    await api.$disconnect();
    await prisma.$disconnect();
  });

  it('stores a new user and reads it back', async () => {
    const user = newUser('Bruno@Acme.com');

    await as(ACME_ADMIN, () => users.add(user, PASSWORD_HASH));

    const loaded = await as(ACME_ADMIN, () => users.findById(ACME_ID, NEW_ID));
    expect(loaded?.toState()).toEqual(user.toState());
  });

  it('stores the password hash with the new user, and never reads it back', async () => {
    await as(ACME_ADMIN, () => users.add(newUser('Bruno@Acme.com'), PASSWORD_HASH));

    await expect(
      prisma.user.findUniqueOrThrow({ where: { id: NEW_ID }, select: { passwordHash: true } }),
    ).resolves.toEqual({ passwordHash: PASSWORD_HASH });
    const loaded = await as(ACME_ADMIN, () => users.findById(ACME_ID, NEW_ID));
    expect(JSON.stringify(loaded?.toState())).not.toContain(PASSWORD_HASH);
  });

  it('refuses an email in use in another company, which the caller cannot even see', async () => {
    await expect(
      as(ACME_ADMIN, () => users.add(newUser('EVA.BETA@example.com'), PASSWORD_HASH)),
    ).rejects.toBeInstanceOf(EmailAlreadyInUseError);
  });

  it('refuses the email of a deactivated user', async () => {
    await expect(
      as(ACME_ADMIN, () => users.add(newUser('davi.acme@example.com'), PASSWORD_HASH)),
    ).rejects.toBeInstanceOf(EmailAlreadyInUseError);
  });

  it('finds a user only inside the company it is asked about', async () => {
    await expect(
      as(BUILDING_ADMIN, () => users.findById(BETA_ID, ACME_ORGANIZER_ID)),
    ).resolves.toBeUndefined();
  });

  it('never finds the building admin, who belongs to no company', async () => {
    await expect(
      as(BUILDING_ADMIN, () => users.findById(ACME_ID, BUILDING_ADMIN_ID)),
    ).resolves.toBeUndefined();
  });

  it('does not show a company admin the users of another company', async () => {
    await expect(
      as(ACME_ADMIN, () => users.findById(BETA_ID, BETA_ORGANIZER_ID)),
    ).resolves.toBeUndefined();
  });

  it('lists the active users of a company', async () => {
    const found = await as(BUILDING_ADMIN, () => users.findActiveOfCompany(ACME_ID));

    expect(found.map((user) => user.id).sort()).toEqual(
      [
        ACME_ORGANIZER_ID,
        ACME_GUEST_ID,
        ACME_OTHER_GUEST_ID,
        ACME_ADMIN_ID,
        ACME_COMPANY_ADMIN_ID,
      ].sort(),
    );
    expect(found.map((user) => user.id)).not.toContain(ACME_FORMER_EMPLOYEE_ID);
  });

  it('stores a deactivation', async () => {
    const user = await as(ACME_ADMIN, () => users.findById(ACME_ID, ACME_GUEST_ID));
    user?.deactivate(
      { id: ACME_COMPANY_ADMIN_ID, companyId: ACME_ID, role: 'COMPANY_ADMIN' },
      LATER,
    );

    await as(ACME_ADMIN, async () => {
      if (user !== undefined) await users.save(user);
    });

    const row = await prisma.user.findUniqueOrThrow({ where: { id: ACME_GUEST_ID } });
    expect(row).toMatchObject({ isActive: false, deactivatedAt: LATER, updatedAt: LATER });
  });

  describe('Row-Level Security, as a second wall behind the domain', () => {
    it('stops a company admin from creating another company admin', async () => {
      await expect(
        as(ACME_ADMIN, () =>
          users.add(newUser('new.admin@acme.com', 'COMPANY_ADMIN'), PASSWORD_HASH),
        ),
      ).rejects.toThrow();
      await expect(prisma.user.count({ where: { id: NEW_ID } })).resolves.toBe(0);
    });

    it('stops a company admin from deactivating another company admin', async () => {
      const state = (
        await as(BUILDING_ADMIN, () => users.findById(ACME_ID, ACME_COMPANY_ADMIN_ID))
      )?.toState();

      if (state === undefined) throw new Error('The company admin was not seeded.');

      // Built by hand, as a buggy handler could: the domain would have refused it.
      const deactivated = User.restore({ ...state, isActive: false, deactivatedAt: LATER });

      await expect(as(ACME_ADMIN, () => users.save(deactivated))).rejects.toThrow();
      await expect(
        prisma.user.findUniqueOrThrow({ where: { id: ACME_COMPANY_ADMIN_ID } }),
      ).resolves.toMatchObject({ isActive: true });
    });
  });
});
