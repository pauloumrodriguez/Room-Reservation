import type { PrismaClient } from '../../../src/generated/prisma/client';
import {
  DatabaseRoleCheck,
  UnsafeDatabaseRoleError,
} from '../../../src/shared/infrastructure/database/database-role-check';
import { connect, connectAsApi } from '../test-database';

// main.ts runs this check before the API listens: Row-Level Security only protects
// anything while the role the API signs in with cannot step around it.
describe('DatabaseRoleCheck', () => {
  let prisma: PrismaClient;
  let api: PrismaClient;

  beforeAll(() => {
    prisma = connect();
    api = connectAsApi();
  });

  afterAll(async () => {
    await api.$disconnect();
    await prisma.$disconnect();
  });

  it('accepts app_api, the role made for the API', async () => {
    await expect(new DatabaseRoleCheck(api).verify()).resolves.toBeUndefined();
  });

  it('refuses the superuser of the test database, and says why', async () => {
    const refusal = await new DatabaseRoleCheck(prisma).verify().catch((error: unknown) => error);

    expect(refusal).toBeInstanceOf(UnsafeDatabaseRoleError);
    expect((refusal as Error).message).toBe(
      'The API must not connect to the database as "postgres": this role is a superuser, ' +
        'bypasses Row-Level Security, is a member of app_owner. ' +
        'DATABASE_URL must sign in as app_api.',
    );
  });
});
