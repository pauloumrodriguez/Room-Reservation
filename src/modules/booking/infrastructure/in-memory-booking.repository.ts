import { Booking, type BookingState } from '../domain/booking';
import type { BookingRepository } from '../domain/booking.repository';
import type { TimeSlot } from '../domain/time-slot';

export class InMemoryBookingRepository implements BookingRepository {
  private readonly states = new Map<string, BookingState>();

  save(booking: Booking): Promise<void> {
    this.states.set(booking.id, booking.toState());
    return Promise.resolve();
  }

  findById(bookingId: string): Promise<Booking | undefined> {
    const state = this.states.get(bookingId);
    return Promise.resolve(state === undefined ? undefined : Booking.restore(state));
  }

  existsConfirmedOverlapping(
    roomId: string,
    slot: TimeSlot,
    excludedBookingId?: string,
  ): Promise<boolean> {
    const found = [...this.states.values()]
      .map((state) => Booking.restore(state))
      .some(
        (booking) =>
          booking.status === 'CONFIRMED' &&
          booking.roomId === roomId &&
          booking.id !== excludedBookingId &&
          booking.slot.overlaps(slot),
      );

    return Promise.resolve(found);
  }
}
