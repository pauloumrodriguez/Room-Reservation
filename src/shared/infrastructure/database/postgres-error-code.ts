import { Prisma } from '../../../generated/prisma/client';

export const CHECK_VIOLATION = '23514';
export const EXCLUSION_VIOLATION = '23P01';
export const UNIQUE_VIOLATION = '23505';

// lock_timeout and statement_timeout, as PostgreSQL reports them.
const LOCK_NOT_AVAILABLE = '55P03';
const QUERY_CANCELED = '57014';
// Two transactions waited for each other and PostgreSQL ended one of them, or it could
// not run a transaction as if it were alone.
const DEADLOCK_DETECTED = '40P01';
const SERIALIZATION_FAILURE = '40001';
// Prisma closed a transaction that outlived its limit, or found no free connection to
// start one in the time it had.
const TRANSACTION_API_ERROR = 'P2028';
// The name Prisma gives to the two errors of class 40 above.
const TRANSACTION_CONFLICT = 'P2034';

// Prisma has no error code of its own for some PostgreSQL errors, such as a
// violated EXCLUDE constraint. It wraps them, and the SQLSTATE stays in the
// error of the driver adapter.
export function postgresErrorCode(error: unknown): string | undefined {
  const code = driverCauseOf(error)?.originalCode;

  return typeof code === 'string' ? code : undefined;
}

const WORTH_RETRYING_STATES: readonly string[] = [
  LOCK_NOT_AVAILABLE,
  QUERY_CANCELED,
  DEADLOCK_DETECTED,
  SERIALIZATION_FAILURE,
];

// Whether the database gave up because of time or of another transaction in its way,
// and not because of what was asked: the same request may well succeed a moment later.
export function isWorthRetrying(error: unknown): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) {
    return false;
  }

  const sqlState = postgresErrorCode(error);

  return (
    error.code === TRANSACTION_API_ERROR ||
    error.code === TRANSACTION_CONFLICT ||
    (sqlState !== undefined && WORTH_RETRYING_STATES.includes(sqlState))
  );
}

// Which unique index refused a duplicate value, such as users_email_uq. The name
// tells which rule was broken, without a SELECT that could race with another request.
export function violatedUniqueIndex(error: unknown): string | undefined {
  const cause = driverCauseOf(error);

  if (cause?.originalCode !== UNIQUE_VIOLATION) {
    return undefined;
  }

  const { constraint } = cause;

  if (typeof constraint !== 'object' || constraint === null || !('index' in constraint)) {
    return undefined;
  }

  return typeof constraint.index === 'string' ? constraint.index : undefined;
}

// Which of the given CHECK constraints refused a row, such as rooms_name_ck. For a
// CHECK the driver adapter keeps no constraint field, only the message, written in the
// language of the server (lc_messages). Its wording and its quotes change with that
// language, the name of the constraint does not, so the name is searched for as a
// whole word instead of being parsed out of an English sentence.
export function violatedCheckConstraint<Name extends string>(
  error: unknown,
  names: readonly Name[],
): Name | undefined {
  const cause = driverCauseOf(error);

  if (cause?.originalCode !== CHECK_VIOLATION || typeof cause.originalMessage !== 'string') {
    return undefined;
  }

  const words = new Set(cause.originalMessage.split(/[^A-Za-z0-9_]+/));

  return names.find((name) => words.has(name));
}

function driverCauseOf(error: unknown): Record<string, unknown> | undefined {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) {
    return undefined;
  }

  const driverError = error.meta?.driverAdapterError;

  if (typeof driverError !== 'object' || driverError === null || !('cause' in driverError)) {
    return undefined;
  }

  const { cause } = driverError;

  return typeof cause === 'object' && cause !== null
    ? (cause as Record<string, unknown>)
    : undefined;
}
