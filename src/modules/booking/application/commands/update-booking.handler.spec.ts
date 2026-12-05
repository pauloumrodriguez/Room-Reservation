import { RuleViolationsError } from '../../../../shared/domain/rule-violations-error';
import { RecordingUnitOfWork } from '../../../../shared/testing/recording-unit-of-work';
import { RoomNotFoundError } from '../../../room/domain/errors/room-not-found.error';
import { Booking } from '../../domain/booking';
import type { BookingActor } from '../../domain/booking-actor';
import type { RoomSnapshot, UserSnapshot } from '../../domain/booking-snapshots';
import { BookingConflictError } from '../../domain/errors/booking-conflict.error';
import { BookingNotFoundError } from '../../domain/errors/booking-not-found.error';
import { InMemoryBookingRepository } from '../../infrastructure/in-memory-booking.repository';
import type { RoomReader } from '../ports/room-reader';
import {
  UpdateBookingCommand,
  type UpdateBookingChanges,
  type UpdateBookingData,
} from './update-booking.command';
import { UpdateBookingHandler } from './update-booking.handler';

const CREATED_AT = new Date('2026-11-29T12:00:00Z');
const NOW = new Date('2026-11-30T12:00:00Z');
const organizer: BookingActor = { id: 'organizer-1', companyId: 'company-1', role: 'EMPLOYEE' };
const roomOne: RoomSnapshot = { id: 'room-1', capacity: 10, isActive: true };
const roomTwo: RoomSnapshot = { id: 'room-2', capacity: 10, isActive: true };

function guest(id: string): UserSnapshot {
  return { id, companyId: 'company-1', isActive: true };
}

function seed(id: string, companyId: string, room: RoomSnapshot, start: string, end: string) {
  return Booking.create({
    id,
    actor: { id: `organizer-of-${id}`, companyId, role: 'EMPLOYEE' },
    room,
    title: 'Sprint planning',
    startTime: new Date(`2026-12-01T${start}:00Z`),
    endTime: new Date(`2026-12-01T${end}:00Z`),
    guestIds: [],
    guestCandidates: [],
    allowGuestsToEdit: false,
    now: CREATED_AT,
  });
}

async function setup(options: { rooms?: RoomSnapshot[]; users?: UserSnapshot[] } = {}) {
  const roomList = options.rooms ?? [roomOne, roomTwo];
  const userList = options.users ?? [];

  const bookings = new InMemoryBookingRepository();
  // 11:00 to 12:00 in Sao Paulo, organized by organizer-1
  await bookings.save(
    Booking.create({
      id: 'booking-1',
      actor: { id: 'organizer-1', companyId: 'company-1', role: 'EMPLOYEE' },
      room: roomOne,
      title: 'Sprint planning',
      startTime: new Date('2026-12-01T14:00:00Z'),
      endTime: new Date('2026-12-01T15:00:00Z'),
      guestIds: [],
      guestCandidates: [],
      allowGuestsToEdit: false,
      now: CREATED_AT,
    }),
  );
  // 13:00 to 14:00 in Sao Paulo, another company, in room-2
  await bookings.save(seed('other-booking', 'company-2', roomTwo, '16:00', '17:00'));

  const unitOfWork = new RecordingUnitOfWork();
  // Each lock is written down with where it happened: it only holds inside a transaction.
  const locks: string[] = [];
  const rooms: RoomReader = {
    lockForBooking: (roomId) => {
      locks.push(unitOfWork.inside ? roomId : `${roomId} outside a transaction`);

      return Promise.resolve(roomList.find((room) => room.id === roomId));
    },
  };
  const handler = new UpdateBookingHandler(
    unitOfWork,
    bookings,
    rooms,
    { lockForBooking: (ids) => Promise.resolve(userList.filter((user) => ids.includes(user.id))) },
    { now: () => NOW },
  );

  return { handler, bookings, unitOfWork, locks };
}

