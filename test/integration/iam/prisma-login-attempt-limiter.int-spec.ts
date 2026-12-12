import { createHash } from 'node:crypto';

import type { PrismaClient } from '../../../src/generated/prisma/client';
import type { LoginAttempt } from '../../../src/modules/iam/application/ports/login-attempt-limiter';
import { PrismaLoginAttemptLimiter } from '../../../src/modules/iam/infrastructure/prisma-login-attempt-limiter';
import { TenantContext } from '../../../src/shared/infrastructure/database/tenant-context';
import { TenantDatabase } from '../../../src/shared/infrastructure/database/tenant-database';
import { clearDatabase, connect, connectAsApi } from '../test-database';

const START = Date.parse('2030-06-01T12:00:00Z');
const minutes = (count: number): Date => new Date(START + count * 60_000);

const ANA: LoginAttempt = { email: 'ana@acme.com', ip: '203.0.113.7' };
const BRUNO_SAME_IP: LoginAttempt = { email: 'bruno@acme.com', ip: '203.0.113.7' };
const BRUNO_ELSEWHERE: LoginAttempt = { email: 'bruno@acme.com', ip: '198.51.100.9' };

const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');

// The limiter the API uses, signed in as the API is. The same rules as the limiter of
// the unit tests (in-memory-login-attempt-limiter.spec.ts), now counted by the database.
describe('PrismaLoginAttemptLimiter', () => {
  let prisma: PrismaClient;
  let api: PrismaClient;
  let otherInstance: PrismaClient;
  let limiter: PrismaLoginAttemptLimiter;

  beforeAll(() => {
    prisma = connect();
    api = connectAsApi();
    otherInstance = connectAsApi();
    limiter = new PrismaLoginAttemptLimiter(new TenantDatabase(api, new TenantContext()));
  });

  beforeEach(async () => {
    await clearDatabase(prisma);
  });

  afterAll(async () => {
    await otherInstance.$disconnect();
    await api.$disconnect();
    await prisma.$disconnect();
  });

  // Attempts that get through and then fail: nothing else happens to them.
  const attempt = async (who: LoginAttempt, times: number, at: Date): Promise<void> => {
    for (let count = 0; count < times; count += 1) {
      await expect(limiter.tryAcquire(who, at)).resolves.toBe(0);
    }
  };

  const fromOtherEmails = async (ip: string, times: number, at: Date): Promise<void> => {
    for (let index = 0; index < times; index += 1) {
      await attempt({ email: `user${String(index)}@acme.com`, ip }, 1, at);
    }
  };

  const storedKeys = async (): Promise<string[]> => {
    const rows = await prisma.$queryRaw<{ key: string }[]>`
      SELECT encode(key_hash, 'hex') AS key FROM login_attempts ORDER BY 1`;

    return rows.map((row) => row.key);
  };

  it('lets anyone try at first', async () => {
    await expect(limiter.tryAcquire(ANA, minutes(0))).resolves.toBe(0);
  });

  it('counts each attempt it lets through, before its password is checked', async () => {
    await attempt(ANA, 5, minutes(0));

    await expect(limiter.tryAcquire(ANA, minutes(0))).resolves.toBe(15 * 60);
  });

  it('blocks an email after 5 attempts in 15 minutes and says how long to wait', async () => {
    await attempt(ANA, 1, minutes(0));
    await attempt(ANA, 4, minutes(4));

    await expect(limiter.tryAcquire(ANA, minutes(5))).resolves.toBe(10 * 60);
  });

  it('lets the email try again as soon as the oldest attempt is 15 minutes old', async () => {
    await attempt(ANA, 1, minutes(0));
    await attempt(ANA, 4, minutes(4));

    await expect(limiter.tryAcquire(ANA, minutes(14.5))).resolves.toBe(30);
    await expect(limiter.tryAcquire(ANA, minutes(15))).resolves.toBe(0);
  });

  it('rounds the wait up to a whole second', async () => {
    await attempt(ANA, 5, minutes(0));

    await expect(limiter.tryAcquire(ANA, new Date(START + 899_400))).resolves.toBe(1);
  });

  it('does not count an attempt it refuses', async () => {
    await attempt(ANA, 5, minutes(0));
    for (let count = 0; count < 3; count += 1) {
      await limiter.tryAcquire(ANA, minutes(10));
    }

    await expect(limiter.tryAcquire(ANA, minutes(15))).resolves.toBe(0);
  });

  it('counts each email on its own', async () => {
    await attempt(ANA, 5, minutes(0));

    await expect(limiter.tryAcquire(BRUNO_ELSEWHERE, minutes(1))).resolves.toBe(0);
  });

  it('blocks an IP after 20 attempts, whatever the emails', async () => {
    await fromOtherEmails(ANA.ip, 20, minutes(0));

    await expect(limiter.tryAcquire(BRUNO_SAME_IP, minutes(1))).resolves.toBe(14 * 60);
    await expect(limiter.tryAcquire(BRUNO_ELSEWHERE, minutes(1))).resolves.toBe(0);
  });

  it('forgets the email after a success and gives its IP that attempt back', async () => {
    await attempt(ANA, 4, minutes(0));
    await attempt(ANA, 1, minutes(1));
    await limiter.recordSuccess(ANA, minutes(1));

    // The email starts over: 5 more attempts get through.
    await attempt(ANA, 5, minutes(2));

    // The IP keeps the 9 failures, not the success: after 10 more, it still has room
    // for one attempt, the 20th.
    await fromOtherEmails(ANA.ip, 10, minutes(3));
    await expect(limiter.tryAcquire(BRUNO_SAME_IP, minutes(4))).resolves.toBe(0);
    await expect(limiter.tryAcquire(BRUNO_SAME_IP, minutes(4))).resolves.toBe(11 * 60);
  });

  it('forgets attempts older than 15 minutes', async () => {
    await attempt(ANA, 4, minutes(0));
    await attempt(ANA, 4, minutes(16));

    await expect(limiter.tryAcquire(ANA, minutes(17))).resolves.toBe(0);
  });

  it('keeps the SHA-256 of the email and of the address, never the values', async () => {
    await attempt(ANA, 1, minutes(0));

    expect(await storedKeys()).toEqual(
      [sha256('email:ana@acme.com'), sha256('ip:203.0.113.7')].sort(),
    );
  });

  it('removes the attempts that left the window, of every email and address', async () => {
    await attempt(ANA, 1, minutes(0));
    await attempt(BRUNO_ELSEWHERE, 1, minutes(1));

    await expect(storedKeys()).resolves.toHaveLength(4);

    await attempt(BRUNO_ELSEWHERE, 1, minutes(16));

    expect(await storedKeys()).toEqual(
      [sha256('email:bruno@acme.com'), sha256('ip:198.51.100.9')].sort(),
    );
  });

  it('lets 5 of 20 attempts sent at once through, even from two instances of the API', async () => {
    const other = new PrismaLoginAttemptLimiter(
      new TenantDatabase(otherInstance, new TenantContext()),
    );

    const waits = await Promise.all(
      Array.from({ length: 20 }, (_each, index) =>
        (index % 2 === 0 ? limiter : other).tryAcquire(ANA, minutes(0)),
      ),
    );

    expect(waits.filter((seconds) => seconds === 0)).toHaveLength(5);
    expect(waits.filter((seconds) => seconds === 15 * 60)).toHaveLength(15);
  });
});
