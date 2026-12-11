import type { TenantDatabase } from '../../../shared/infrastructure/database/tenant-database';
import type {
  AvailabilityReader,
  GridRoom,
  OccupiedInterval,
} from '../application/ports/availability-reader';

const GRID_ROOM = { id: true, name: true, capacity: true, isActive: true } as const;

interface OccupancyRow {
  roomId: string;
  startTime: Date;
  endTime: Date;
  bookingId: string | null;
  title: string | null;
  organizerId: string | null;
  organizerName: string | null;
  guestCount: number;
}

// The times come from the room_occupancy view, which shows every company's bookings
// but no id, title or company. The summary comes from a join with bookings that only
// matches the company asked for, and the RLS policy of bookings stands behind it: even
// a wrong detailsCompanyId cannot bring back another company's booking. The EXCLUDE
// constraint allows a single CONFIRMED booking per room and start time, so the room
// and the start time are enough to find it.
// A booking that occupies the window started less than a day before it: no booking is
// longer than that (bookings_max_duration_ck). With a bound on each side of the start,
// the index on (room_id, start_time) reads the days asked for, not the history of the room.
export class PrismaAvailabilityReader implements AvailabilityReader {
  constructor(private readonly database: TenantDatabase) {}

  async findRoom(roomId: string): Promise<GridRoom | undefined> {
    const row = await this.database.transaction((tx) =>
      tx.room.findUnique({ where: { id: roomId }, select: GRID_ROOM }),
    );

    return row ?? undefined;
  }

  async listActiveRooms(): Promise<GridRoom[]> {
    return await this.database.transaction((tx) =>
      tx.room.findMany({ where: { isActive: true }, select: GRID_ROOM, orderBy: { name: 'asc' } }),
    );
  }

  async findOccupancy(
    roomIds: readonly string[],
    from: Date,
    to: Date,
    detailsCompanyId: string | null,
  ): Promise<OccupiedInterval[]> {
    if (roomIds.length === 0) {
      return [];
    }

    const rows = await this.database.transaction(
      (tx) => tx.$queryRaw<OccupancyRow[]>`
        SELECT o.room_id AS "roomId", o.start_time AS "startTime", o.end_time AS "endTime",
               b.id AS "bookingId", b.title, u.id AS "organizerId", u.name AS "organizerName",
               (SELECT count(*)::integer FROM booking_guests g
                WHERE g.booking_id = b.id) AS "guestCount"
        FROM room_occupancy o
        LEFT JOIN bookings b
          ON b.room_id = o.room_id
         AND b.start_time = o.start_time
         AND b.status = 'CONFIRMED'
         AND b.company_id = ${detailsCompanyId}::uuid
        LEFT JOIN users u ON u.id = b.organizer_id
        WHERE o.room_id = ANY(${[...roomIds]}::uuid[])
          AND o.start_time < ${to}::timestamptz
          AND o.start_time > ${from}::timestamptz - interval '1 day'
          AND o.end_time > ${from}::timestamptz
        ORDER BY o.start_time, o.room_id`,
    );

    return rows.map(toInterval);
  }
}

function toInterval(row: OccupancyRow): OccupiedInterval {
  const { roomId, startTime, endTime, bookingId, title, organizerId, organizerName } = row;
  const hasSummary =
    bookingId !== null && title !== null && organizerId !== null && organizerName !== null;

  return {
    roomId,
    startTime,
    endTime,
    booking: hasSummary
      ? {
          id: bookingId,
          title,
          organizer: { id: organizerId, name: organizerName },
          guestCount: row.guestCount,
        }
      : null,
  };
}
