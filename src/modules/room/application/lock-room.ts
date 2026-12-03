import { RoomNotFoundError } from '../domain/errors/room-not-found.error';
import type { Room } from '../domain/room';
import type { RoomRepository } from '../domain/room.repository';

// Every change to a room starts here, inside a unit of work: the lock holds until it ends.
export async function lockRoom(rooms: RoomRepository, roomId: string): Promise<Room> {
  const room = await rooms.findByIdForUpdate(roomId);

  if (room === undefined) {
    throw new RoomNotFoundError();
  }

  return room;
}
