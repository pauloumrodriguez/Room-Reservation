import type { BookingRepository } from './booking.repository';
import { BookingConflictError } from './errors/booking-conflict.error';
import type { TimeSlot } from './time-slot';

export class BookingConflictChecker {
  constructor(private readonly bookings: BookingRepository) {}

  async assertNoConflict(
    roomId: string,
    slot: TimeSlot,
    excludedBookingId?: string,
  ): Promise<void> {
    const hasConflict = await this.bookings.existsConfirmedOverlapping(
      roomId,
      slot,
      excludedBookingId,
    );

    if (hasConflict) {
      throw new BookingConflictError();
    }
  }
}
