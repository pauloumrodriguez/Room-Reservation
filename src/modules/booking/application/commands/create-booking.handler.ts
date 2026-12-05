import type { Clock } from '../../../../shared/application/clock';
import type { IdGenerator } from '../../../../shared/application/id-generator';
import type { UnitOfWork } from '../../../../shared/application/unit-of-work';
import { RoomNotFoundError } from '../../../room/domain/errors/room-not-found.error';
import { Booking } from '../../domain/booking';
import { BookingConflictChecker } from '../../domain/booking-conflict-checker';
import type { OrganizerSnapshot } from '../../domain/booking-snapshots';
import type { BookingRepository } from '../../domain/booking.repository';
import { IdempotencyKeyReusedError } from '../../domain/errors/idempotency-key-reused.error';
import { fingerprintOf } from '../booking-fingerprint';
import type { IdempotencyKeys } from '../ports/idempotency-keys';
import type { RoomReader } from '../ports/room-reader';
import type { UserDirectory } from '../ports/user-directory';
import type { CreateBookingCommand, CreateBookingData } from './create-booking.command';

const IDEMPOTENCY_WINDOW_MS = 24 * 60 * 60 * 1000;

// Everything happens in one transaction: the idempotency key, the room lock and the
// save commit together, or nothing is kept. The room stays locked from the read to the
// save, so the booking is checked against the room as it is when the transaction ends.
export class CreateBookingHandler {
  private readonly conflictChecker: BookingConflictChecker;

  constructor(
    private readonly unitOfWork: UnitOfWork,
    private readonly bookings: BookingRepository,
    private readonly rooms: RoomReader,
    private readonly users: UserDirectory,
    private readonly idempotencyKeys: IdempotencyKeys,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {
    this.conflictChecker = new BookingConflictChecker(bookings);
  }

  async execute(command: CreateBookingCommand): Promise<string> {
    const { data } = command;
    // Who may book is the booking's rule. Asked first, so a refused actor reserves no
    // key and locks no room.
    const organizer = Booking.organizerOf(data.actor);
    const now = this.clock.now();
    const bookingId = this.ids.generate();

    return await this.unitOfWork.run(async () => {
      const earlierBookingId = await this.earlierBookingOf(data, organizer, bookingId, now);
      if (earlierBookingId !== undefined) {
        return earlierBookingId;
      }

      const room = await this.rooms.lockForBooking(data.roomId);
      if (room === undefined) {
        throw new RoomNotFoundError();
      }

      const guestCandidates = await this.users.lockForBooking(data.guestIds);

      const booking = Booking.create({
        id: bookingId,
        actor: data.actor,
        room,
        title: data.title,
        startTime: data.startTime,
        endTime: data.endTime,
        guestIds: data.guestIds,
        guestCandidates,
        allowGuestsToEdit: data.allowGuestsToEdit,
        now,
      });

      await this.conflictChecker.assertNoConflict(room.id, booking.slot);
      await this.bookings.save(booking);

      return booking.id;
    });
  }

  // A request sent again with the same key gets the booking the first one created,
  // and nothing new is written. The same key for a different booking is refused.
  private async earlierBookingOf(
    data: CreateBookingData,
    organizer: OrganizerSnapshot,
    bookingId: string,
    now: Date,
  ): Promise<string | undefined> {
    if (data.idempotencyKey === undefined) {
      return undefined;
    }

    const reserved = await this.idempotencyKeys.reserve({
      userId: organizer.id,
      companyId: organizer.companyId,
      key: data.idempotencyKey,
      fingerprint: fingerprintOf(data),
      bookingId,
      now,
      expiresAt: new Date(now.getTime() + IDEMPOTENCY_WINDOW_MS),
    });

    if (!reserved.sameRequest) {
      throw new IdempotencyKeyReusedError();
    }

    return reserved.bookingId === bookingId ? undefined : reserved.bookingId;
  }
}
