import { DomainError } from '../../../../shared/domain/domain-error';

export class BookingConflictError extends DomainError {
  readonly code = 'BOOKING_CONFLICT';

  constructor() {
    super('The room already has a confirmed booking that overlaps this time slot.');
  }
}
