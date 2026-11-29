import { DomainError } from '../../../../shared/domain/domain-error';

export class BookingInPastError extends DomainError {
  readonly code = 'BOOKING_IN_PAST';

  constructor() {
    super('The booking must not start in the past.');
  }
}
