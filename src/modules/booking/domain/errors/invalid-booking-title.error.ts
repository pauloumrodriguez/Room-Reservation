import { DomainError } from '../../../../shared/domain/domain-error';

export class InvalidBookingTitleError extends DomainError {
  readonly code = 'INVALID_BOOKING_TITLE';

  constructor() {
    super('The title must have between 3 and 100 characters after trimming spaces.');
  }
}
