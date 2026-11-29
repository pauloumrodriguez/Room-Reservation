import type { Booking } from '../domain/booking';
import type { BookingActor } from '../domain/booking-actor';
import type { BookingRepository } from '../domain/booking.repository';
import { BookingNotFoundError } from '../domain/errors/booking-not-found.error';

export async function loadCompanyBooking(
  bookings: BookingRepository,
  actor: BookingActor,
  bookingId: string,
): Promise<Booking> {
  const booking = await bookings.findById(bookingId);

  // A booking of another company answers exactly like one that does not exist.
  if (booking?.companyId !== actor.companyId) {
    throw new BookingNotFoundError();
  }

  return booking;
}
