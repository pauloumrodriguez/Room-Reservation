import { DomainError } from '../../../../shared/domain/domain-error';

// The building admin manages the floor, not meetings: it never books. The HTTP layer
// already refuses it by role; this is the same rule kept by the booking itself.
export class BookingCreateForbiddenError extends DomainError {
  readonly code = 'FORBIDDEN_ROLE';

  constructor() {
    super('Your role does not allow this action.');
  }
}
