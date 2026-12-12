import { DomainError } from '../../domain/domain-error';

// The database did not answer in the time the API gives it: a row another transaction
// kept locked, a statement or a transaction past its limit, or no free connection. Or
// it ended this transaction because it and another one were waiting for each other.
// The transaction was rolled back, so nothing changed and the client may try again.
// The API answers 503 with Retry-After.
export class DatabaseBusyError extends DomainError {
  readonly code = 'SERVICE_UNAVAILABLE';
  readonly retryAfterSeconds = 1;

  // The error of the database goes along as the cause, for the logs only.
  constructor(options: { cause?: unknown } = {}) {
    super('The service is busy. Try again in a moment.');
    this.cause = options.cause;
  }
}
