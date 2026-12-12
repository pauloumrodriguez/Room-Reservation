import { createHash } from 'node:crypto';

import type { TenantDatabase } from '../../../shared/infrastructure/database/tenant-database';
import type { LoginAttempt, LoginAttemptLimiter } from '../application/ports/login-attempt-limiter';

// Counts the attempts in the database, through the two functions of the migration made
// for it, so every instance of the API counts the same attempts. The function that
// checks also counts, with the email and the address locked: attempts sent at once to
// any number of instances go through one at a time. Only the SHA-256 of the email and
// of the address leave the API, so neither is ever stored or logged by the database.
export class PrismaLoginAttemptLimiter implements LoginAttemptLimiter {
  constructor(private readonly database: TenantDatabase) {}

  async tryAcquire(attempt: LoginAttempt, now: Date): Promise<number> {
    const [acquired] = await this.database.anonymousTransaction(
      (tx) => tx.$queryRaw<[{ secondsToWait: number }]>`
        SELECT login_attempt_acquire(${emailKey(attempt)}, ${ipKey(attempt)}, ${now}::timestamptz)
               AS "secondsToWait"`,
    );

    return acquired.secondsToWait;
  }

  async recordSuccess(attempt: LoginAttempt, now: Date): Promise<void> {
    await this.database.anonymousTransaction(
      (tx) => tx.$executeRaw`
        SELECT login_attempt_succeeded(${emailKey(attempt)}, ${ipKey(attempt)}, ${now}::timestamptz)`,
    );
  }
}

function emailKey(attempt: LoginAttempt): Buffer {
  return hashOf(`email:${attempt.email}`);
}

function ipKey(attempt: LoginAttempt): Buffer {
  return hashOf(`ip:${attempt.ip}`);
}

function hashOf(key: string): Buffer {
  return createHash('sha256').update(key).digest();
}
