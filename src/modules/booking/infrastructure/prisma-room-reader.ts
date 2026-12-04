import type { TenantDatabase } from '../../../shared/infrastructure/database/tenant-database';
import type { RoomReader } from '../application/ports/room-reader';
import type { RoomSnapshot } from '../domain/booking-snapshots';

export class PrismaRoomReader implements RoomReader {
  constructor(private readonly database: TenantDatabase) {}

  // room_lock_for_booking() reads the room FOR SHARE. The lock lasts until the
  // transaction ends, so this is called inside the unit of work of the command.
  async lockForBooking(roomId: string): Promise<RoomSnapshot | undefined> {
    const rows = await this.database.transaction(
      (tx) => tx.$queryRaw<RoomSnapshot[]>`
        SELECT id, capacity, is_active AS "isActive"
        FROM room_lock_for_booking(${roomId}::uuid)`,
    );

    return rows[0];
  }
}
