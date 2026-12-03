import { RecordingUnitOfWork } from '../../../../shared/testing/recording-unit-of-work';
import { RoomNotFoundError } from '../../domain/errors/room-not-found.error';
import { InMemoryRoomRepository } from '../../infrastructure/in-memory-room.repository';
import { CREATED_AT, inactiveRoom, NOW, room } from '../../testing/fixtures';
import { ActivateRoomCommand } from './activate-room.command';
import { ActivateRoomHandler } from './activate-room.handler';

async function setup() {
  const unitOfWork = new RecordingUnitOfWork();
  const rooms = new InMemoryRoomRepository();

  await rooms.add(room('ipe', 'Ipe Room'));
  await rooms.add(inactiveRoom('jatoba', 'Jatoba Room'));

  const handler = new ActivateRoomHandler(unitOfWork, rooms, { now: () => NOW });
  const stateOf = async (roomId: string) => (await rooms.findByIdForUpdate(roomId))?.toState();

  return { unitOfWork, handler, stateOf };
}

const command = (roomId: string) => new ActivateRoomCommand({ roomId });

describe('ActivateRoomHandler', () => {
  it('activates an inactive room inside one transaction', async () => {
    const { unitOfWork, handler, stateOf } = await setup();

    await handler.execute(command('jatoba'));

    expect(await stateOf('jatoba')).toMatchObject({ isActive: true, updatedAt: NOW });
    expect(unitOfWork.runs).toBe(1);
  });

  it('changes nothing on a room that is already active', async () => {
    const { handler, stateOf } = await setup();

    await handler.execute(command('ipe'));

    expect(await stateOf('ipe')).toMatchObject({ isActive: true, updatedAt: CREATED_AT });
  });

  it('rejects a room that does not exist', async () => {
    const { handler } = await setup();

    await expect(handler.execute(command('missing'))).rejects.toBeInstanceOf(RoomNotFoundError);
  });
});
