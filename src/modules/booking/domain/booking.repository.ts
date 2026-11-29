import type { Booking } from './booking';
import type { TimeSlot } from './time-slot';

export interface BookingRepository {
  save(booking: Booking): Promise<void>;

  findById(bookingId: string): Promise<Booking | undefined>;

  existsConfirmedOverlapping(
    roomId: string,
    slot: TimeSlot,
    excludedBookingId?: string,
  ): Promise<boolean>;
}
