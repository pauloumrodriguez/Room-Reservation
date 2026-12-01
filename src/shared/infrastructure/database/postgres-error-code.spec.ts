import { Prisma } from '../../../generated/prisma/client';
import { postgresErrorCode, violatedUniqueIndex } from './postgres-error-code';

function prismaError(meta?: Record<string, unknown>): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError('Database error.', {
    code: 'P2039',
    clientVersion: Prisma.prismaVersion.client,
    meta,
  });
}

describe('postgresErrorCode', () => {
  it('returns the SQLSTATE that Prisma received from PostgreSQL', () => {
    const error = prismaError({
      driverAdapterError: { cause: { originalCode: '23P01', kind: 'postgres' } },
    });

    expect(postgresErrorCode(error)).toBe('23P01');
  });

  it('returns undefined for a Prisma error that did not come from the driver', () => {
    expect(postgresErrorCode(prismaError())).toBeUndefined();
  });

  it('returns undefined for any other error', () => {
    expect(postgresErrorCode(new Error('23P01'))).toBeUndefined();
  });
});

describe('violatedUniqueIndex', () => {
  it('names the unique index that a duplicate value ran into', () => {
    const error = prismaError({
      driverAdapterError: {
        cause: { originalCode: '23505', constraint: { index: 'users_email_uq' } },
      },
    });

    expect(violatedUniqueIndex(error)).toBe('users_email_uq');
  });

  it('returns undefined for any other database error', () => {
    const error = prismaError({
      driverAdapterError: { cause: { originalCode: '23P01', constraint: { index: 'x' } } },
    });

    expect(violatedUniqueIndex(error)).toBeUndefined();
  });

  it('returns undefined for an error that is not from Prisma', () => {
    expect(violatedUniqueIndex(new Error('users_email_uq'))).toBeUndefined();
  });
});
