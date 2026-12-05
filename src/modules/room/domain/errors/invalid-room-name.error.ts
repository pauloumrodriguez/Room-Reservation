import { DomainError } from '../../../../shared/domain/domain-error';

export class InvalidRoomNameError extends DomainError {
  readonly code = 'INVALID_ROOM_NAME';

  constructor() {
    super('The room name must have 2 to 60 characters.');
  }
}
