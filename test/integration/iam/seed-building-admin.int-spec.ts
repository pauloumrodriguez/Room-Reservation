import type { PrismaClient } from '../../../src/generated/prisma/client';
import { Argon2PasswordHasher } from '../../../src/modules/iam/infrastructure/argon2-password-hasher';
import { seedBuildingAdmin } from '../../../src/modules/iam/infrastructure/seed-building-admin';
import { TenantContext } from '../../../src/shared/infrastructure/database/tenant-context';
import { TenantDatabase } from '../../../src/shared/infrastructure/database/tenant-database';
import { UuidV7Generator } from '../../../src/shared/infrastructure/uuid-v7-generator';
import { seedBuilding } from '../seed';
import { clearDatabase, connect, connectAsApi } from '../test-database';

const ADMIN = {
  name: 'First Admin',
  email: 'first.admin@example.com',
  password: 'a long enough password',
};

describe('seedBuildingAdmin', () => {
  let prisma: PrismaClient;
  let api: PrismaClient;
  let seed: (admin: typeof ADMIN) => ReturnType<typeof seedBuildingAdmin>;
  // The cheapest Argon2id cost keeps the test fast; the real seed uses the OWASP cost.
  const passwords = new Argon2PasswordHasher({ memory: 8, passes: 1, parallelism: 1 });

  beforeAll(() => {
    prisma = connect();
    api = connectAsApi();
    const context = new TenantContext();
    const database = new TenantDatabase(api, context);
    seed = (admin) =>
      seedBuildingAdmin(admin, { database, context, passwords, ids: new UuidV7Generator() });
  });

  beforeEach(async () => {
    await clearDatabase(prisma);
    await seedBuilding(prisma);
  });

  afterAll(async () => {
    await api.$disconnect();
    await prisma.$disconnect();
  });

  it('creates a BUILDING_ADMIN who can log in with the password', async () => {
    await expect(seed(ADMIN)).resolves.toBe('created');

    const user = await prisma.user.findFirstOrThrow({ where: { email: ADMIN.email } });
    expect(user).toMatchObject({
      name: ADMIN.name,
      role: 'BUILDING_ADMIN',
      companyId: null,
      isActive: true,
    });
    await expect(passwords.verify(ADMIN.password, user.passwordHash)).resolves.toBe(true);
  });

  it('changes nothing when it runs again', async () => {
    await seed(ADMIN);

    await expect(seed({ ...ADMIN, password: 'another long password' })).resolves.toBe(
      'already-exists',
    );
    await expect(prisma.user.count({ where: { email: ADMIN.email } })).resolves.toBe(1);
  });

  it('finds an existing user whatever the case of the email', async () => {
    const result = await seed({ ...ADMIN, email: 'Building.Admin@Example.com' });

    expect(result).toBe('already-exists');
  });
});
