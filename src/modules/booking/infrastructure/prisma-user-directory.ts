import type { TenantDatabase } from '../../../shared/infrastructure/database/tenant-database';
import type { UserDirectory } from '../application/ports/user-directory';
import type { UserSnapshot } from '../domain/booking-snapshots';

export class PrismaUserDirectory implements UserDirectory {
  constructor(private readonly database: TenantDatabase) {}

  // RLS already limits the result to the caller's company. The BUILDING_ADMIN
  // belongs to no company, so it can never be a guest and is left out.
  async findByIds(userIds: readonly string[]): Promise<readonly UserSnapshot[]> {
    const users = await this.database.transaction((tx) =>
      tx.user.findMany({
        where: { id: { in: [...userIds] } },
        select: { id: true, companyId: true, isActive: true },
      }),
    );

    return users.flatMap(({ id, companyId, isActive }) =>
      companyId === null ? [] : [{ id, companyId, isActive }],
    );
  }
}
