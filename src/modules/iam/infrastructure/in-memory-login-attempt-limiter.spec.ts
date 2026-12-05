import type { LoginAttempt } from '../application/ports/login-attempt-limiter';
import { InMemoryLoginAttemptLimiter } from './in-memory-login-attempt-limiter';

const START = Date.parse('2026-12-01T12:00:00Z');
const minutes = (count: number): Date => new Date(START + count * 60_000);

const ANA: LoginAttempt = { email: 'ana@acme.com', ip: '203.0.113.7' };
const BRUNO_SAME_IP: LoginAttempt = { email: 'bruno@acme.com', ip: '203.0.113.7' };
const BRUNO_ELSEWHERE: LoginAttempt = { email: 'bruno@acme.com', ip: '198.51.100.9' };

describe('InMemoryLoginAttemptLimiter', () => {
  let limiter: InMemoryLoginAttemptLimiter;

  beforeEach(() => {
    limiter = new InMemoryLoginAttemptLimiter();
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

  it('drops the emails and IPs whose attempts all left the window', async () => {
    await attempt(ANA, 1, minutes(0));
    await attempt(BRUNO_ELSEWHERE, 1, minutes(1));

    expect(limiter.trackedKeys).toBe(4);

    await attempt(BRUNO_ELSEWHERE, 1, minutes(16));

    expect(limiter.trackedKeys).toBe(2);
  });

  it('forgets attempts older than 15 minutes', async () => {
    await attempt(ANA, 4, minutes(0));
    await attempt(ANA, 4, minutes(16));

    await expect(limiter.tryAcquire(ANA, minutes(17))).resolves.toBe(0);
  });
});
