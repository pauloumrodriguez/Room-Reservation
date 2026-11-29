import { DomainError } from '../../../../shared/domain/domain-error';

export class BookingNotFoundError extends DomainError {
  readonly code = 'BOOKING_NOT_FOUND';

  constructor() {
    super('The booking does not exist.');
  }
}
