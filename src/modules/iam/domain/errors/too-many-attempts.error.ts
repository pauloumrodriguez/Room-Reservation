import { DomainError } from '../../../../shared/domain/domain-error';

export class TooManyAttemptsError extends DomainError {
  readonly code = 'TOO_MANY_ATTEMPTS';

  constructor(readonly retryAfterSeconds: number) {
    super('Too many failed login attempts. Try again later.');
  }
}
