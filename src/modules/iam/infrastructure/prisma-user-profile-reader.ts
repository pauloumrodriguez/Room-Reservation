import type { TenantDatabase } from '../../../shared/infrastructure/database/tenant-database';
import type { UserProfile, UserProfileReader } from '../application/ports/user-profile-reader';

// Runs in the caller's tenant transaction: RLS only shows users of their own company,
// or every user to the BUILDING_ADMIN.
export class PrismaUserProfileReader implements UserProfileReader {
  constructor(private readonly database: TenantDatabase) {}

  async findById(userId: string): Promise<UserProfile | undefined> {
    const user = await this.database.transaction((tx) =>
      tx.user.findUnique({
        where: { id: userId },
        select: { id: true, name: true, email: true, role: true, companyId: true },
      }),
    );

    return user ?? undefined;
  }
}
