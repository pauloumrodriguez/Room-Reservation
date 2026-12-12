import { PrismaPg } from '@prisma/adapter-pg';

import { PrismaClient } from '../../../src/generated/prisma/client';
import {
  DatabaseSessionCheck,
  WrongDatabaseSessionError,
} from '../../../src/shared/infrastructure/database/database-session-check';
import { connectAsApi } from '../test-database';
import { apiDatabaseUrl } from '../test-database-url';

// main.ts runs this check before the API listens. The pool asks for its session settings
// when it connects, and something between the API and the database, such as a connection
// pooler, may drop them without a word.
describe('DatabaseSessionCheck', () => {
  let api: PrismaClient;
  let bare: PrismaClient;

  beforeAll(() => {
    api = connectAsApi();
    // A client that asks for nothing: its sessions are whatever the database gives.
    bare = new PrismaClient({ adapter: new PrismaPg({ connectionString: apiDatabaseUrl() }) });
  });

  afterAll(async () => {
    await bare.$disconnect();
    await api.$disconnect();
  });

  it('accepts the sessions of the pool the API builds', async () => {
    await expect(new DatabaseSessionCheck(api).verify()).resolves.toBeUndefined();
  });

  it('refuses a session left with the settings of the database, and says what is wrong', async () => {
    const refusal = await new DatabaseSessionCheck(bare).verify().catch((error: unknown) => error);

    expect(refusal).toBeInstanceOf(WrongDatabaseSessionError);
    expect((refusal as Error).message).toBe(
      'The database did not keep the session settings the API asked for: TimeZone is ' +
        'America/Sao_Paulo and not UTC, lock_timeout is 0 ms and not 3000 ms, statement_timeout ' +
        'is 0 ms and not 5000 ms, idle_in_transaction_session_timeout is 0 ms and not 15000 ms. ' +
        'DATABASE_URL must be a direct connection, not a pooled one.',
    );
  });

  it('compares with the limits of the pool it checks', async () => {
    const hurried = connectAsApi({ limits: { lockMs: 200 } });

    try {
      await expect(
        new DatabaseSessionCheck(hurried, { lockMs: 200 }).verify(),
      ).resolves.toBeUndefined();
      await expect(new DatabaseSessionCheck(hurried).verify()).rejects.toThrow(
        'lock_timeout is 200 ms and not 3000 ms',
      );
    } finally {
      await hurried.$disconnect();
    }
  });
});
