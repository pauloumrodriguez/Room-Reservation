import type { Page } from '../../../../shared/application/pagination';
import { ForbiddenActionError } from '../../../iam/domain/errors/forbidden-action.error';
import type { BookingStatus } from '../../domain/booking';
import { localDayBounds } from '../../domain/building-time';
import { detailsCompanyFor } from '../../domain/occupancy-privacy';
import type { BookingFilter, BookingView, BookingViewReader } from '../ports/booking-view-reader';
import type { GetCompanyBookingsQuery } from './get-company-bookings.query';

const EVERY_STATUS: readonly BookingStatus[] = ['CONFIRMED', 'CANCELLED'];

// The bookings of the actor's own company, with every detail. The bookings of other
// companies only show up as occupancy, in GET /availability.
export class GetCompanyBookingsHandler {
  constructor(private readonly reader: BookingViewReader) {}

  async execute(query: GetCompanyBookingsQuery): Promise<Page<BookingView>> {
    const { actor, from, to, status, roomId, onlyMine, limit, afterId } = query.data;
    const companyId = detailsCompanyFor(actor);

    if (companyId === null) {
      throw new ForbiddenActionError();
    }

    const filter: BookingFilter = {
      from: localDayBounds(from).start,
      to: localDayBounds(to).end,
      statuses: status === 'ALL' ? EVERY_STATUS : [status],
      ...(roomId === undefined ? {} : { roomId }),
      ...(onlyMine ? { participantId: actor.id } : {}),
    };

    return await this.reader.listOfCompany(
      companyId,
      filter,
      afterId === undefined ? { limit } : { limit, afterId },
    );
  }
}
