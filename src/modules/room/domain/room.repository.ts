import type { Room } from './room';

export interface RoomRepository {
  // add and save throw RoomNameAlreadyInUseError when another room has the same name,
  // ignoring case. An inactive room keeps its name.
  add(room: Room): Promise<void>;
  save(room: Room): Promise<void>;

  // Locks the room until the transaction ends, so two changes to the same room run
  // one after the other and each counts the bookings with the other one finished.
  findByIdForUpdate(roomId: string): Promise<Room | undefined>;
}
