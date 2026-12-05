import { InvalidRoomNameError } from './errors/invalid-room-name.error';

const MIN_LENGTH = 2;
const MAX_LENGTH = 60;

// 2 to 60 characters after the trim. Counted in Unicode code points, as char_length()
// counts them in the CHECK of the database.
export class RoomName {
  private constructor(readonly value: string) {}

  static create(raw: string): RoomName {
    const value = raw.trim();
    const length = Array.from(value).length;

    if (length < MIN_LENGTH || length > MAX_LENGTH) {
      throw new InvalidRoomNameError();
    }

    return new RoomName(value);
  }
}
