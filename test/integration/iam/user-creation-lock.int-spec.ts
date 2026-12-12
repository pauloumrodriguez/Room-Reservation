import type { PrismaClient } from '../../../src/generated/prisma/client';
import { ReleaseUpcomingBookings } from '../../../src/modules/booking/application/release-upcoming-bookings';
import { PrismaBookingRepository } from '../../../src/modules/booking/infrastructure/prisma-booking.repository';
import { CreateUserCommand } from '../../../src/modules/iam/application/commands/create-user.command';
import { CreateUserHandler } from '../../../src/modules/iam/application/commands/create-user.handler';
import { DeactivateCompanyCommand } from '../../../src/modules/iam/application/commands/deactivate-company.command';
import { DeactivateCompanyHandler } from '../../../src/modules/iam/application/commands/deactivate-company.handler';
import type { PasswordHasher } from '../../../src/modules/iam/application/ports/password-hasher';
import type { UpcomingBookingsReleaser } from '../../../src/modules/iam/application/ports/upcoming-bookings-releaser';
import { CompanyNotFoundError } from '../../../src/modules/iam/domain/errors/company-not-found.error';
import { PrismaCompanyRepository } from '../../../src/modules/iam/infrastructure/prisma-company.repository';
import { PrismaRefreshTokenStore } from '../../../src/modules/iam/infrastructure/prisma-refresh-token.store';
import { PrismaUserRepository } from '../../../src/modules/iam/infrastructure/prisma-user.repository';
import type { Actor } from '../../../src/shared/domain/actor';
import { InactiveActorError } from '../../../src/shared/infrastructure/database/inactive-actor.error';
import {
  TenantContext,
  type Tenant,
} from '../../../src/shared/infrastructure/database/tenant-context';
import { TenantDatabase } from '../../../src/shared/infrastructure/database/tenant-database';
import {
  ACME_ADMIN,
  ACME_ADMIN_ID,
  ACME_ID,
  BUILDING_ADMIN,
  BUILDING_ADMIN_ID,
  seedBuilding,
} from '../seed';
import { clearDatabase, connect, connectAsApi } from '../test-database';
import { gate, sessionsWaitingForALock, waitUntil } from '../waiting';

const NOW = new Date('2026-12-01T12:00:00Z');
const FABIO_ID = '20000000-0000-4000-8000-000000000010';

const buildingAdmin: Actor = { id: BUILDING_ADMIN_ID, companyId: null, role: 'BUILDING_ADMIN' };
const alice: Actor = { id: ACME_ADMIN_ID, companyId: ACME_ID, role: 'COMPANY_ADMIN' };

// The hash is the last step before the insert. Holding it holds the whole creation,
// with the company already locked.
class GatedPasswordHasher implements PasswordHasher {
  readonly started = gate();
  readonly done = gate();

  async hash(password: string): Promise<string> {
    this.started.open();
    await this.done.opened;

    return `hashed:${password}`;
  }

  verify(): Promise<boolean> {
    return Promise.resolve(false);
  }
}

const instantHasher: PasswordHasher = {
  hash: (password) => Promise.resolve(`hashed:${password}`),
  verify: () => Promise.resolve(false),
};

// A new user for Acme and the deactivation of Acme, written at the same time. The
// creation holds the company until it commits, so whichever comes second waits and then
// decides on what the first left: nobody is left active in a deactivated company.
describe('User creation and the deactivation of the company', () => {
  let prisma: PrismaClient;
  let api: PrismaClient;
  let context: TenantContext;
  let database: TenantDatabase;

  const clock = { now: () => NOW };

  const createUser = (passwords: PasswordHasher) =>
    new CreateUserHandler(
      database,
      new PrismaCompanyRepository(database),
      new PrismaUserRepository(database),
      passwords,
      clock,
      { generate: () => FABIO_ID },
    );

  const addFabio = (tenant: Tenant, actor: Actor, passwords: PasswordHasher) =>
    context.run(tenant, () =>
      createUser(passwords).execute(
        new CreateUserCommand({
          actor,
          companyId: ACME_ID,
          name: 'Fabio Acme',
          email: 'fabio.acme@example.com',
          password: 'Initial-Passw0rd',
          role: 'EMPLOYEE',
        }),
      ),
    );

  const deactivateAcme = (releaser: UpcomingBookingsReleaser) =>
    context.run(BUILDING_ADMIN, () =>
      new DeactivateCompanyHandler(
        database,
        new PrismaCompanyRepository(database),
        new PrismaUserRepository(database),
        new PrismaRefreshTokenStore(database),
        releaser,
        clock,
      ).execute(new DeactivateCompanyCommand({ actor: buildingAdmin, companyId: ACME_ID })),
    );

  // Keeps the deactivation open once it has done everything, until the test lets it go.
  const heldDeactivation = () => {
    const real = new ReleaseUpcomingBookings(new PrismaBookingRepository(database));
    const done = gate();
    let finished = false;

    const deactivation = deactivateAcme({
      releaseUser: (userId, now) => real.releaseUser(userId, now),
      withdrawUpcomingOfCompany: async (companyId, now) => {
        await real.withdrawUpcomingOfCompany(companyId, now);
        finished = true;
        await done.opened;
      },
    });

    return { deactivation, release: done.open, finished: () => finished };
  };

  beforeAll(() => {
    prisma = connect();
    api = connectAsApi();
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

  it('deactivates a user added while the company deactivation waited for the company', async () => {
    const passwords = new GatedPasswordHasher();

    const creation = addFabio(BUILDING_ADMIN, buildingAdmin, passwords);
    await passwords.started.opened;

    const deactivation = deactivateAcme(
      new ReleaseUpcomingBookings(new PrismaBookingRepository(database)),
    );
    await waitUntil(async () => (await sessionsWaitingForALock(prisma)) === 1);

    passwords.done.open();
    await creation;
    await deactivation;

    await expect(
      prisma.user.findUniqueOrThrow({ where: { id: FABIO_ID }, select: { isActive: true } }),
    ).resolves.toEqual({ isActive: false });
  });

  it('refuses the BUILDING_ADMIN a user for a company whose deactivation was in progress', async () => {
    const { deactivation, release, finished } = heldDeactivation();
    await waitUntil(finished);

    const creation = addFabio(BUILDING_ADMIN, buildingAdmin, instantHasher).catch(
      (error: unknown) => error,
    );
    await waitUntil(async () => (await sessionsWaitingForALock(prisma)) === 1);

    release();
    await deactivation;

    await expect(creation).resolves.toBeInstanceOf(CompanyNotFoundError);
    expect(await prisma.user.count({ where: { id: FABIO_ID } })).toBe(0);
  });

  it('refuses the admin of the company too, who is no longer active once it commits', async () => {
    const { deactivation, release, finished } = heldDeactivation();
    await waitUntil(finished);

    const creation = addFabio(ACME_ADMIN, alice, instantHasher).catch((error: unknown) => error);
    await waitUntil(async () => (await sessionsWaitingForALock(prisma)) === 1);

    release();
    await deactivation;

    await expect(creation).resolves.toBeInstanceOf(InactiveActorError);
    expect(await prisma.user.count({ where: { id: FABIO_ID } })).toBe(0);
  });
});
