import { canSeeInactiveRooms } from '../../domain/room-visibility';
import type { RoomCatalog, RoomFilter, RoomView } from '../ports/room-catalog';
import type { ListRoomsQuery } from './list-rooms.query';

// Inactive rooms only come back when the building admin asks for them; from anyone
// else, the request is ignored, as docs/03 says.
export class ListRoomsHandler {
  constructor(private readonly rooms: RoomCatalog) {}

  async execute(query: ListRoomsQuery): Promise<RoomView[]> {
    const { actor, minCapacity, includeInactive } = query.data;
    const filter: RoomFilter = {
      includeInactive: includeInactive === true && canSeeInactiveRooms(actor.role),
    };

    if (minCapacity !== undefined) {
      filter.minCapacity = minCapacity;
    }

    return await this.rooms.list(filter);
  }
}
