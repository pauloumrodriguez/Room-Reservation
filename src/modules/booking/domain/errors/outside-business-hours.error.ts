import { DomainError } from '../../../../shared/domain/domain-error';

export class OutsideBusinessHoursError extends DomainError {
  readonly code = 'OUTSIDE_BUSINESS_HOURS';

  constructor() {
    super('A booking must start at 08:00 or later and end at 23:00 or earlier on the same day.');
  }
}
