import { Prisma } from '../../../generated/prisma/client';
import {
  postgresErrorCode,
  isWorthRetrying,
  violatedCheckConstraint,
  violatedUniqueIndex,
} from './postgres-error-code';

function prismaError(
  meta?: Record<string, unknown>,
  code = 'P2039',
): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError('Database error.', {
    code,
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

describe('violatedCheckConstraint', () => {
  const ROOM_CHECKS = ['rooms_name_ck', 'rooms_capacity_ck'] as const;

  const checkViolation = (originalMessage: string) =>
    prismaError({ driverAdapterError: { cause: { originalCode: '23514', originalMessage } } });

  it('names the CHECK constraint that refused a row', () => {
    const error = checkViolation(
      'new row for relation "rooms" violates check constraint "rooms_capacity_ck"',
    );

    expect(violatedCheckConstraint(error, ROOM_CHECKS)).toBe('rooms_capacity_ck');
  });

  // The message comes in the language of the server (lc_messages), with its own
  // wording and quotes. Only the name of the constraint stays the same.
  it.each([
    'a nova linha da relação "rooms" viola a restrição de verificação "rooms_name_ck"',
    'neue Zeile für Relation »rooms« verletzt Check-Constraint »rooms_name_ck«',
  ])('finds the name in a message in another language: %s', (message) => {
    expect(violatedCheckConstraint(checkViolation(message), ROOM_CHECKS)).toBe('rooms_name_ck');
  });

  it('does not take a constraint for another whose name contains it', () => {
    const error = checkViolation(
      'new row for relation "rooms" violates check constraint "rooms_name_ck_v2"',
    );

    expect(violatedCheckConstraint(error, ROOM_CHECKS)).toBeUndefined();
  });

  it('returns undefined for a CHECK that is not one of the given names', () => {
    const error = checkViolation(
      'new row for relation "bookings" violates check constraint "bookings_version_ck"',
    );

    expect(violatedCheckConstraint(error, ROOM_CHECKS)).toBeUndefined();
  });

  it('returns undefined for any other database error, even if it names the constraint', () => {
    const error = prismaError({
      driverAdapterError: {
        cause: { originalCode: '23505', originalMessage: 'duplicate key "rooms_name_ck"' },
      },
    });

    expect(violatedCheckConstraint(error, ROOM_CHECKS)).toBeUndefined();
  });

  it('returns undefined for an error that is not from Prisma', () => {
    expect(violatedCheckConstraint(new Error('rooms_name_ck'), ROOM_CHECKS)).toBeUndefined();
  });
});

describe('isWorthRetrying', () => {
  it.each([
    ['a lock another transaction did not release', '55P03'],
    ['a statement the database cancelled', '57014'],
    ['two transactions that waited for each other', '40P01'],
    ['a transaction that could not be serialized', '40001'],
  ])('is true for %s', (_case, sqlState) => {
    const error = prismaError({ driverAdapterError: { cause: { originalCode: sqlState } } });

    expect(isWorthRetrying(error)).toBe(true);
  });

  it('is true for a transaction Prisma closed, or could not start, in the time it had', () => {
    expect(isWorthRetrying(prismaError(undefined, 'P2028'))).toBe(true);
  });

  it('is true for a transaction Prisma says a deadlock or a write conflict ended', () => {
    expect(isWorthRetrying(prismaError(undefined, 'P2034'))).toBe(true);
  });

  it('is false for a database error that trying again would not fix', () => {
    const error = prismaError({ driverAdapterError: { cause: { originalCode: '23505' } } });

    expect(isWorthRetrying(error)).toBe(false);
  });

  it('is false for any other error', () => {
    expect(isWorthRetrying(new Error('P2028'))).toBe(false);
  });
});
