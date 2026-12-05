import { DomainError } from '../../../../shared/domain/domain-error';

export class InvalidPasswordError extends DomainError {
  readonly code = 'INVALID_PASSWORD';

  constructor() {
    super('The password must have 12 to 128 characters.');
  }
}
