import { DomainError } from '../../../../shared/domain/domain-error';

// Missing, malformed, forged or expired access token: the API does not say which.
export class UnauthenticatedError extends DomainError {
  readonly code = 'UNAUTHENTICATED';

  constructor() {
    super('A valid access token is required. Send it as Authorization: Bearer <token>.');
  }
}
