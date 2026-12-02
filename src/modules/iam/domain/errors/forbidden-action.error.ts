import { DomainError } from '../../../../shared/domain/domain-error';

export class ForbiddenActionError extends DomainError {
  readonly code = 'FORBIDDEN_ROLE';

  constructor() {
    super('Your role does not allow this action.');
  }
}
