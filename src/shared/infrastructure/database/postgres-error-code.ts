import { Prisma } from '../../../generated/prisma/client';

export const EXCLUSION_VIOLATION = '23P01';

// Prisma has no error code of its own for some PostgreSQL errors, such as a
// violated EXCLUDE constraint. It wraps them, and the SQLSTATE stays in the
// error of the driver adapter.
export function postgresErrorCode(error: unknown): string | undefined {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) {
    return undefined;
  }

  const driverError = error.meta?.driverAdapterError;

  if (typeof driverError !== 'object' || driverError === null || !('cause' in driverError)) {
    return undefined;
  }

  const { cause } = driverError;

  if (typeof cause !== 'object' || cause === null || !('originalCode' in cause)) {
    return undefined;
  }

  return typeof cause.originalCode === 'string' ? cause.originalCode : undefined;
}
