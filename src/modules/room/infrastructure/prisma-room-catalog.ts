import type { Prisma } from '../../../generated/prisma/client';
import type { TenantDatabase } from '../../../shared/infrastructure/database/tenant-database';
import type { RoomCatalog, RoomFilter, RoomView } from '../application/ports/room-catalog';

const ROOM_VIEW = { id: true, name: true, capacity: true, isActive: true } as const;

// Every user reads every room: the rooms_select policy lets all of them through.
export class PrismaRoomCatalog implements RoomCatalog {
  constructor(private readonly database: TenantDatabase) {}

  async findById(roomId: string): Promise<RoomView | undefined> {
    const row = await this.database.transaction((tx) =>
      tx.room.findUnique({ where: { id: roomId }, select: ROOM_VIEW }),
    );

    return row ?? undefined;
  }

  async list(filter: RoomFilter): Promise<RoomView[]> {
    const where: Prisma.RoomWhereInput = {};

    if (!filter.includeInactive) {
      where.isActive = true;
    }

    if (filter.minCapacity !== undefined) {
      where.capacity = { gte: filter.minCapacity };
    }

    return await this.database.transaction((tx) =>
      tx.room.findMany({ where, select: ROOM_VIEW, orderBy: { name: 'asc' } }),
    );
  }
}
