import type { PrismaClient } from '../../src/generated/prisma/client';

export interface BookingRow {
  id: string;
  companyId: string;
  organizerId: string;
  roomId: string;
  title?: string;
  // UTC instants, such as '2026-12-01T14:00:00Z'.
  start: string;
  end: string;
  cancelled?: boolean;
  guestIds?: string[];
}

// Writes bookings straight into the tables, as the superuser, to arrange what the
// readers under test will find. The booking rules are not the point here.
export async function insertBookings(prisma: PrismaClient, rows: BookingRow[]): Promise<void> {
  await prisma.booking.createMany({
    data: rows.map((row) => ({
      id: row.id,
      companyId: row.companyId,
      organizerId: row.organizerId,
      roomId: row.roomId,
      title: row.title ?? 'Weekly sync',
      startTime: new Date(row.start),
      endTime: new Date(row.end),
      status: row.cancelled === true ? ('CANCELLED' as const) : ('CONFIRMED' as const),
      cancelledAt: row.cancelled === true ? new Date(row.start) : null,
    })),
  });

  await prisma.bookingGuest.createMany({
    data: rows.flatMap((row) =>
      (row.guestIds ?? []).map((userId) => ({
        bookingId: row.id,
        userId,
        companyId: row.companyId,
      })),
    ),
  });
}
