import type { BookingRepository } from '../domain/booking.repository';

// What happens to the bookings when a company or a user is deactivated. The IAM module
// calls it through its UpcomingBookingsReleaser port, inside its own transaction; the
// rules of what may still change stay in the Booking aggregate.
export class ReleaseUpcomingBookings {
  constructor(private readonly bookings: BookingRepository) {}

  async withdrawUpcomingOfCompany(companyId: string, now: Date): Promise<void> {
    for (const booking of await this.bookings.findUpcomingOfCompany(companyId, now)) {
      if (booking.withdraw(now)) {
        await this.bookings.save(booking);
      }
    }
  }

  async releaseUser(userId: string, now: Date): Promise<void> {
    for (const booking of await this.bookings.findUpcomingInvolving(userId, now)) {
      const changed =
        booking.organizerId === userId ? booking.withdraw(now) : booking.removeGuest(userId, now);

      if (changed) {
        await this.bookings.save(booking);
      }
    }
  }
}
