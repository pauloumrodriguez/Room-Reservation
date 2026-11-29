import { DomainError } from '../../../../shared/domain/domain-error';

export class RoomCapacityExceededError extends DomainError {
  readonly code = 'ROOM_CAPACITY_EXCEEDED';

  constructor() {
    super('The organizer plus the guests exceed the capacity of the room.');
  }
}
