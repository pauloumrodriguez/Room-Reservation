import { PrismaPg } from '@prisma/adapter-pg';

import { PrismaClient } from '../../../generated/prisma/client';

const DEFAULT_MAX_CONNECTIONS = 10;

// The driver sends and reads instants without an offset: they are only right while the
// session is in this time zone.
export const SESSION_TIME_ZONE = 'UTC';

// How long the API waits on the database before it gives up, in milliseconds. They are
// fixed here, not left to the defaults of whatever database the API is pointed at.
export interface DatabaseLimits {
  // Waiting for a row or a table another transaction holds.
  lockMs: number;
  // Any single statement, whatever it waits for.
  statementMs: number;
  // A transaction left open with nothing running: its connection and locks are taken back.
  idleInTransactionMs: number;
  // Waiting for a free connection of the pool to start a transaction.
  connectionWaitMs: number;
  // A whole transaction, from the first statement to the commit.
  transactionMs: number;
}

export const DATABASE_LIMITS: DatabaseLimits = {
  lockMs: 3_000,
  statementMs: 5_000,
  idleInTransactionMs: 15_000,
  connectionWaitMs: 3_000,
  transactionMs: 10_000,
};

export interface PrismaClientOptions {
  maxConnections?: number;
  // Only the tests shorten a limit, so that they do not wait for the real one.
  limits?: Partial<DatabaseLimits>;
}

// What every connection asks the database for when it opens. All of it goes in the one
// startup parameter options: some proxies in front of PostgreSQL, such as the one of
// Neon, pass that one on and silently drop the others.
export function sessionOptions(limits: DatabaseLimits): string {
  return [
    `TimeZone=${SESSION_TIME_ZONE}`,
    `lock_timeout=${String(limits.lockMs)}`,
    `statement_timeout=${String(limits.statementMs)}`,
    `idle_in_transaction_session_timeout=${String(limits.idleInTransactionMs)}`,
  ]
    .map((setting) => `-c ${setting}`)
    .join(' ');
}

// The one place that opens the connection pool of the API. The API, the seed script
// and the integration tests all build their client here, so the three of them reach
// the database in the same way.
// Every connection is born in UTC and with the limits above, whatever the defaults of
// the database. DatabaseSessionCheck confirms it before the API listens.
export function createPrismaClient(
  databaseUrl: string,
  options: PrismaClientOptions = {},
): PrismaClient {
  const limits = { ...DATABASE_LIMITS, ...options.limits };
  const adapter = new PrismaPg({
    connectionString: databaseUrl,
    max: options.maxConnections ?? DEFAULT_MAX_CONNECTIONS,
    options: sessionOptions(limits),
  });

  return new PrismaClient({
    adapter,
    transactionOptions: { maxWait: limits.connectionWaitMs, timeout: limits.transactionMs },
  });
}