function command(
  changes: UpdateBookingChanges,
  overrides: Partial<UpdateBookingData> = {},
): UpdateBookingCommand {
  return new UpdateBookingCommand({
    actor: organizer,
    bookingId: 'booking-1',
    expectedVersion: 1,
    changes,
    ...overrides,
  });
}

async function violationCodesOf(action: () => Promise<unknown>): Promise<string[]> {
  try {
    await action();
  } catch (error) {
    if (error instanceof RuleViolationsError) {
      return error.violations.map((violation) => violation.code);
    }
    throw error;
  }
  return [];
}

describe('UpdateBookingHandler', () => {
  it('applies the changes and saves the booking', async () => {
    const { handler, bookings } = await setup();

    await handler.execute(command({ title: 'Sprint planning (moved)' }));

    const saved = await bookings.findById('booking-1');
    expect(saved?.title.value).toBe('Sprint planning (moved)');
    expect(saved?.version).toBe(2);
    expect(saved?.updatedAt).toEqual(NOW);
  });

  it('locks the current room and writes the change inside one transaction', async () => {
    const { handler, unitOfWork, locks } = await setup();

    await handler.execute(command({ title: 'Sprint planning (moved)' }));

    expect(locks).toEqual(['room-1']);
    expect(unitOfWork.runs).toBe(1);
  });

  it('moves the booking to another room, locking that room', async () => {
    const { handler, bookings, locks } = await setup();

    await handler.execute(command({ roomId: 'room-2' }));

    expect((await bookings.findById('booking-1'))?.roomId).toBe('room-2');
    expect(locks).toEqual(['room-2']);
  });

  it('rejects a room that does not exist and saves nothing', async () => {
    const { handler, bookings } = await setup();

    await expect(handler.execute(command({ roomId: 'room-404' }))).rejects.toBeInstanceOf(
      RoomNotFoundError,
    );
    expect((await bookings.findById('booking-1'))?.roomId).toBe('room-1');
  });

  it('answers as if a booking of another company did not exist', async () => {
    const { handler } = await setup();
    const otherCompanyAdmin: BookingActor = {
      id: 'admin-2',
      companyId: 'company-2',
      role: 'COMPANY_ADMIN',
    };

    await expect(
      handler.execute(command({ title: 'Edited' }, { actor: otherCompanyAdmin })),
    ).rejects.toBeInstanceOf(BookingNotFoundError);
  });

  it('looks the new guests up in the user directory', async () => {
    const { handler, bookings } = await setup({ users: [guest('guest-2')] });

    await handler.execute(command({ guestIds: ['guest-2'] }));

    expect((await bookings.findById('booking-1'))?.guestIds).toEqual(['guest-2']);
  });

  it('checks the capacity of the current room when the room does not change', async () => {
    const smallRoomOne = { ...roomOne, capacity: 2 };
    const { handler } = await setup({
      rooms: [smallRoomOne, roomTwo],
      users: [guest('guest-1'), guest('guest-2')],
    });

    const codes = await violationCodesOf(() =>
      handler.execute(command({ guestIds: ['guest-1', 'guest-2'] })),
    );

    expect(codes).toEqual(['ROOM_CAPACITY_EXCEEDED']);
  });

  it('rejects a change that overlaps another booking and saves nothing', async () => {
    const { handler, bookings } = await setup();
    const time = {
      startTime: new Date('2026-12-01T16:30:00Z'),
      endTime: new Date('2026-12-01T17:30:00Z'),
    };

    await expect(handler.execute(command({ roomId: 'room-2', time }))).rejects.toBeInstanceOf(
      BookingConflictError,
    );
    const saved = await bookings.findById('booking-1');
    expect(saved?.roomId).toBe('room-1');
    expect(saved?.version).toBe(1);
  });

  it('reports broken rules and saves nothing', async () => {
    const { handler, bookings } = await setup();

    const codes = await violationCodesOf(() => handler.execute(command({ title: 'ab' })));

    expect(codes).toEqual(['INVALID_BOOKING_TITLE']);
    expect((await bookings.findById('booking-1'))?.title.value).toBe('Sprint planning');
  });
});
