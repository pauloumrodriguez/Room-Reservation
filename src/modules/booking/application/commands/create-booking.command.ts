import type { OrganizerSnapshot } from '../../domain/booking-snapshots';

export interface CreateBookingData {
  organizer: OrganizerSnapshot;
  roomId: string;
  title: string;
  startTime: Date;
  endTime: Date;
  guestIds: readonly string[];
  allowGuestsToEdit: boolean;
}

export class CreateBookingCommand {
  constructor(readonly data: CreateBookingData) {}
}
