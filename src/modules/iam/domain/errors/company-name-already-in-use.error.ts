import { DomainError } from '../../../../shared/domain/domain-error';

export class CompanyNameAlreadyInUseError extends DomainError {
  readonly code = 'COMPANY_NAME_ALREADY_IN_USE';

  constructor() {
    super('An active company already uses this name.');
  }
}
