import type { Booking } from './booking';
import type { TimeSlot } from './time-slot';

export interface BookingRepository {
  save(booking: Booking): Promise<void>;

  existsConfirmedOverlapping(
    roomId: string,
    slot: TimeSlot,
    excludedBookingId?: string,
  ): Promise<boolean>;
}
