import { DomainError } from '../../../../shared/domain/domain-error';

export class BookingAlreadyStartedError extends DomainError {
  readonly code = 'BOOKING_ALREADY_STARTED';

  constructor() {
    super('The booking has already started and can no longer be changed.');
  }
}
