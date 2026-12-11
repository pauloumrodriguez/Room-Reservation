import {
  assertExpectedSession,
  type SessionSettings,
  sessionProblemsOf,
  WrongDatabaseSessionError,
} from './database-session-check';
import { DATABASE_LIMITS } from './prisma-client';

const AS_ASKED: SessionSettings = {
  timeZone: 'UTC',
  lockMs: 3_000,
  statementMs: 5_000,
  idleInTransactionMs: 15_000,
};

describe('sessionProblemsOf', () => {
  it('finds nothing wrong with a session born as the API asked', () => {
    expect(sessionProblemsOf(AS_ASKED, DATABASE_LIMITS)).toEqual([]);
  });

  it.each<[Partial<SessionSettings>, string]>([
    [{ timeZone: 'America/Sao_Paulo' }, 'TimeZone is America/Sao_Paulo and not UTC'],
    [{ lockMs: 0 }, 'lock_timeout is 0 ms and not 3000 ms'],
    [{ statementMs: 30_000 }, 'statement_timeout is 30000 ms and not 5000 ms'],
    [{ idleInTransactionMs: 0 }, 'idle_in_transaction_session_timeout is 0 ms and not 15000 ms'],
  ])('refuses a session with %j', (setting, problem) => {
    expect(sessionProblemsOf({ ...AS_ASKED, ...setting }, DATABASE_LIMITS)).toEqual([problem]);
  });

  it('compares with the limits it is given', () => {
    const limits = { ...DATABASE_LIMITS, lockMs: 200 };

    expect(sessionProblemsOf({ ...AS_ASKED, lockMs: 200 }, limits)).toEqual([]);
    expect(sessionProblemsOf(AS_ASKED, limits)).toEqual(['lock_timeout is 3000 ms and not 200 ms']);
  });
});

describe('assertExpectedSession', () => {
  it('lets through a session born as the API asked', () => {
    expect(() => {
      assertExpectedSession(AS_ASKED, DATABASE_LIMITS);
    }).not.toThrow();
  });

  it('refuses any other session, naming everything that is wrong with it', () => {
    const untouched: SessionSettings = {
      timeZone: 'America/Sao_Paulo',
      lockMs: 0,
      statementMs: 0,
      idleInTransactionMs: 0,
    };

    expect(() => {
      assertExpectedSession(untouched, DATABASE_LIMITS);
    }).toThrow(WrongDatabaseSessionError);
    expect(() => {
      assertExpectedSession(untouched, DATABASE_LIMITS);
    }).toThrow(
      'The database did not keep the session settings the API asked for: TimeZone is ' +
        'America/Sao_Paulo and not UTC, lock_timeout is 0 ms and not 3000 ms, statement_timeout ' +
        'is 0 ms and not 5000 ms, idle_in_transaction_session_timeout is 0 ms and not 15000 ms. ' +
        'DATABASE_URL must be a direct connection, not a pooled one.',
    );
  });

  it('refuses to go on when the database tells nothing about the session', () => {
    expect(() => {
      assertExpectedSession(undefined, DATABASE_LIMITS);
    }).toThrow('The database did not say which settings the session of the API has.');
  });
});
