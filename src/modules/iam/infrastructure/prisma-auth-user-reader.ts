import type { UserRole } from '../../../shared/domain/user-role';
import type { TenantDatabase } from '../../../shared/infrastructure/database/tenant-database';
import type {
  AuthUser,
  AuthUserReader,
  AuthUserWithPassword,
} from '../application/ports/auth-user-reader';

interface AuthUserRow {
  id: string;
  companyId: string | null;
  role: UserRole;
  userActive: boolean;
  companyActive: boolean;
}

interface AuthUserWithPasswordRow extends AuthUserRow {
  passwordHash: string;
}

// Before login nobody is identified, so RLS shows no user. These two SECURITY
// DEFINER functions of the migration are the only way to read one at this point.
export class PrismaAuthUserReader implements AuthUserReader {
  constructor(private readonly database: TenantDatabase) {}

  async findByEmail(email: string): Promise<AuthUserWithPassword | undefined> {
    const [row] = await this.database.anonymousTransaction(
      (tx) => tx.$queryRaw<AuthUserWithPasswordRow[]>`
        SELECT id::text, company_id::text AS "companyId", role::text,
               password_hash AS "passwordHash",
               user_active AS "userActive", company_active AS "companyActive"
        FROM auth_find_user_by_email(${email})`,
    );

    return row === undefined ? undefined : { ...toAuthUser(row), passwordHash: row.passwordHash };
  }

  async findById(userId: string): Promise<AuthUser | undefined> {
    const [row] = await this.database.anonymousTransaction(
      (tx) => tx.$queryRaw<AuthUserRow[]>`
        SELECT id::text, company_id::text AS "companyId", role::text,
               user_active AS "userActive", company_active AS "companyActive"
        FROM auth_find_user_by_id(${userId}::uuid)`,
    );

    return row === undefined ? undefined : toAuthUser(row);
  }
}

function toAuthUser(row: AuthUserRow): AuthUser {
  return {
    id: row.id,
    companyId: row.companyId,
    role: row.role,
    isActive: row.userActive && row.companyActive,
  };
}
