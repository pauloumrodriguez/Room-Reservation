import type { UserSnapshot } from '../../domain/booking-snapshots';

export interface UserDirectory {
  // The people of the caller's company among the given ids, held until the transaction
  // ends: none of them can be deactivated before the booking that names them commits.
  lockForBooking(userIds: readonly string[]): Promise<readonly UserSnapshot[]>;
}
