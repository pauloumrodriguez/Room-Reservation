import { DomainError } from '../../domain/domain-error';

// Raised by the HTTP layer, not the domain: a change to a versioned resource came
// without If-Match. It extends DomainError so the error filter maps it by its code.
export class IfMatchRequiredError extends DomainError {
  readonly code = 'IF_MATCH_REQUIRED';

  constructor() {
    super('Send the ETag of the version you read in the If-Match header.');
  }
}
