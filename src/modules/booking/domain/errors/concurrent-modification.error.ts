import { DomainError } from '../../../../shared/domain/domain-error';

export class ConcurrentModificationError extends DomainError {
  readonly code = 'VERSION_MISMATCH';

  constructor() {
    super('The booking was changed by someone else. Fetch the latest version and try again.');
  }
}
