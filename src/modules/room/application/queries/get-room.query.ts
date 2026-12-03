import type { Actor } from '../../../../shared/domain/actor';

export interface GetRoomData {
  actor: Actor;
  roomId: string;
}

export class GetRoomQuery {
  constructor(readonly data: GetRoomData) {}
}
