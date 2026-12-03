import type { TenantDatabase } from '../../../shared/infrastructure/database/tenant-database';
import type { UpcomingRoomBookings } from '../application/ports/upcoming-room-bookings';

interface CountRow {
  count: number;
}

// The building admin cannot read any booking under RLS. Both counts go through the
// access points made for them, the room_occupancy view and the
// room_bookings_over_capacity function, and only a number comes back (docs/04, 6.4).
export class PrismaUpcomingRoomBookings implements UpcomingRoomBookings {
  constructor(private readonly database: TenantDatabase) {}

  async countUpcoming(roomId: string, after: Date): Promise<number> {
    const rows = await this.database.transaction(
      (tx) => tx.$queryRaw<CountRow[]>`
        SELECT count(*)::integer AS "count"
        FROM room_occupancy
        WHERE room_id = ${roomId}::uuid AND start_time > ${after}::timestamptz`,
    );

    return rows[0]?.count ?? 0;
  }

  async countOverCapacity(roomId: string, capacity: number, after: Date): Promise<number> {
    const rows = await this.database.transaction(
      (tx) => tx.$queryRaw<CountRow[]>`
        SELECT room_bookings_over_capacity(${roomId}::uuid, ${capacity}::integer,
                                           ${after}::timestamptz) AS "count"`,
    );

    return rows[0]?.count ?? 0;
  }
}
