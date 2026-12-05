import type { Clock } from '../../../../shared/application/clock';
import type { UnitOfWork } from '../../../../shared/application/unit-of-work';
import { RoomNotFoundError } from '../../../room/domain/errors/room-not-found.error';
import { BookingConflictChecker } from '../../domain/booking-conflict-checker';
import type { BookingRepository } from '../../domain/booking.repository';
import { loadCompanyBooking } from '../load-company-booking';
import type { RoomReader } from '../ports/room-reader';
import type { UserDirectory } from '../ports/user-directory';
import type { UpdateBookingCommand } from './update-booking.command';

// Locks the room the booking ends up in: the new one when it moves, the current one
// otherwise, since new guests also count against its capacity.
export class UpdateBookingHandler {
  private readonly conflictChecker: BookingConflictChecker;

  constructor(
    private readonly unitOfWork: UnitOfWork,
    private readonly bookings: BookingRepository,
    private readonly rooms: RoomReader,
    private readonly users: UserDirectory,
    private readonly clock: Clock,
  ) {
    this.conflictChecker = new BookingConflictChecker(bookings);
  }

  async execute(command: UpdateBookingCommand): Promise<void> {
    const { actor, bookingId, expectedVersion, changes } = command.data;
    const { roomId, ...bookingChanges } = changes;

    await this.unitOfWork.run(async () => {
      const booking = await loadCompanyBooking(this.bookings, actor, bookingId);

      const room = await this.rooms.lockForBooking(roomId ?? booking.roomId);
      if (room === undefined) {
        throw new RoomNotFoundError();
      }

      const guestCandidates =
        changes.guestIds === undefined ? [] : await this.users.lockForBooking(changes.guestIds);

      booking.edit({
        actor,
        expectedVersion,
        now: this.clock.now(),
        room,
        guestCandidates,
        changes: bookingChanges,
      });

      await this.conflictChecker.assertNoConflict(booking.roomId, booking.slot, booking.id);
      await this.bookings.save(booking);
    });
  }
}
