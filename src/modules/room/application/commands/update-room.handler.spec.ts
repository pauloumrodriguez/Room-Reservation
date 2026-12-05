import { RuleViolationsError } from '../../../../shared/domain/rule-violations-error';
import { RecordingUnitOfWork } from '../../../../shared/testing/recording-unit-of-work';
import { RoomNotFoundError } from '../../domain/errors/room-not-found.error';
import { RoomHasFutureBookingsError } from '../../domain/errors/room-has-future-bookings.error';
import { RoomNameAlreadyInUseError } from '../../domain/errors/room-name-already-in-use.error';
import { InMemoryRoomRepository } from '../../infrastructure/in-memory-room.repository';
import {
  CREATED_AT,
  inactiveRoom,
  NOW,
  room,
  StubUpcomingRoomBookings,
} from '../../testing/fixtures';
import { type UpdateRoomData, UpdateRoomCommand } from './update-room.command';
import { UpdateRoomHandler } from './update-room.handler';

async function setup() {
  const unitOfWork = new RecordingUnitOfWork();
  const rooms = new InMemoryRoomRepository();
  const bookings = new StubUpcomingRoomBookings();

  await rooms.add(room('ipe', 'Ipe Room', 8));
  await rooms.add(inactiveRoom('jatoba', 'Jatoba Room'));

  const handler = new UpdateRoomHandler(unitOfWork, rooms, bookings, { now: () => NOW });
  const stateOfIpe = async () => (await rooms.findByIdForUpdate('ipe'))?.toState();

  return { unitOfWork, bookings, handler, stateOfIpe };
}

const command = (data: Omit<UpdateRoomData, 'roomId'>, roomId = 'ipe') =>
  new UpdateRoomCommand({ roomId, ...data });

describe('UpdateRoomHandler', () => {
  it('renames the room inside one transaction', async () => {
    const { unitOfWork, handler, stateOfIpe } = await setup();

    await handler.execute(command({ name: ' Pau Brasil Room ' }));

    expect(await stateOfIpe()).toMatchObject({ name: 'Pau Brasil Room', updatedAt: NOW });
    expect(unitOfWork.runs).toBe(1);
  });

  it('lets a room change only the case of its own name', async () => {
    const { handler, stateOfIpe } = await setup();

    await handler.execute(command({ name: 'IPE ROOM' }));

    expect(await stateOfIpe()).toMatchObject({ name: 'IPE ROOM' });
  });

  it('passes on the conflict of a name another room uses, even an inactive one', async () => {
    const { handler, stateOfIpe } = await setup();

    await expect(handler.execute(command({ name: 'jatoba room' }))).rejects.toBeInstanceOf(
      RoomNameAlreadyInUseError,
    );
    expect(await stateOfIpe()).toMatchObject({ name: 'Ipe Room' });
  });

  it('does not count bookings when only the name changes', async () => {
    const { bookings, handler } = await setup();

    await handler.execute(command({ name: 'Pau Brasil Room' }));

    expect(bookings.calls).toEqual([]);
  });

  it('changes the capacity when no future booking is above it', async () => {
    const { bookings, handler, stateOfIpe } = await setup();

    await handler.execute(command({ capacity: 4 }));

    expect(await stateOfIpe()).toMatchObject({ capacity: 4, updatedAt: NOW });
    expect(bookings.calls).toEqual([`over 4 in ipe after ${NOW.toISOString()}`]);
  });

  it('refuses a capacity below the participants of future bookings', async () => {
    const { bookings, handler, stateOfIpe } = await setup();
    bookings.overCapacity = 2;

    await expect(handler.execute(command({ capacity: 6 }))).rejects.toThrow(
      new RoomHasFutureBookingsError(2, 6),
    );
    expect(await stateOfIpe()).toMatchObject({ capacity: 8, updatedAt: CREATED_AT });
  });

  it('changes the name and the capacity together', async () => {
    const { handler, stateOfIpe } = await setup();

    await handler.execute(command({ name: 'Pau Brasil Room', capacity: 12 }));

    expect(await stateOfIpe()).toMatchObject({ name: 'Pau Brasil Room', capacity: 12 });
  });

  it('keeps the old name when the new capacity is refused', async () => {
    const { bookings, handler, stateOfIpe } = await setup();
    bookings.overCapacity = 1;

    await expect(
      handler.execute(command({ name: 'Pau Brasil Room', capacity: 2 })),
    ).rejects.toBeInstanceOf(RoomHasFutureBookingsError);
    expect(await stateOfIpe()).toMatchObject({ name: 'Ipe Room', capacity: 8 });
  });

  it('refuses a broken name and capacity together, before any lock or count', async () => {
    const { unitOfWork, bookings, handler, stateOfIpe } = await setup();

    const refusal = handler.execute(command({ name: 'I', capacity: 0 }));

    await expect(refusal).rejects.toBeInstanceOf(RuleViolationsError);
    await expect(refusal).rejects.toMatchObject({
      violations: [{ code: 'INVALID_ROOM_NAME' }, { code: 'INVALID_ROOM_CAPACITY' }],
    });
    expect(unitOfWork.runs).toBe(0);
    expect(bookings.calls).toEqual([]);
    expect(await stateOfIpe()).toMatchObject({ name: 'Ipe Room', capacity: 8 });
  });

  it('rejects a room that does not exist', async () => {
    const { handler } = await setup();

    await expect(handler.execute(command({ name: 'Any' }, 'missing'))).rejects.toBeInstanceOf(
      RoomNotFoundError,
    );
  });
});
