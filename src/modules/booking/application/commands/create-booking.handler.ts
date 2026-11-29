import type { Clock } from '../../../../shared/application/clock';
import type { IdGenerator } from '../../../../shared/application/id-generator';
import { RoomNotFoundError } from '../../../room/domain/errors/room-not-found.error';
import { Booking } from '../../domain/booking';
import { BookingConflictChecker } from '../../domain/booking-conflict-checker';
import type { BookingRepository } from '../../domain/booking.repository';
import type { RoomReader } from '../ports/room-reader';
import type { UserDirectory } from '../ports/user-directory';
import type { CreateBookingCommand } from './create-booking.command';

export class CreateBookingHandler {
  private readonly conflictChecker: BookingConflictChecker;

  constructor(
    private readonly bookings: BookingRepository,
    private readonly rooms: RoomReader,
    private readonly users: UserDirectory,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {
    this.conflictChecker = new BookingConflictChecker(bookings);
  }

  async execute(command: CreateBookingCommand): Promise<string> {
    const { data } = command;

    const room = await this.rooms.findById(data.roomId);
    if (room === undefined) {
      throw new RoomNotFoundError();
    }

    const guestCandidates = await this.users.findByIds(data.guestIds);

    const booking = Booking.create({
      id: this.ids.generate(),
      organizer: data.organizer,
      room,
      title: data.title,
      startTime: data.startTime,
      endTime: data.endTime,
      guestIds: data.guestIds,
      guestCandidates,
      allowGuestsToEdit: data.allowGuestsToEdit,
      now: this.clock.now(),
    });

    await this.conflictChecker.assertNoConflict(room.id, booking.slot);
    await this.bookings.save(booking);

    return booking.id;
  }
}
