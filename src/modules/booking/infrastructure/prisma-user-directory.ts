import type { TenantDatabase } from '../../../shared/infrastructure/database/tenant-database';
import type { UserDirectory } from '../application/ports/user-directory';
import type { UserSnapshot } from '../domain/booking-snapshots';

export class PrismaUserDirectory implements UserDirectory {
  constructor(private readonly database: TenantDatabase) {}

  // users_lock_for_booking() reads the users FOR SHARE, only inside the caller's company.
  // The BUILDING_ADMIN belongs to no company, so it can never be a guest and is left out.
  // The lock lasts until the transaction ends, so this is called inside the unit of work
  // of the command.
  async lockForBooking(userIds: readonly string[]): Promise<readonly UserSnapshot[]> {
    return await this.database.transaction(
      (tx) => tx.$queryRaw<UserSnapshot[]>`
        SELECT id, company_id AS "companyId", is_active AS "isActive"
        FROM users_lock_for_booking(${[...userIds]}::uuid[])`,
    );
  }
}
