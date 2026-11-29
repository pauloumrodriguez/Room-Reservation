import { DomainError } from '../../../../shared/domain/domain-error';

export class BookingCancelForbiddenError extends DomainError {
  readonly code = 'BOOKING_CANCEL_FORBIDDEN';

  constructor() {
    super('Only the organizer or an admin of the company can cancel this booking.');
  }
}
