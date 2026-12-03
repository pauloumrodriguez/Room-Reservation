import type { Actor } from '../../../../shared/domain/actor';

export interface ListRoomsData {
  actor: Actor;
  minCapacity?: number;
  includeInactive?: boolean;
}

export class ListRoomsQuery {
  constructor(readonly data: ListRoomsData) {}
}
