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

  // Confirmed bookings that start after now: the ones a cascade may still change. They
  // stay held until the transaction ends, so no edit is saved over what the cascade does.
  findUpcomingOfCompany(companyId: string, now: Date): Promise<Booking[]>;

  findUpcomingInvolving(userId: string, now: Date): Promise<Booking[]>;
}
