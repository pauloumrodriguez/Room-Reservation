import type { UserRole } from '../../../shared/domain/user-role';
import { violatedUniqueIndex } from '../../../shared/infrastructure/database/postgres-error-code';
import type { TenantDatabase } from '../../../shared/infrastructure/database/tenant-database';
import { EmailAlreadyInUseError } from '../domain/errors/email-already-in-use.error';
import { User } from '../domain/user';
import type { UserRepository } from '../domain/user.repository';
import { companyUserFields } from './company-user-row';

// The unique index on lower(email) covers every user ever created, of every company.
// A company admin cannot SELECT users of other companies (RLS), so only the index
// can tell that an email is taken.
const EMAIL_INDEX = 'users_email_uq';

// A tenant has no SELECT on users.password_hash, and Prisma reads back every column of
// the row it writes unless told which ones: a write always names what it returns.
const ID_ONLY = { id: true } as const;

const USER_FIELDS = {
  id: true,
  companyId: true,
  name: true,
  email: true,
  role: true,
  isActive: true,
  deactivatedAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

interface UserRow {
  id: string;
  companyId: string | null;
  name: string;
  email: string;
  role: UserRole;
  isActive: boolean;
  deactivatedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export class PrismaUserRepository implements UserRepository {
  constructor(private readonly database: TenantDatabase) {}

  async add(user: User, passwordHash: string): Promise<void> {
    try {
      await this.database.transaction((tx) =>
        tx.user.create({ data: { ...user.toState(), passwordHash }, select: ID_ONLY }),
      );
    } catch (error) {
      if (violatedUniqueIndex(error) === EMAIL_INDEX) {
        throw new EmailAlreadyInUseError();
      }

      throw error;
    }
  }

  // An UPDATE that RLS does not allow touches no row, and Prisma then throws: the
  // change is refused, never lost in silence.
  async save(user: User): Promise<void> {
    const { isActive, deactivatedAt, updatedAt } = user.toState();

    await this.database.transaction((tx) =>
      tx.user.update({
        where: { id: user.id },
        data: { isActive, deactivatedAt, updatedAt },
        select: ID_ONLY,
      }),
    );
  }

  async findById(companyId: string, userId: string): Promise<User | undefined> {
    const row = await this.database.transaction((tx) =>
      tx.user.findFirst({ where: { id: userId, companyId }, select: USER_FIELDS }),
    );

    return row === null ? undefined : restore(row);
  }

  async findActiveOfCompany(companyId: string): Promise<User[]> {
    const rows = await this.database.transaction((tx) =>
      tx.user.findMany({
        where: { companyId, isActive: true },
        select: USER_FIELDS,
        orderBy: { id: 'asc' },
      }),
    );

    return rows.map(restore);
  }
}

function restore(row: UserRow): User {
  return User.restore({ ...row, ...companyUserFields(row) });
}
