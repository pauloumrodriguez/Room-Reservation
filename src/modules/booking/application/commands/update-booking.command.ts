import type { BookingChanges } from '../../domain/booking';
import type { BookingActor } from '../../domain/booking-actor';

export interface UpdateBookingChanges extends BookingChanges {
  roomId?: string;
}

export interface UpdateBookingData {
  actor: BookingActor;
  bookingId: string;
  expectedVersion: number;
  changes: UpdateBookingChanges;
}

export class UpdateBookingCommand {
  constructor(readonly data: UpdateBookingData) {}
}
