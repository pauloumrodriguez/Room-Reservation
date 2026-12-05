import { InvalidRoomCapacityError } from './errors/invalid-room-capacity.error';
import { RoomCapacity } from './room-capacity';

// docs/01, room rules: an integer capacity from 1 to 100.
describe('RoomCapacity', () => {
  it('accepts 1 and 100', () => {
    expect(RoomCapacity.create(1).value).toBe(1);
    expect(RoomCapacity.create(100).value).toBe(100);
  });

  it('refuses 0 and 101', () => {
    expect(() => RoomCapacity.create(0)).toThrow(InvalidRoomCapacityError);
    expect(() => RoomCapacity.create(101)).toThrow(InvalidRoomCapacityError);
  });

  it('refuses a number that is not an integer', () => {
    expect(() => RoomCapacity.create(4.5)).toThrow(InvalidRoomCapacityError);
    expect(() => RoomCapacity.create(Number.NaN)).toThrow(InvalidRoomCapacityError);
  });
});
