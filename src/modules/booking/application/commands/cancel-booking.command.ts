import type { BookingActor } from '../../domain/booking-actor';

export interface CancelBookingData {
  actor: BookingActor;
  bookingId: string;
  expectedVersion: number;
}

export class CancelBookingCommand {
  constructor(readonly data: CancelBookingData) {}
}
