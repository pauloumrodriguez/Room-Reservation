import type { Clock } from '../../../../shared/application/clock';
import type { UnitOfWork } from '../../../../shared/application/unit-of-work';
import type { BookingRepository } from '../../domain/booking.repository';
import { loadCompanyBooking } from '../load-company-booking';
import type { CancelBookingCommand } from './cancel-booking.command';

// Cancelling never locks the room: freeing a time slot cannot break a rule of the room.
export class CancelBookingHandler {
  constructor(
    private readonly unitOfWork: UnitOfWork,
    private readonly bookings: BookingRepository,
    private readonly clock: Clock,
  ) {}

  async execute(command: CancelBookingCommand): Promise<void> {
    const { actor, bookingId, expectedVersion } = command.data;

    await this.unitOfWork.run(async () => {
      const booking = await loadCompanyBooking(this.bookings, actor, bookingId);

      booking.cancel({ actor, expectedVersion, now: this.clock.now() });

      await this.bookings.save(booking);
    });
  }
}
