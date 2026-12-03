import type { BookingActor } from '../../domain/booking-actor';
import type { LocalDate } from '../../domain/building-time';

export interface ListRoomAvailabilityData {
  actor: BookingActor;
  date: LocalDate;
  roomId?: string;
}

export class ListRoomAvailabilityQuery {
  constructor(readonly data: ListRoomAvailabilityData) {}
}
