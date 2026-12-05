import { InvalidRoomCapacityError } from './errors/invalid-room-capacity.error';

const MIN_CAPACITY = 1;
const MAX_CAPACITY = 100;

// How many people fit in the room, the organizer included: a whole number from 1 to 100.
export class RoomCapacity {
  private constructor(readonly value: number) {}

  static create(value: number): RoomCapacity {
    if (!Number.isInteger(value) || value < MIN_CAPACITY || value > MAX_CAPACITY) {
      throw new InvalidRoomCapacityError();
    }

    return new RoomCapacity(value);
  }
}
