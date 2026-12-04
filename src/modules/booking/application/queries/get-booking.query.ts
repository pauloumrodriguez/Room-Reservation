import type { BookingActor } from '../../domain/booking-actor';

export interface GetBookingData {
  actor: BookingActor;
  bookingId: string;
}

export class GetBookingQuery {
  constructor(readonly data: GetBookingData) {}
}
