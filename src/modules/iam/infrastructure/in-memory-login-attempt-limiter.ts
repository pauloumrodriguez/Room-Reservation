import type { LoginAttempt, LoginAttemptLimiter } from '../application/ports/login-attempt-limiter';

const WINDOW_IN_MILLIS = 15 * 60_000;
const MAX_FAILURES_PER_EMAIL = 5;
const MAX_FAILURES_PER_IP = 20;

// Keeps the failure times of each email and each IP in memory. Enough for a single
// instance; with more than one, a shared store (Redis, the database) goes behind the
// same port.
export class InMemoryLoginAttemptLimiter implements LoginAttemptLimiter {
  private readonly failures = new Map<string, number[]>();
  private lastSweep = Number.NEGATIVE_INFINITY;

  get trackedKeys(): number {
    return this.failures.size;
  }

  secondsToWait(attempt: LoginAttempt, now: Date): Promise<number> {
    const waits = [
      this.millisToWait(emailKey(attempt), MAX_FAILURES_PER_EMAIL, now),
      this.millisToWait(ipKey(attempt), MAX_FAILURES_PER_IP, now),
    ];

    return Promise.resolve(Math.ceil(Math.max(...waits) / 1000));
  }

  recordFailure(attempt: LoginAttempt, now: Date): Promise<void> {
    this.sweep(now);

    for (const key of [emailKey(attempt), ipKey(attempt)]) {
      this.failures.set(key, [...this.recentFailures(key, now), now.getTime()]);
    }

    return Promise.resolve();
  }

  recordSuccess(attempt: LoginAttempt): Promise<void> {
    this.failures.delete(emailKey(attempt));

    return Promise.resolve();
  }

  // The key is free again once enough of its failures leave the window: when the
  // failure that sits "limit" places from the newest one turns 15 minutes old.
  private millisToWait(key: string, limit: number, now: Date): number {
    const recent = this.recentFailures(key, now);
    const blocking = recent.at(-limit);

    if (blocking === undefined) {
      return 0;
    }

    return blocking + WINDOW_IN_MILLIS - now.getTime();
  }

  // Emails tried once and never again would stay forever, so once per window every
  // key is checked and the ones with no recent failure are dropped.
  private sweep(now: Date): void {
    if (now.getTime() - this.lastSweep < WINDOW_IN_MILLIS) {
      return;
    }

    for (const key of this.failures.keys()) {
      this.recentFailures(key, now);
    }

    this.lastSweep = now.getTime();
  }

  private recentFailures(key: string, now: Date): number[] {
    const windowStart = now.getTime() - WINDOW_IN_MILLIS;
    const recent = (this.failures.get(key) ?? []).filter((time) => time > windowStart);

    if (recent.length === 0) {
      this.failures.delete(key);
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
