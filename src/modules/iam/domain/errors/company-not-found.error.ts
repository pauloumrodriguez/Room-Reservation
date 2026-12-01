import { DomainError } from '../../../../shared/domain/domain-error';

export class CompanyNotFoundError extends DomainError {
  readonly code = 'COMPANY_NOT_FOUND';

  constructor() {
    super('The company was not found.');
  }
}
