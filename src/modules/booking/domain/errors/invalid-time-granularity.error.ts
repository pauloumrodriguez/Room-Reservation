import { DomainError } from '../../../../shared/domain/domain-error';

export class InvalidTimeGranularityError extends DomainError {
  readonly code = 'INVALID_TIME_GRANULARITY';

  constructor() {
    super('Start and end times must fall on a 15-minute mark with zero seconds.');
  }
}
