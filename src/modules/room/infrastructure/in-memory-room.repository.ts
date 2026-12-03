import { RoomNameAlreadyInUseError } from '../domain/errors/room-name-already-in-use.error';
import { Room, type RoomState } from '../domain/room';
import type { RoomRepository } from '../domain/room.repository';

// For the handler tests. Mirrors the unique index on lower(name), which also counts
// inactive rooms. There are no transactions here, so nothing is locked.
export class InMemoryRoomRepository implements RoomRepository {
  private readonly states = new Map<string, RoomState>();

  add(room: Room): Promise<void> {
    return this.store(room);
  }

  save(room: Room): Promise<void> {
    return this.store(room);
  }

  findByIdForUpdate(roomId: string): Promise<Room | undefined> {
    const state = this.states.get(roomId);

    return Promise.resolve(state === undefined ? undefined : Room.restore(state));
  }

  private store(room: Room): Promise<void> {
    const state = room.toState();
    const nameTaken = [...this.states.values()].some(
      (other) => other.id !== state.id && other.name.toLowerCase() === state.name.toLowerCase(),
    );

    if (nameTaken) {
      return Promise.reject(new RoomNameAlreadyInUseError());
    }

    this.states.set(state.id, state);

    return Promise.resolve();
  }
}
