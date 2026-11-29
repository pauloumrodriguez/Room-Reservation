import { DomainError } from '../../../../shared/domain/domain-error';

export class RoomNotFoundError extends DomainError {
  readonly code = 'ROOM_NOT_FOUND';

  constructor() {
    super('The room does not exist.');
  }
}
