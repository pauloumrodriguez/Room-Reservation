import type { BookingActor } from '../../domain/booking-actor';

export interface CreateBookingData {
  // Who asks for the booking. The booking decides whether they may and makes them
  // its organizer.
  actor: BookingActor;
  roomId: string;
  title: string;
  startTime: Date;
  endTime: Date;
  guestIds: readonly string[];
  allowGuestsToEdit?: boolean;
  // Sent by the client so a retry of the same request does not book twice.
  idempotencyKey?: string;
}

export class CreateBookingCommand {
  constructor(readonly data: CreateBookingData) {}
}
