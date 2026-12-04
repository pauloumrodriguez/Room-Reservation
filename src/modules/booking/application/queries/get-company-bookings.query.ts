import type { BookingStatus } from '../../domain/booking';
import type { BookingActor } from '../../domain/booking-actor';
import type { LocalDate } from '../../domain/building-time';

export interface GetCompanyBookingsData {
  actor: BookingActor;
  // Days of the building, both included.
  from: LocalDate;
  to: LocalDate;
  status: BookingStatus | 'ALL';
  roomId?: string;
  // Only the bookings the actor organizes or is invited to.
  onlyMine: boolean;
  limit: number;
  afterId?: string;
}

export class GetCompanyBookingsQuery {
  constructor(readonly data: GetCompanyBookingsData) {}
}
