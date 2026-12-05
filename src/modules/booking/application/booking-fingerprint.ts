import type { CreateBookingData } from './commands/create-booking.command';

// What a POST /bookings asks for, written the same way whenever the booking is the
// same: the times are instants (an offset of -03:00 or Z makes no difference once
// parsed), the title is trimmed, the guests are a set and a missing guest edit flag is
// its default, false. A retry from another HTTP client, which may write the body
// another way, is still the same request.
export function fingerprintOf(data: CreateBookingData): string {
  return JSON.stringify({
    roomId: data.roomId,
    title: data.title.trim(),
    startTime: data.startTime.toISOString(),
    endTime: data.endTime.toISOString(),
    guestIds: [...new Set(data.guestIds)].sort(),
    allowGuestsToEdit: data.allowGuestsToEdit ?? false,
  });
}
