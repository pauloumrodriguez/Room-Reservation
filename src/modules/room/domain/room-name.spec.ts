import { InvalidRoomNameError } from './errors/invalid-room-name.error';
import { RoomName } from './room-name';

// docs/01, room rules: 2 to 60 characters, counted after the trim and in Unicode
// characters, as the CHECK of the database counts them.
describe('RoomName', () => {
  it('keeps the name without the spaces around it', () => {
    expect(RoomName.create('  Ipe Room ').value).toBe('Ipe Room');
  });

  it('accepts 2 and 60 characters', () => {
    expect(RoomName.create('Ip').value).toBe('Ip');
    expect(RoomName.create('x'.repeat(60)).value).toHaveLength(60);
  });

  it('refuses 1 and 61 characters', () => {
    expect(() => RoomName.create('I')).toThrow(InvalidRoomNameError);
    expect(() => RoomName.create('x'.repeat(61))).toThrow(InvalidRoomNameError);
  });

  it('counts after the trim', () => {
    expect(() => RoomName.create('  I  ')).toThrow(InvalidRoomNameError);
    expect(() => RoomName.create('    ')).toThrow(InvalidRoomNameError);
  });

  it('counts an emoji as one character', () => {
    const tree = '\u{1F333}';

    expect(RoomName.create(tree.repeat(60)).value).toBe(tree.repeat(60));
    expect(() => RoomName.create(tree)).toThrow(InvalidRoomNameError);
  });
});
