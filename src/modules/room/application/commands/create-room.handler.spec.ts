import { RoomNameAlreadyInUseError } from '../../domain/errors/room-name-already-in-use.error';
import { InMemoryRoomRepository } from '../../infrastructure/in-memory-room.repository';
import { inactiveRoom, NOW } from '../../testing/fixtures';
import { CreateRoomCommand } from './create-room.command';
import { CreateRoomHandler } from './create-room.handler';

function setup() {
  const rooms = new InMemoryRoomRepository();
  const handler = new CreateRoomHandler(rooms, { now: () => NOW }, { generate: () => 'room-1' });

  return { rooms, handler };
}

describe('CreateRoomHandler', () => {
  it('creates an active room and returns its id', async () => {
    const { rooms, handler } = setup();

    const id = await handler.execute(new CreateRoomCommand({ name: ' Ipe Room ', capacity: 8 }));

    expect(id).toBe('room-1');
    expect((await rooms.findByIdForUpdate('room-1'))?.toState()).toEqual({
      id: 'room-1',
      name: 'Ipe Room',
      capacity: 8,
      isActive: true,
      createdAt: NOW,
      updatedAt: NOW,
    });
  });

  it('passes on the conflict of a name another room uses, ignoring case', async () => {
    const { rooms, handler } = setup();
    await rooms.add(inactiveRoom('room-0', 'Ipe Room'));

    await expect(
      handler.execute(new CreateRoomCommand({ name: 'IPE ROOM', capacity: 8 })),
    ).rejects.toBeInstanceOf(RoomNameAlreadyInUseError);
  });
});
