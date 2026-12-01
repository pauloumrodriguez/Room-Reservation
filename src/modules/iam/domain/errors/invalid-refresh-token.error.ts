import { DomainError } from '../../../../shared/domain/domain-error';

export class InvalidRefreshTokenError extends DomainError {
  readonly code = 'INVALID_REFRESH_TOKEN';

  constructor() {
    super('The refresh token is invalid, expired or was already used. Log in again.');
  }
}
