import type { Booking } from '../domain/booking';
import type { BookingRepository } from '../domain/booking.repository';
import type { TimeSlot } from '../domain/time-slot';

export class InMemoryBookingRepository implements BookingRepository {
  private readonly bookings = new Map<string, Booking>();

  save(booking: Booking): Promise<void> {
    this.bookings.set(booking.id, booking);
    return Promise.resolve();
  }

  findById(bookingId: string): Promise<Booking | undefined> {
    return Promise.resolve(this.bookings.get(bookingId));
  }

  existsConfirmedOverlapping(
    roomId: string,
    slot: TimeSlot,
    excludedBookingId?: string,
  ): Promise<boolean> {
    const found = [...this.bookings.values()].some(
      (booking) =>
        booking.status === 'CONFIRMED' &&
        booking.roomId === roomId &&
        booking.id !== excludedBookingId &&
        booking.slot.overlaps(slot),
    );

    return Promise.resolve(found);
  }
}
