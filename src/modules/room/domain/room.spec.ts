import { RuleViolationsError } from '../../../shared/domain/rule-violations-error';
import { RoomHasFutureBookingsError } from './errors/room-has-future-bookings.error';
import { Room } from './room';
import { RoomCapacity } from './room-capacity';
import { RoomName } from './room-name';

const CREATED_AT = new Date('2026-11-30T12:00:00Z');
const NOW = new Date('2026-12-01T12:00:00Z');

function newRoom(): Room {
  return Room.create({ id: 'room-1', name: '  Ipe Room ', capacity: 8, now: CREATED_AT });
}

function deactivatedRoom(): Room {
  const room = newRoom();
  room.deactivate(0, CREATED_AT);

  return room;
}

function violationCodesOf(action: () => unknown): string[] {
  try {
    action();
  } catch (error) {
    if (error instanceof RuleViolationsError) {
      return error.violations.map((violation) => violation.code);
    }
    throw error;
  }
  return [];
}

describe('Room.create', () => {
  it('creates an active room with a trimmed name', () => {
    expect(newRoom().toState()).toEqual({
      id: 'room-1',
      name: 'Ipe Room',
      capacity: 8,
      isActive: true,
      createdAt: CREATED_AT,
      updatedAt: CREATED_AT,
    });
  });

  it('refuses a broken name and a broken capacity together', () => {
    const codes = violationCodesOf(() =>
      Room.create({ id: 'room-1', name: 'I', capacity: 0, now: CREATED_AT }),
    );

    expect(codes).toEqual(['INVALID_ROOM_NAME', 'INVALID_ROOM_CAPACITY']);
  });
});

describe('Room.validate', () => {
  it('turns the fields that came into value objects', () => {
    const fields = Room.validate({ name: ' Jatoba Room ', capacity: 12 });

    expect(fields.name.value).toBe('Jatoba Room');
    expect(fields.capacity.value).toBe(12);
  });

  it('leaves out the fields that did not come', () => {
    expect(Room.validate({ capacity: 12 }).name).toBeUndefined();
    expect(Room.validate({ name: 'Ipe Room' }).capacity).toBeUndefined();
  });

  it('reports every broken field at once', () => {
    const codes = violationCodesOf(() => Room.validate({ name: 'x'.repeat(61), capacity: 101 }));

    expect(codes).toEqual(['INVALID_ROOM_NAME', 'INVALID_ROOM_CAPACITY']);
  });
});

describe('Room.rename', () => {
  it('renames the room with a trimmed name', () => {
    const room = newRoom();

    room.rename(RoomName.create(' Jatoba Room  '), NOW);

    expect(room.toState()).toMatchObject({ name: 'Jatoba Room', updatedAt: NOW });
  });
});

describe('Room.changeCapacity', () => {
  it('changes the capacity when no future booking is above it', () => {
    const room = newRoom();

    room.changeCapacity(RoomCapacity.create(4), 0, NOW);

    expect(room.toState()).toMatchObject({ capacity: 4, updatedAt: NOW });
  });

  it('refuses a capacity below the participants of future bookings, saying how many', () => {
    const room = newRoom();

    const change = () => {
      room.changeCapacity(RoomCapacity.create(6), 2, NOW);
    };

    expect(change).toThrow(RoomHasFutureBookingsError);
    expect(change).toThrow('2 future bookings have more participants than the new capacity of 6.');
    expect(room.toState()).toMatchObject({ capacity: 8, updatedAt: CREATED_AT });
  });

  it('speaks of a single booking in the singular', () => {
    expect(() => {
      newRoom().changeCapacity(RoomCapacity.create(2), 1, NOW);
    }).toThrow('1 future booking has more participants than the new capacity of 2.');
  });
});

describe('Room.deactivate', () => {
  it('deactivates a room with no future booking', () => {
    const room = newRoom();

    expect(room.deactivate(0, NOW)).toBe(true);
    expect(room.toState()).toMatchObject({ isActive: false, updatedAt: NOW });
  });

  it('refuses while the room has future bookings, saying how many', () => {
    const room = newRoom();

    const deactivate = () => room.deactivate(3, NOW);

    expect(deactivate).toThrow(RoomHasFutureBookingsError);
    expect(deactivate).toThrow('The room has 3 future bookings.');
    expect(room.isActive).toBe(true);
  });

  it('speaks of a single booking in the singular', () => {
    expect(() => newRoom().deactivate(1, NOW)).toThrow('The room has 1 future booking.');
  });

  it('changes nothing on a room that is already inactive', () => {
    const room = deactivatedRoom();

    expect(room.deactivate(0, NOW)).toBe(false);
    expect(room.toState()).toMatchObject({ isActive: false, updatedAt: CREATED_AT });
  });
});

describe('Room.activate', () => {
  it('activates an inactive room', () => {
    const room = deactivatedRoom();

    expect(room.activate(NOW)).toBe(true);
    expect(room.toState()).toMatchObject({ isActive: true, updatedAt: NOW });
  });

  it('changes nothing on a room that is already active', () => {
    const room = newRoom();

    expect(room.activate(NOW)).toBe(false);
    expect(room.toState()).toMatchObject({ isActive: true, updatedAt: CREATED_AT });
  });
});

describe('Room.restore', () => {
  it('rebuilds the room from its saved state', () => {
    const state = { ...newRoom().toState(), capacity: 12, isActive: false, updatedAt: NOW };

    expect(Room.restore(state).toState()).toEqual(state);
  });
});
