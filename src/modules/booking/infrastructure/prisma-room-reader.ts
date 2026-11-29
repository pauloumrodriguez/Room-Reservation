import type { TenantDatabase } from '../../../shared/infrastructure/database/tenant-database';
import type { RoomReader } from '../application/ports/room-reader';
import type { RoomSnapshot } from '../domain/booking-snapshots';

export class PrismaRoomReader implements RoomReader {
  constructor(private readonly database: TenantDatabase) {}

  async findById(roomId: string): Promise<RoomSnapshot | undefined> {
    const room = await this.database.transaction((tx) =>
      tx.room.findUnique({
        where: { id: roomId },
        select: { id: true, capacity: true, isActive: true },
      }),
    );

    return room ?? undefined;
  }
}
