import type { UserSnapshot } from '../../domain/booking-snapshots';

export interface UserDirectory {
  findByIds(userIds: readonly string[]): Promise<readonly UserSnapshot[]>;
}
