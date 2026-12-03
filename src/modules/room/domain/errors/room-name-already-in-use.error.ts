import { DomainError } from '../../../../shared/domain/domain-error';

export class RoomNameAlreadyInUseError extends DomainError {
  readonly code = 'ROOM_NAME_ALREADY_IN_USE';

  constructor() {
    super('Another room already uses this name.');
  }
}
