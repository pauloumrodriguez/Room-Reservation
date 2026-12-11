import type { LoginAttempt, LoginAttemptLimiter } from '../application/ports/login-attempt-limiter';

const WINDOW_IN_MILLIS = 15 * 60_000;
const MAX_ATTEMPTS_PER_EMAIL = 5;
const MAX_ATTEMPTS_PER_IP = 20;

// The limiter of the unit tests: the same rules as PrismaLoginAttemptLimiter, which the
// API uses, with the attempt times of each email and each IP kept in memory. tryAcquire
// checks and counts without awaiting anything in between, and Node runs one piece of
// JavaScript at a time, so no other attempt can slip between the two. It only counts
// what one process sees, which is why the API counts in the database.
export class InMemoryLoginAttemptLimiter implements LoginAttemptLimiter {
  private readonly attempts = new Map<string, number[]>();
  private lastSweep = Number.NEGATIVE_INFINITY;

  get trackedKeys(): number {
    return this.attempts.size;
  }

  tryAcquire(attempt: LoginAttempt, now: Date): Promise<number> {
    this.sweep(now);

    const millisToWait = Math.max(
      this.millisToWait(emailKey(attempt), MAX_ATTEMPTS_PER_EMAIL, now),
      this.millisToWait(ipKey(attempt), MAX_ATTEMPTS_PER_IP, now),
    );

    if (millisToWait > 0) {
      return Promise.resolve(Math.ceil(millisToWait / 1000));
    }

    for (const key of [emailKey(attempt), ipKey(attempt)]) {
      this.attempts.set(key, [...this.recentAttempts(key, now), now.getTime()]);
    }

    return Promise.resolve(0);
  }

  recordSuccess(attempt: LoginAttempt, now: Date): Promise<void> {
    this.attempts.delete(emailKey(attempt));

    const ip = ipKey(attempt);
    const times = this.attempts.get(ip) ?? [];
    const acquired = times.lastIndexOf(now.getTime());
    const rest = times.filter((_time, index) => index !== acquired);

    if (rest.length === 0) {
      this.attempts.delete(ip);
    } else {
      this.attempts.set(ip, rest);
    }

    return Promise.resolve();
  }

  // The key is free again once enough of its attempts leave the window: when the
  // attempt that sits "limit" places from the newest one turns 15 minutes old.
  private millisToWait(key: string, limit: number, now: Date): number {
    const recent = this.recentAttempts(key, now);
    const blocking = recent.at(-limit);

    if (blocking === undefined) {
      return 0;
    }

    return blocking + WINDOW_IN_MILLIS - now.getTime();
  }

  // Emails tried once and never again would stay forever, so once per window every
  // key is checked and the ones with no recent attempt are dropped.
  private sweep(now: Date): void {
    if (now.getTime() - this.lastSweep < WINDOW_IN_MILLIS) {
      return;
    }

    for (const key of this.attempts.keys()) {
      this.recentAttempts(key, now);
    }

    this.lastSweep = now.getTime();
  }

  private recentAttempts(key: string, now: Date): number[] {
    const windowStart = now.getTime() - WINDOW_IN_MILLIS;
    const recent = (this.attempts.get(key) ?? []).filter((time) => time > windowStart);

    if (recent.length === 0) {
      this.attempts.delete(key);
    }

    return recent;
  }
}

function emailKey(attempt: LoginAttempt): string {
  return `email:${attempt.email}`;
}

function ipKey(attempt: LoginAttempt): string {
  return `ip:${attempt.ip}`;
}
