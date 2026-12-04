import type { OrganizerSnapshot } from '../../domain/booking-snapshots';

export interface CreateBookingData {
  organizer: OrganizerSnapshot;
  roomId: string;
  title: string;
  startTime: Date;
  endTime: Date;
  guestIds: readonly string[];
  allowGuestsToEdit: boolean;
  // Sent by the client so a retry of the same request does not book twice.
  idempotencyKey?: string;
}

export class CreateBookingCommand {
  constructor(readonly data: CreateBookingData) {}
}
