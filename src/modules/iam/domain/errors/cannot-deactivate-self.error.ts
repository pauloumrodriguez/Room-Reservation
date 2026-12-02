import { DomainError } from '../../../../shared/domain/domain-error';

export class CannotDeactivateSelfError extends DomainError {
  readonly code = 'CANNOT_DEACTIVATE_SELF';

  constructor() {
    super('You cannot deactivate your own user.');
  }
}
