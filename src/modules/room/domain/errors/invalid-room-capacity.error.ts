import { DomainError } from '../../../../shared/domain/domain-error';

export class InvalidRoomCapacityError extends DomainError {
  readonly code = 'INVALID_ROOM_CAPACITY';

  constructor() {
    super('The room capacity must be a whole number from 1 to 100.');
  }
}
