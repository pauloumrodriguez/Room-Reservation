import { DomainError } from '../../../../shared/domain/domain-error';

export class GuestCannotChangeFieldError extends DomainError {
  readonly code = 'GUEST_CANNOT_CHANGE_FIELD';

  constructor() {
    super('A guest cannot change whether guests are allowed to edit this booking.');
  }
}
