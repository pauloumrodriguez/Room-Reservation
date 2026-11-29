import { DomainError } from '../../../../shared/domain/domain-error';

export class OrganizerCannotBeGuestError extends DomainError {
  readonly code = 'ORGANIZER_CANNOT_BE_GUEST';

  constructor() {
    super('The organizer cannot be on the guest list.');
  }
}
