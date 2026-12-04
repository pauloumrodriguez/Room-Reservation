import { BookingNotFoundError } from '../../domain/errors/booking-not-found.error';
import { detailsCompanyFor } from '../../domain/occupancy-privacy';
import type { BookingView, BookingViewReader } from '../ports/booking-view-reader';
import type { GetBookingQuery } from './get-booking.query';

// Also answers the body of the booking commands, after they write. A booking of another
// company answers exactly like one that does not exist.
export class GetBookingHandler {
  constructor(private readonly reader: BookingViewReader) {}

  async execute(query: GetBookingQuery): Promise<BookingView> {
    const { actor, bookingId } = query.data;
    const companyId = detailsCompanyFor(actor);

    const view =
      companyId === null ? undefined : await this.reader.findOfCompany(companyId, bookingId);

    if (view === undefined) {
      throw new BookingNotFoundError();
    }

    return view;
  }
}
