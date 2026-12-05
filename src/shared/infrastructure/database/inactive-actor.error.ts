import { DomainError } from '../../domain/domain-error';

// The access token is still valid, but its user or their company has been deactivated
// since it was issued. Answered as any other 401: the client signs in again and fails.
export class InactiveActorError extends DomainError {
  readonly code = 'UNAUTHENTICATED';

  constructor() {
    super('The user or the company of this access token is no longer active.');
  }
}
