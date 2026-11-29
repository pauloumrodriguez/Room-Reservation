import type { Clock } from '../../../../shared/application/clock';
import type { BookingRepository } from '../../domain/booking.repository';
import { loadCompanyBooking } from '../load-company-booking';
import type { CancelBookingCommand } from './cancel-booking.command';

export class CancelBookingHandler {
  constructor(
    private readonly bookings: BookingRepository,
    private readonly clock: Clock,
  ) {}

  async execute(command: CancelBookingCommand): Promise<void> {
    const { actor, bookingId, expectedVersion } = command.data;

    const booking = await loadCompanyBooking(this.bookings, actor, bookingId);

    booking.cancel({ actor, expectedVersion, now: this.clock.now() });

    await this.bookings.save(booking);
  }
}
