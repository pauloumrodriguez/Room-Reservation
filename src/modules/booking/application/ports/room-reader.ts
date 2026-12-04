import type { RoomSnapshot } from '../../domain/booking-snapshots';

export interface RoomReader {
  // Reads the room a booking is written to and locks it until the transaction ends, so
  // the room cannot be deactivated or made smaller between this read and the save.
  // Bookings of the same room do not wait for each other: only changes to the room do.
  lockForBooking(roomId: string): Promise<RoomSnapshot | undefined>;
}
