import { Prisma } from '../../../generated/prisma/client';
import { postgresErrorCode } from './postgres-error-code';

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
