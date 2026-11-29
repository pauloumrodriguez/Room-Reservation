import { DomainError } from '../../../../shared/domain/domain-error';

export class RoomInactiveError extends DomainError {
  readonly code = 'ROOM_INACTIVE';

  constructor() {
    super('The room is not active and cannot be booked.');
  }
}
