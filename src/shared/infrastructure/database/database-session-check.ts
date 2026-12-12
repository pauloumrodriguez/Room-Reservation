import type { PrismaClient } from '../../../generated/prisma/client';
import { DATABASE_LIMITS, type DatabaseLimits, SESSION_TIME_ZONE } from './prisma-client';

// What a session of the pool answers when asked about itself. The timeouts come in
// milliseconds, the unit PostgreSQL keeps them in.
export interface SessionSettings {
  timeZone: string;
  lockMs: number;
  statementMs: number;
  idleInTransactionMs: number;
}

type SessionLimits = Pick<DatabaseLimits, 'lockMs' | 'statementMs' | 'idleInTransactionMs'>;

export class WrongDatabaseSessionError extends Error {
  constructor(problems: readonly string[]) {
    super(
      `The database did not keep the session settings the API asked for: ` +
        `${problems.join(', ')}. DATABASE_URL must be a direct connection, not a pooled one.`,
    );
    this.name = 'WrongDatabaseSessionError';
  }
}

export function sessionProblemsOf(session: SessionSettings, limits: SessionLimits): string[] {
  const timeouts = [
    ['lock_timeout', session.lockMs, limits.lockMs],
    ['statement_timeout', session.statementMs, limits.statementMs],
    [
      'idle_in_transaction_session_timeout',
      session.idleInTransactionMs,
      limits.idleInTransactionMs,
    ],
  ] as const;

  return [
    ...(session.timeZone === SESSION_TIME_ZONE
      ? []
      : [`TimeZone is ${session.timeZone} and not ${SESSION_TIME_ZONE}`]),
    ...timeouts
      .filter(([, actual, asked]) => actual !== asked)
      .map(
        ([name, actual, asked]) => `${name} is ${String(actual)} ms and not ${String(asked)} ms`,
      ),
  ];
}

// Fails closed: with no answer about the session, the API does not start either.
export function assertExpectedSession(
  session: SessionSettings | undefined,
  limits: SessionLimits,
): void {
  if (session === undefined) {
    throw new Error('The database did not say which settings the session of the API has.');
  }

  const problems = sessionProblemsOf(session, limits);

  if (problems.length > 0) {
    throw new WrongDatabaseSessionError(problems);
  }
}

// Asked once, before the API listens. The pool asks for UTC and for its timeouts when it
// connects (prisma-client.ts), and a connection pooler in the way may drop what it was
// asked. Outside UTC every instant would be stored hours off, and without the timeouts a
// request could wait for a lock forever: the API does not serve like that.
export class DatabaseSessionCheck {
  private readonly limits: DatabaseLimits;

  constructor(
    private readonly prisma: Pick<PrismaClient, '$queryRaw'>,
    limits: Partial<DatabaseLimits> = {},
  ) {
    this.limits = { ...DATABASE_LIMITS, ...limits };
  }

  async verify(): Promise<void> {
    const [session] = await this.prisma.$queryRaw<SessionSettings[]>`
      SELECT current_setting('TimeZone') AS "timeZone",
             max(setting) FILTER (WHERE name = 'lock_timeout')::integer AS "lockMs",
             max(setting) FILTER (WHERE name = 'statement_timeout')::integer AS "statementMs",
             max(setting) FILTER (WHERE name = 'idle_in_transaction_session_timeout')::integer
               AS "idleInTransactionMs"
      FROM pg_settings
      WHERE name IN ('lock_timeout', 'statement_timeout', 'idle_in_transaction_session_timeout')`;

    assertExpectedSession(session, this.limits);
  }
}
