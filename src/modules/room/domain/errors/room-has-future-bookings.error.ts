import { DomainError } from '../../../../shared/domain/domain-error';

// The same code covers two changes. With a capacity, the room was about to shrink
// below the participants of some bookings; without one, it was about to be
// deactivated. The message becomes the detail of the 409 and says how many bookings
// stand in the way.
export class RoomHasFutureBookingsError extends DomainError {
  readonly code = 'ROOM_HAS_FUTURE_BOOKINGS';

  constructor(
    readonly bookingCount: number,
    readonly capacity?: number,
  ) {
    super(messageFor(bookingCount, capacity));
  }
}

function messageFor(bookingCount: number, capacity: number | undefined): string {
  const single = bookingCount === 1;

  if (capacity === undefined) {
    return `The room has ${String(bookingCount)} future ${single ? 'booking' : 'bookings'}.`;
  }

  const subject = single ? '1 future booking has' : `${String(bookingCount)} future bookings have`;

  return `${subject} more participants than the new capacity of ${String(capacity)}.`;
}
