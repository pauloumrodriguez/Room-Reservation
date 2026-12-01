import { DomainError } from '../../../../shared/domain/domain-error';

// One message for an unknown email, a wrong password, an inactive user and an
// inactive company: different answers would tell an attacker which emails exist.
export class InvalidCredentialsError extends DomainError {
  readonly code = 'INVALID_CREDENTIALS';

  constructor() {
    super('The email or password is incorrect.');
  }
}
