import type { Page, PageRequest } from '../../../../shared/application/pagination';
import type { BookingStatus } from '../../domain/booking';

export interface PersonView {
  id: string;
  name: string;
}

// A booking in the shape of the API (docs/03, 5.1), with the names of the people in it.
export interface BookingView {
  id: string;
  roomId: string;
  title: string;
  startTime: Date;
  endTime: Date;
  status: BookingStatus;
  organizer: PersonView;
  // Sorted by name, then id.
  guests: PersonView[];
  allowGuestsToEdit: boolean;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface BookingFilter {
  // The booking starts in [from, to).
  from: Date;
  to: Date;
  statuses: readonly BookingStatus[];
  roomId?: string;
  // Only bookings where this user is the organizer or a guest.
  participantId?: string;
}

// The read side of bookings. Every method takes the company the bookings must belong
// to, so a booking of another company is never found, even by id.
export interface BookingViewReader {
  findOfCompany(companyId: string, bookingId: string): Promise<BookingView | undefined>;

  // Sorted by start time, then id. A page starts after the booking afterId names.
  listOfCompany(
    companyId: string,
    filter: BookingFilter,
    page: PageRequest,
  ): Promise<Page<BookingView>>;
}
