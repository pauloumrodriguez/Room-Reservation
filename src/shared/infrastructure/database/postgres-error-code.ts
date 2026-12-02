import { Prisma } from '../../../generated/prisma/client';

export const EXCLUSION_VIOLATION = '23P01';
export const UNIQUE_VIOLATION = '23505';

// Prisma has no error code of its own for some PostgreSQL errors, such as a
// violated EXCLUDE constraint. It wraps them, and the SQLSTATE stays in the
// error of the driver adapter.
export function postgresErrorCode(error: unknown): string | undefined {
  const code = driverCauseOf(error)?.originalCode;

  return typeof code === 'string' ? code : undefined;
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
