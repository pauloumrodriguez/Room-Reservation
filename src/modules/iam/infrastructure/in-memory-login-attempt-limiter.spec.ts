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

  const fail = async (attempt: LoginAttempt, times: number, at: Date): Promise<void> => {
    for (let count = 0; count < times; count += 1) {
      await limiter.recordFailure(attempt, at);
    }
  };

  it('lets anyone try at first', async () => {
    await expect(limiter.secondsToWait(ANA, minutes(0))).resolves.toBe(0);
  });

  it('still lets an email try after 4 failures', async () => {
    await fail(ANA, 4, minutes(0));

    await expect(limiter.secondsToWait(ANA, minutes(1))).resolves.toBe(0);
  });

  it('blocks an email after 5 failures in 15 minutes and says how long to wait', async () => {
    await fail(ANA, 1, minutes(0));
    await fail(ANA, 4, minutes(4));

    await expect(limiter.secondsToWait(ANA, minutes(5))).resolves.toBe(10 * 60);
  });

  it('lets the email try again as soon as the oldest failure is 15 minutes old', async () => {
    await fail(ANA, 1, minutes(0));
    await fail(ANA, 4, minutes(4));

    await expect(limiter.secondsToWait(ANA, minutes(15))).resolves.toBe(0);
    await expect(limiter.secondsToWait(ANA, minutes(14.5))).resolves.toBe(30);
  });

  it('counts each email on its own', async () => {
    await fail(ANA, 5, minutes(0));

    await expect(limiter.secondsToWait(BRUNO_ELSEWHERE, minutes(1))).resolves.toBe(0);
  });

  it('blocks an IP after 20 failures, whatever the emails', async () => {
    for (let index = 0; index < 20; index += 1) {
      await limiter.recordFailure(
        { email: `user${String(index)}@acme.com`, ip: ANA.ip },
        minutes(0),
      );
    }

    await expect(limiter.secondsToWait(BRUNO_SAME_IP, minutes(1))).resolves.toBe(14 * 60);
    await expect(limiter.secondsToWait(BRUNO_ELSEWHERE, minutes(1))).resolves.toBe(0);
  });

  it('clears the failures of an email after a successful login, but not of its IP', async () => {
    await fail(ANA, 4, minutes(0));
    await limiter.recordSuccess(ANA);
    await fail(ANA, 4, minutes(1));

    await expect(limiter.secondsToWait(ANA, minutes(2))).resolves.toBe(0);

    for (let index = 0; index < 12; index += 1) {
      await limiter.recordFailure(
        { email: `user${String(index)}@acme.com`, ip: ANA.ip },
        minutes(2),
      );
    }

    // 4 + 4 + 12 failures from the IP: the success did not reset its count.
    await expect(limiter.secondsToWait(BRUNO_SAME_IP, minutes(3))).resolves.toBe(12 * 60);
  });

  it('drops the emails and IPs whose failures all left the window', async () => {
    await fail(ANA, 1, minutes(0));
    await fail(BRUNO_ELSEWHERE, 1, minutes(1));

    expect(limiter.trackedKeys).toBe(4);

    await fail(BRUNO_ELSEWHERE, 1, minutes(16));

    expect(limiter.trackedKeys).toBe(2);
  });

  it('forgets failures older than 15 minutes', async () => {
    await fail(ANA, 4, minutes(0));
    await fail(ANA, 4, minutes(16));

    await expect(limiter.secondsToWait(ANA, minutes(17))).resolves.toBe(0);
  });
});
