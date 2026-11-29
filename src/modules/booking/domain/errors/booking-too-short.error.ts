import { DomainError } from '../../../../shared/domain/domain-error';

export class BookingTooShortError extends DomainError {
  readonly code = 'BOOKING_TOO_SHORT';

  constructor() {
    super('A booking must last at least 30 minutes.');
  }
}
