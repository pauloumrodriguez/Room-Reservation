import { DomainError } from '../../../../shared/domain/domain-error';

export class BookingEditForbiddenError extends DomainError {
  readonly code = 'BOOKING_EDIT_FORBIDDEN';

  constructor() {
    super(
      'Only the organizer, an admin of the company or a guest allowed to edit can change this booking.',
    );
  }
}
