import { DomainError } from '../../../../shared/domain/domain-error';

export class BookingAlreadyCancelledError extends DomainError {
  readonly code = 'BOOKING_ALREADY_CANCELLED';

  constructor() {
    super('The booking is already cancelled.');
  }
}
