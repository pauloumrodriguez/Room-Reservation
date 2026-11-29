import { DomainError } from '../../../../shared/domain/domain-error';

export class InvalidGuestError extends DomainError {
  readonly code = 'INVALID_GUEST';

  constructor() {
    super('Every guest must be an active user of the same company as the organizer.');
  }
}
