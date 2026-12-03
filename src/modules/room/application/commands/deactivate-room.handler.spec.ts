import { RecordingUnitOfWork } from '../../../../shared/testing/recording-unit-of-work';
import { RoomNotFoundError } from '../../domain/errors/room-not-found.error';
import { RoomHasFutureBookingsError } from '../../domain/errors/room-has-future-bookings.error';
import { InMemoryRoomRepository } from '../../infrastructure/in-memory-room.repository';
import {
  CREATED_AT,
  inactiveRoom,
  NOW,
  room,
  StubUpcomingRoomBookings,
} from '../../testing/fixtures';
import { DeactivateRoomCommand } from './deactivate-room.command';
import { DeactivateRoomHandler } from './deactivate-room.handler';

async function setup() {
  const unitOfWork = new RecordingUnitOfWork();
  const rooms = new InMemoryRoomRepository();
  const bookings = new StubUpcomingRoomBookings();

  await rooms.add(room('ipe', 'Ipe Room'));
  await rooms.add(inactiveRoom('jatoba', 'Jatoba Room'));

  const handler = new DeactivateRoomHandler(unitOfWork, rooms, bookings, { now: () => NOW });
  const stateOf = async (roomId: string) => (await rooms.findByIdForUpdate(roomId))?.toState();

  return { unitOfWork, bookings, handler, stateOf };
}

const command = (roomId: string) => new DeactivateRoomCommand({ roomId });

describe('DeactivateRoomHandler', () => {
  it('deactivates a room with no future booking, inside one transaction', async () => {
    const { unitOfWork, bookings, handler, stateOf } = await setup();

    await handler.execute(command('ipe'));

    expect(await stateOf('ipe')).toMatchObject({ isActive: false, updatedAt: NOW });
    expect(bookings.calls).toEqual([`upcoming in ipe after ${NOW.toISOString()}`]);
    expect(unitOfWork.runs).toBe(1);
  });

  it('refuses while the room has future bookings', async () => {
    const { bookings, handler, stateOf } = await setup();
    bookings.upcoming = 3;

    await expect(handler.execute(command('ipe'))).rejects.toThrow(
      new RoomHasFutureBookingsError(3),
    );
    expect(await stateOf('ipe')).toMatchObject({ isActive: true });
  });

  it('changes nothing on a room that is already inactive', async () => {
    const { handler, stateOf } = await setup();

    await handler.execute(command('jatoba'));

    expect(await stateOf('jatoba')).toMatchObject({ isActive: false, updatedAt: CREATED_AT });
  });

  it('rejects a room that does not exist', async () => {
    const { handler } = await setup();

    await expect(handler.execute(command('missing'))).rejects.toBeInstanceOf(RoomNotFoundError);
  });
});
