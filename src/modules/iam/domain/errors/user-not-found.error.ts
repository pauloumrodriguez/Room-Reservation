import { DomainError } from '../../../../shared/domain/domain-error';

export class UserNotFoundError extends DomainError {
  readonly code = 'USER_NOT_FOUND';

  constructor() {
    super('The user was not found.');
  }
}
