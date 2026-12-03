import { RoomNotFoundError } from '../../domain/errors/room-not-found.error';
import { canSeeRoom } from '../../domain/room-visibility';
import type { RoomCatalog, RoomView } from '../ports/room-catalog';
import type { GetRoomQuery } from './get-room.query';

export class GetRoomHandler {
  constructor(private readonly rooms: RoomCatalog) {}

  async execute(query: GetRoomQuery): Promise<RoomView> {
    const { actor, roomId } = query.data;
    const room = await this.rooms.findById(roomId);

    // A room the user may not see answers exactly like one that does not exist.
    if (room === undefined || !canSeeRoom(room, actor.role)) {
      throw new RoomNotFoundError();
    }

    return room;
  }
}
