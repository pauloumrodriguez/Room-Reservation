import { RuleViolationsError } from '../../../shared/domain/rule-violations-error';
import { Booking, type CreateBookingInput, type EditBookingInput } from './booking';
import type { BookingActor } from './booking-actor';
import type { UserSnapshot } from './booking-snapshots';
import { BookingAlreadyCancelledError } from './errors/booking-already-cancelled.error';
import { BookingAlreadyStartedError } from './errors/booking-already-started.error';
import { BookingCancelForbiddenError } from './errors/booking-cancel-forbidden.error';
import { BookingEditForbiddenError } from './errors/booking-edit-forbidden.error';
import { BookingCreateForbiddenError } from './errors/booking-create-forbidden.error';
import { ConcurrentModificationError } from './errors/concurrent-modification.error';
import { GuestCannotChangeFieldError } from './errors/guest-cannot-change-field.error';

const NOW = new Date('2026-11-30T12:00:00Z');

function validInput(overrides: Partial<CreateBookingInput> = {}): CreateBookingInput {
  return {
    id: 'booking-1',
    actor: { id: 'organizer-1', companyId: 'company-1', role: 'EMPLOYEE' },
    room: { id: 'room-1', capacity: 10, isActive: true },
    title: 'Sprint planning',
    // 11:00 to 12:00 in Sao Paulo
    startTime: new Date('2026-12-01T14:00:00Z'),
    endTime: new Date('2026-12-01T15:00:00Z'),
    guestIds: [],
    guestCandidates: [],
    now: NOW,
    ...overrides,
  };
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

const organizer: BookingActor = { id: 'organizer-1', companyId: 'company-1', role: 'EMPLOYEE' };
const companyAdmin: BookingActor = { id: 'admin-1', companyId: 'company-1', role: 'COMPANY_ADMIN' };
const otherCompanyAdmin: BookingActor = {
  id: 'admin-2',
  companyId: 'company-2',
  role: 'COMPANY_ADMIN',
};
const colleague: BookingActor = { id: 'employee-2', companyId: 'company-1', role: 'EMPLOYEE' };
const guestEditor: BookingActor = { id: 'guest-1', companyId: 'company-1', role: 'EMPLOYEE' };
const buildingAdmin: BookingActor = {
  id: 'building-admin',
  companyId: null,
  role: 'BUILDING_ADMIN',
};

function guest(id: string): UserSnapshot {
  return { id, companyId: 'company-1', isActive: true };
}

function bookingWithGuest(allowGuestsToEdit = true): Booking {
  return Booking.create(
    validInput({ guestIds: ['guest-1'], guestCandidates: [guest('guest-1')], allowGuestsToEdit }),
  );
}

describe('Booking.create', () => {
  it('creates a confirmed booking at version 1', () => {
    const booking = Booking.create(validInput());

    expect(booking.id).toBe('booking-1');
    expect(booking.roomId).toBe('room-1');
    expect(booking.organizerId).toBe('organizer-1');
    expect(booking.companyId).toBe('company-1');
    expect(booking.title.value).toBe('Sprint planning');
    expect(booking.slot.startTime).toEqual(new Date('2026-12-01T14:00:00Z'));
    expect(booking.slot.endTime).toEqual(new Date('2026-12-01T15:00:00Z'));
    expect(booking.guestIds).toEqual([]);
    expect(booking.allowGuestsToEdit).toBe(false);
    expect(booking.status).toBe('CONFIRMED');
    expect(booking.version).toBe(1);
    expect(booking.createdAt).toEqual(NOW);
    expect(booking.updatedAt).toEqual(NOW);
  });

  // docs/01, general authorship rules.
  describe('authorship', () => {
    it('makes whoever creates the booking its organizer', () => {
      const booking = Booking.create(
        validInput({ actor: { id: 'admin-1', companyId: 'company-1', role: 'COMPANY_ADMIN' } }),
      );

      expect(booking.organizerId).toBe('admin-1');
      expect(booking.companyId).toBe('company-1');
    });

    it('refuses the building admin, who cannot book', () => {
      expect(() => Booking.create(validInput({ actor: buildingAdmin }))).toThrow(
        BookingCreateForbiddenError,
      );
    });

    it('refuses the building admin even with a company, by the role alone', () => {
      const withCompany: BookingActor = { ...buildingAdmin, companyId: 'company-1' };

      expect(() => Booking.create(validInput({ actor: withCompany }))).toThrow(
        BookingCreateForbiddenError,
      );
    });

    it('refuses an actor with no company, whatever the role says', () => {
      expect(() =>
        Booking.create(validInput({ actor: { id: 'x', companyId: null, role: 'EMPLOYEE' } })),
      ).toThrow(BookingCreateForbiddenError);
    });

    it('does not let guests edit unless the organizer says so', () => {
      expect(Booking.create(validInput()).allowGuestsToEdit).toBe(false);
      expect(Booking.create(validInput({ allowGuestsToEdit: true })).allowGuestsToEdit).toBe(true);
    });

    it('names the organizer of an actor before anything is checked', () => {
      expect(Booking.organizerOf(organizer)).toEqual({ id: 'organizer-1', companyId: 'company-1' });
      expect(() => Booking.organizerOf(buildingAdmin)).toThrow(BookingCreateForbiddenError);
    });
  });

  describe('room', () => {
    it('rejects an inactive room', () => {
      const input = validInput({ room: { id: 'room-1', capacity: 10, isActive: false } });

      expect(violationCodesOf(() => Booking.create(input))).toEqual(['ROOM_INACTIVE']);
    });
  });

  describe('time', () => {
    it('reports the violations of the time slot', () => {
      // 07:00 to 08:00 in Sao Paulo
      const input = validInput({
        startTime: new Date('2026-12-01T10:00:00Z'),
        endTime: new Date('2026-12-01T11:00:00Z'),
      });

      expect(violationCodesOf(() => Booking.create(input))).toEqual(['OUTSIDE_BUSINESS_HOURS']);
    });

    it('accepts a booking that starts exactly now', () => {
      const input = validInput({ now: new Date('2026-12-01T14:00:00Z') });

      expect(violationCodesOf(() => Booking.create(input))).toEqual([]);
    });

    it('rejects a booking that started one second ago', () => {
      const input = validInput({ now: new Date('2026-12-01T14:00:01Z') });

      expect(violationCodesOf(() => Booking.create(input))).toEqual(['BOOKING_IN_PAST']);
    });
  });

  describe('guests', () => {
    const colleague = { id: 'guest-1', companyId: 'company-1', isActive: true };

    it('keeps each guest only once', () => {
      const input = validInput({
        guestIds: ['guest-1', 'guest-1'],
        guestCandidates: [colleague],
      });

      const booking = Booking.create(input);

      expect(booking.guestIds).toEqual(['guest-1']);
    });

    it('rejects a guest that was not found', () => {
      const input = validInput({ guestIds: ['ghost'], guestCandidates: [] });

      expect(violationCodesOf(() => Booking.create(input))).toEqual(['INVALID_GUEST']);
    });

    it('rejects an inactive guest', () => {
      const input = validInput({
        guestIds: ['guest-1'],
        guestCandidates: [{ ...colleague, isActive: false }],
      });

      expect(violationCodesOf(() => Booking.create(input))).toEqual(['INVALID_GUEST']);
    });

    it('rejects a guest from another company', () => {
      const input = validInput({
        guestIds: ['guest-1'],
        guestCandidates: [{ ...colleague, companyId: 'company-2' }],
      });

      expect(violationCodesOf(() => Booking.create(input))).toEqual(['INVALID_GUEST']);
    });

    it('rejects the organizer on the guest list', () => {
      const input = validInput({ guestIds: ['organizer-1'] });

      expect(violationCodesOf(() => Booking.create(input))).toEqual(['ORGANIZER_CANNOT_BE_GUEST']);
    });
  });

  describe('capacity', () => {
    const guests = [
      { id: 'guest-1', companyId: 'company-1', isActive: true },
      { id: 'guest-2', companyId: 'company-1', isActive: true },
    ];

    it('rejects more participants than the capacity', () => {
      const input = validInput({
        room: { id: 'room-1', capacity: 2, isActive: true },
        guestIds: ['guest-1', 'guest-2'],
        guestCandidates: guests,
      });

      expect(violationCodesOf(() => Booking.create(input))).toEqual(['ROOM_CAPACITY_EXCEEDED']);
    });

    it('accepts exactly the capacity of the room', () => {
      const input = validInput({
        room: { id: 'room-1', capacity: 3, isActive: true },
        guestIds: ['guest-1', 'guest-2'],
        guestCandidates: guests,
      });

      expect(violationCodesOf(() => Booking.create(input))).toEqual([]);
    });

    it('counts a duplicated guest only once', () => {
      const input = validInput({
        room: { id: 'room-1', capacity: 2, isActive: true },
        guestIds: ['guest-1', 'guest-1'],
        guestCandidates: guests,
      });

      expect(violationCodesOf(() => Booking.create(input))).toEqual([]);
    });
  });

  describe('title', () => {
    it('rejects an invalid title', () => {
      const input = validInput({ title: 'ab' });

      expect(violationCodesOf(() => Booking.create(input))).toEqual(['INVALID_BOOKING_TITLE']);
    });
  });

  it('reports all violations at once, in the order of the contract', () => {
    const input = validInput({
      room: { id: 'room-1', capacity: 10, isActive: false },
      now: new Date('2026-12-01T15:00:00Z'),
      guestIds: ['ghost'],
      title: 'ab',
    });

    expect(violationCodesOf(() => Booking.create(input))).toEqual([
      'ROOM_INACTIVE',
      'BOOKING_IN_PAST',
      'INVALID_GUEST',
      'INVALID_BOOKING_TITLE',
    ]);
  });
});

describe('Booking.cancel', () => {
  // 12:00 on the day before the booking, in Sao Paulo: 09:00
  const CANCEL_TIME = new Date('2026-11-30T15:00:00Z');

  it('cancels the booking, keeps it and moves it to the next version', () => {
    const booking = Booking.create(validInput());

    booking.cancel({ actor: organizer, expectedVersion: 1, now: CANCEL_TIME });

    expect(booking.status).toBe('CANCELLED');
    expect(booking.version).toBe(2);
    expect(booking.updatedAt).toEqual(CANCEL_TIME);
    expect(booking.createdAt).toEqual(NOW);
  });

  describe('who can cancel', () => {
    it('lets the admin of the same company cancel a booking organized by someone else', () => {
      const booking = Booking.create(validInput());

      booking.cancel({ actor: companyAdmin, expectedVersion: 1, now: CANCEL_TIME });

      expect(booking.status).toBe('CANCELLED');
    });

    it('rejects a guest, even one who is allowed to edit', () => {
      const booking = bookingWithGuest();

      expect(() => {
        booking.cancel({ actor: guestEditor, expectedVersion: 1, now: CANCEL_TIME });
      }).toThrow(BookingCancelForbiddenError);
      expect(booking.status).toBe('CONFIRMED');
    });

    it('rejects an employee who is not the organizer', () => {
      const booking = Booking.create(validInput());

      expect(() => {
        booking.cancel({ actor: colleague, expectedVersion: 1, now: CANCEL_TIME });
      }).toThrow(BookingCancelForbiddenError);
    });

    it('rejects the admin of another company', () => {
      const booking = Booking.create(validInput());

      expect(() => {
        booking.cancel({ actor: otherCompanyAdmin, expectedVersion: 1, now: CANCEL_TIME });
      }).toThrow(BookingCancelForbiddenError);
    });

    it('rejects the building admin', () => {
      const booking = Booking.create(validInput());

      expect(() => {
        booking.cancel({ actor: buildingAdmin, expectedVersion: 1, now: CANCEL_TIME });
      }).toThrow(BookingCancelForbiddenError);
    });

    it('checks permission before anything else, so nothing leaks to who cannot cancel', () => {
      const booking = Booking.create(validInput());
      booking.cancel({ actor: organizer, expectedVersion: 1, now: CANCEL_TIME });

      expect(() => {
        booking.cancel({ actor: colleague, expectedVersion: 99, now: CANCEL_TIME });
      }).toThrow(BookingCancelForbiddenError);
    });
  });

  describe('version', () => {
    it('rejects a stale version and leaves the booking untouched', () => {
      const booking = Booking.create(validInput());

      expect(() => {
        booking.cancel({ actor: organizer, expectedVersion: 2, now: CANCEL_TIME });
      }).toThrow(ConcurrentModificationError);
      expect(booking.status).toBe('CONFIRMED');
      expect(booking.version).toBe(1);
    });
  });

  describe('state', () => {
    it('rejects a booking that is already cancelled', () => {
      const booking = Booking.create(validInput());
      booking.cancel({ actor: organizer, expectedVersion: 1, now: CANCEL_TIME });

      expect(() => {
        booking.cancel({ actor: organizer, expectedVersion: 2, now: CANCEL_TIME });
      }).toThrow(BookingAlreadyCancelledError);
    });

    it('rejects a booking that has already started', () => {
      const booking = Booking.create(validInput());
      const afterStart = new Date('2026-12-01T14:30:00Z');

      expect(() => {
        booking.cancel({ actor: organizer, expectedVersion: 1, now: afterStart });
      }).toThrow(BookingAlreadyStartedError);
    });

    it('rejects a cancellation made exactly when the booking starts', () => {
      const booking = Booking.create(validInput());
      const atStart = new Date('2026-12-01T14:00:00Z');

      expect(() => {
        booking.cancel({ actor: organizer, expectedVersion: 1, now: atStart });
      }).toThrow(BookingAlreadyStartedError);
    });

    it('accepts a cancellation one second before the booking starts', () => {
      const booking = Booking.create(validInput());
      const justBefore = new Date('2026-12-01T13:59:59Z');

      booking.cancel({ actor: organizer, expectedVersion: 1, now: justBefore });

      expect(booking.status).toBe('CANCELLED');
    });

    it('reports a cancelled booking as cancelled even after its time has passed', () => {
      const booking = Booking.create(validInput());
      booking.cancel({ actor: organizer, expectedVersion: 1, now: CANCEL_TIME });
      const afterStart = new Date('2026-12-01T14:30:00Z');

      expect(() => {
        booking.cancel({ actor: organizer, expectedVersion: 2, now: afterStart });
      }).toThrow(BookingAlreadyCancelledError);
    });
  });
});

describe('Booking.edit', () => {
  // 12:00 on the day before the booking, in Sao Paulo: 09:00
  const EDIT_TIME = new Date('2026-11-30T15:00:00Z');
  const room = { id: 'room-1', capacity: 10, isActive: true };

  function editInput(overrides: Partial<EditBookingInput> = {}): EditBookingInput {
    return {
      actor: organizer,
      expectedVersion: 1,
      now: EDIT_TIME,
      room,
      guestCandidates: [],
      changes: {},
      ...overrides,
    };
  }

  describe('changes', () => {
    it('changes the title, keeps the rest and moves to the next version', () => {
      const booking = Booking.create(validInput());

      booking.edit(editInput({ changes: { title: 'Sprint planning (moved)' } }));

      expect(booking.title.value).toBe('Sprint planning (moved)');
      expect(booking.slot.startTime).toEqual(new Date('2026-12-01T14:00:00Z'));
      expect(booking.roomId).toBe('room-1');
      expect(booking.guestIds).toEqual([]);
      expect(booking.allowGuestsToEdit).toBe(false);
      expect(booking.status).toBe('CONFIRMED');
      expect(booking.version).toBe(2);
      expect(booking.updatedAt).toEqual(EDIT_TIME);
      expect(booking.createdAt).toEqual(NOW);
    });

    it('changes the time', () => {
      const booking = Booking.create(validInput());
      // 12:00 to 13:00 in Sao Paulo
      const time = {
        startTime: new Date('2026-12-01T15:00:00Z'),
        endTime: new Date('2026-12-01T16:00:00Z'),
      };

      booking.edit(editInput({ changes: { time } }));

      expect(booking.slot.startTime).toEqual(time.startTime);
      expect(booking.slot.endTime).toEqual(time.endTime);
    });

    it('moves the booking to another room', () => {
      const booking = Booking.create(validInput());

      booking.edit(editInput({ room: { id: 'room-2', capacity: 10, isActive: true } }));

      expect(booking.roomId).toBe('room-2');
    });

    it('replaces the whole guest list', () => {
      const booking = bookingWithGuest();

      booking.edit(
        editInput({ guestCandidates: [guest('guest-2')], changes: { guestIds: ['guest-2'] } }),
      );

      expect(booking.guestIds).toEqual(['guest-2']);
    });

    it('changes whether guests can edit', () => {
      const booking = Booking.create(validInput());

      booking.edit(editInput({ changes: { allowGuestsToEdit: true } }));

      expect(booking.allowGuestsToEdit).toBe(true);
    });

    it('keeps the current guests, without checking them again, when the list is not sent', () => {
      const booking = bookingWithGuest();

      booking.edit(editInput({ changes: { title: 'Sprint planning (moved)' } }));

      expect(booking.guestIds).toEqual(['guest-1']);
    });
  });

  describe('who can edit', () => {
    it('lets the admin of the same company edit a booking organized by someone else', () => {
      const booking = Booking.create(validInput());

      booking.edit(editInput({ actor: companyAdmin, changes: { title: 'Edited by admin' } }));

      expect(booking.title.value).toBe('Edited by admin');
    });

    it('lets a guest edit when the organizer allowed it', () => {
      const booking = bookingWithGuest(true);

      booking.edit(editInput({ actor: guestEditor, changes: { title: 'Edited by guest' } }));

      expect(booking.title.value).toBe('Edited by guest');
    });

    it('lets a guest remove themselves from the list', () => {
      const booking = bookingWithGuest(true);

      booking.edit(editInput({ actor: guestEditor, changes: { guestIds: [] } }));

      expect(booking.guestIds).toEqual([]);
    });

    it('rejects a guest when the organizer did not allow guests to edit', () => {
      const booking = bookingWithGuest(false);

      expect(() => {
        booking.edit(editInput({ actor: guestEditor, changes: { title: 'Edited by guest' } }));
      }).toThrow(BookingEditForbiddenError);
    });

    it('rejects an employee who is neither organizer nor guest, even if guests can edit', () => {
      const booking = bookingWithGuest(true);

      expect(() => {
        booking.edit(editInput({ actor: colleague, changes: { title: 'Edited by colleague' } }));
      }).toThrow(BookingEditForbiddenError);
    });

    it('rejects the admin of another company', () => {
      const booking = Booking.create(validInput());

      expect(() => {
        booking.edit(editInput({ actor: otherCompanyAdmin, changes: { title: 'Edited' } }));
      }).toThrow(BookingEditForbiddenError);
    });

    it('rejects the building admin', () => {
      const booking = Booking.create(validInput());

      expect(() => {
        booking.edit(editInput({ actor: buildingAdmin, changes: { title: 'Edited' } }));
      }).toThrow(BookingEditForbiddenError);
    });

    it('rejects a guest who tries to change whether guests can edit', () => {
      const booking = bookingWithGuest(true);

      expect(() => {
        booking.edit(editInput({ actor: guestEditor, changes: { allowGuestsToEdit: true } }));
      }).toThrow(GuestCannotChangeFieldError);
      expect(booking.version).toBe(1);
    });

    it('lets an admin who is also a guest change whether guests can edit', () => {
      const booking = Booking.create(
        validInput({
          guestIds: ['admin-1'],
          guestCandidates: [guest('admin-1')],
          allowGuestsToEdit: true,
        }),
      );

      booking.edit(editInput({ actor: companyAdmin, changes: { allowGuestsToEdit: false } }));

      expect(booking.allowGuestsToEdit).toBe(false);
    });

    it('checks permission before anything else, so nothing leaks to who cannot edit', () => {
      const booking = Booking.create(validInput());
      booking.cancel({ actor: organizer, expectedVersion: 1, now: EDIT_TIME });

      expect(() => {
        booking.edit(
          editInput({ actor: colleague, expectedVersion: 99, changes: { title: 'Edited' } }),
        );
      }).toThrow(BookingEditForbiddenError);
    });
  });

  describe('version', () => {
    it('rejects a stale version and leaves the booking untouched', () => {
      const booking = Booking.create(validInput());

      expect(() => {
        booking.edit(editInput({ expectedVersion: 2, changes: { title: 'Edited' } }));
      }).toThrow(ConcurrentModificationError);
      expect(booking.title.value).toBe('Sprint planning');
      expect(booking.version).toBe(1);
    });
  });

  describe('state', () => {
    it('rejects a booking that is already cancelled', () => {
      const booking = Booking.create(validInput());
      booking.cancel({ actor: organizer, expectedVersion: 1, now: EDIT_TIME });

      expect(() => {
        booking.edit(editInput({ expectedVersion: 2, changes: { title: 'Edited' } }));
      }).toThrow(BookingAlreadyCancelledError);
    });

    it('rejects a booking that has already started', () => {
      const booking = Booking.create(validInput());
      const atStart = new Date('2026-12-01T14:00:00Z');

      expect(() => {
        booking.edit(editInput({ now: atStart, changes: { title: 'Edited' } }));
      }).toThrow(BookingAlreadyStartedError);
    });

    it('reports a started booking before reporting broken rules', () => {
      const booking = Booking.create(validInput());
      const afterStart = new Date('2026-12-01T14:30:00Z');

      expect(() => {
        booking.edit(editInput({ now: afterStart, changes: { title: 'ab' } }));
      }).toThrow(BookingAlreadyStartedError);
    });
  });

  describe('rules', () => {
    it('rejects an inactive room', () => {
      const booking = Booking.create(validInput());
      const inactiveRoom = { id: 'room-2', capacity: 10, isActive: false };

      const codes = violationCodesOf(() => {
        booking.edit(editInput({ room: inactiveRoom }));
      });

      expect(codes).toEqual(['ROOM_INACTIVE']);
    });

    it('rejects a room too small for the organizer and the current guests', () => {
      const booking = Booking.create(
        validInput({
          guestIds: ['guest-1', 'guest-2'],
          guestCandidates: [guest('guest-1'), guest('guest-2')],
        }),
      );
      const smallRoom = { id: 'room-2', capacity: 2, isActive: true };

      const codes = violationCodesOf(() => {
        booking.edit(editInput({ room: smallRoom }));
      });

      expect(codes).toEqual(['ROOM_CAPACITY_EXCEEDED']);
    });

    it('reports the violations of the new time slot', () => {
      const booking = Booking.create(validInput());
      // 07:00 to 08:00 in Sao Paulo
      const time = {
        startTime: new Date('2026-12-01T10:00:00Z'),
        endTime: new Date('2026-12-01T11:00:00Z'),
      };

      const codes = violationCodesOf(() => {
        booking.edit(editInput({ changes: { time } }));
      });

      expect(codes).toEqual(['OUTSIDE_BUSINESS_HOURS']);
    });

    it('rejects a new time in the past', () => {
      const booking = Booking.create(validInput());
      // 10:00 in Sao Paulo, an hour before the booking starts
      const now = new Date('2026-12-01T13:00:00Z');
      // 08:00 to 08:30 in Sao Paulo, already gone
      const time = {
        startTime: new Date('2026-12-01T11:00:00Z'),
        endTime: new Date('2026-12-01T11:30:00Z'),
      };

      const codes = violationCodesOf(() => {
        booking.edit(editInput({ now, changes: { time } }));
      });

      expect(codes).toEqual(['BOOKING_IN_PAST']);
    });

    it('rejects an invalid title', () => {
      const booking = Booking.create(validInput());

      const codes = violationCodesOf(() => {
        booking.edit(editInput({ changes: { title: 'ab' } }));
      });

      expect(codes).toEqual(['INVALID_BOOKING_TITLE']);
    });

    it('rejects a guest that does not exist', () => {
      const booking = Booking.create(validInput());

      const codes = violationCodesOf(() => {
        booking.edit(editInput({ changes: { guestIds: ['ghost'] } }));
      });

      expect(codes).toEqual(['INVALID_GUEST']);
    });

    it('rejects a guest from another company', () => {
      const booking = Booking.create(validInput());
      const outsider = { id: 'outsider', companyId: 'company-2', isActive: true };

      const codes = violationCodesOf(() => {
        booking.edit(
          editInput({ guestCandidates: [outsider], changes: { guestIds: ['outsider'] } }),
        );
      });

      expect(codes).toEqual(['INVALID_GUEST']);
    });

    it('rejects the organizer on the guest list', () => {
      const booking = Booking.create(validInput());

      const codes = violationCodesOf(() => {
        booking.edit(editInput({ changes: { guestIds: ['organizer-1'] } }));
      });

      expect(codes).toEqual(['ORGANIZER_CANNOT_BE_GUEST']);
    });

    it('rejects a guest list that does not fit in the room', () => {
      const booking = Booking.create(validInput());
      const smallRoom = { id: 'room-1', capacity: 2, isActive: true };

      const codes = violationCodesOf(() => {
        booking.edit(
          editInput({
            room: smallRoom,
            guestCandidates: [guest('guest-1'), guest('guest-2')],
            changes: { guestIds: ['guest-1', 'guest-2'] },
          }),
        );
      });

      expect(codes).toEqual(['ROOM_CAPACITY_EXCEEDED']);
    });

    it('reports all violations at once and changes nothing', () => {
      const booking = Booking.create(validInput());
      const now = new Date('2026-12-01T13:00:00Z');
      const inactiveRoom = { id: 'room-2', capacity: 10, isActive: false };
      const time = {
        startTime: new Date('2026-12-01T11:00:00Z'),
        endTime: new Date('2026-12-01T11:30:00Z'),
      };

      const codes = violationCodesOf(() => {
        booking.edit(
          editInput({
            now,
            room: inactiveRoom,
            changes: { time, guestIds: ['ghost'], title: 'ab' },
          }),
        );
      });

      expect(codes).toEqual([
        'ROOM_INACTIVE',
        'BOOKING_IN_PAST',
        'INVALID_GUEST',
        'INVALID_BOOKING_TITLE',
      ]);
      expect(booking.version).toBe(1);
      expect(booking.roomId).toBe('room-1');
      expect(booking.title.value).toBe('Sprint planning');
    });
  });
});

describe('Booking state', () => {
  const LATER = new Date('2026-11-30T15:00:00Z');

  it('exposes its whole state as plain data', () => {
    const booking = bookingWithGuest();
    booking.cancel({ actor: organizer, expectedVersion: 1, now: LATER });

    expect(booking.toState()).toEqual({
      id: 'booking-1',
      roomId: 'room-1',
      organizerId: 'organizer-1',
      companyId: 'company-1',
      title: 'Sprint planning',
      startTime: new Date('2026-12-01T14:00:00Z'),
      endTime: new Date('2026-12-01T15:00:00Z'),
      guestIds: ['guest-1'],
      allowGuestsToEdit: true,
      status: 'CANCELLED',
      version: 2,
      createdAt: NOW,
      updatedAt: LATER,
    });
  });

  it('restores a saved booking, even one whose time has already passed', () => {
    const state = {
      id: 'booking-9',
      roomId: 'room-3',
      organizerId: 'organizer-9',
      companyId: 'company-9',
      title: 'Old retrospective',
      // 10:00 to 11:00 in Sao Paulo, long gone
      startTime: new Date('2025-06-02T13:00:00Z'),
      endTime: new Date('2025-06-02T14:00:00Z'),
      guestIds: ['guest-9'],
      allowGuestsToEdit: false,
      status: 'CONFIRMED' as const,
      version: 3,
      createdAt: new Date('2025-06-01T12:00:00Z'),
      updatedAt: new Date('2025-06-01T13:00:00Z'),
    };

    const booking = Booking.restore(state);

    expect(booking.toState()).toEqual(state);
    expect(booking.title.value).toBe('Old retrospective');
    expect(booking.slot.startTime).toEqual(state.startTime);
  });

  // The guest list is an array, which anyone holding it could change: the booking
  // keeps its own copy and hands out a frozen one.
  it('keeps its own copy of the guest list', () => {
    const guestIds = ['guest-1'];
    const booking = Booking.create(
      validInput({ guestIds, guestCandidates: [guest('guest-1'), guest('guest-2')] }),
    );

    guestIds.push('guest-2');

    expect(booking.guestIds).toEqual(['guest-1']);
    expect(Object.isFrozen(booking.guestIds)).toBe(true);
    expect(Object.isFrozen(booking.toState().guestIds)).toBe(true);
  });

  it('copies the guest list it is restored from', () => {
    const guestIds = ['guest-9'];
    const booking = Booking.restore({
      id: 'booking-9',
      roomId: 'room-3',
      organizerId: 'organizer-9',
      companyId: 'company-9',
      title: 'Retrospective',
      startTime: new Date('2026-12-01T14:00:00Z'),
      endTime: new Date('2026-12-01T15:00:00Z'),
      guestIds,
      allowGuestsToEdit: false,
      status: 'CONFIRMED',
      version: 1,
      createdAt: NOW,
      updatedAt: NOW,
    });

    guestIds.push('intruder');

    expect(booking.guestIds).toEqual(['guest-9']);
    expect(Object.isFrozen(booking.guestIds)).toBe(true);
  });
});

describe('Booking.withdraw', () => {
  const beforeStart = new Date('2026-12-01T13:59:59Z');

  it('cancels an upcoming booking on behalf of the system and moves to the next version', () => {
    const booking = Booking.create(validInput());

    expect(booking.withdraw(beforeStart)).toBe(true);
    expect(booking.status).toBe('CANCELLED');
    expect(booking.version).toBe(2);
    expect(booking.updatedAt).toEqual(beforeStart);
  });

  it('leaves a booking that has already started as it is', () => {
    const booking = Booking.create(validInput());

    expect(booking.withdraw(new Date('2026-12-01T14:00:00Z'))).toBe(false);
    expect(booking.status).toBe('CONFIRMED');
    expect(booking.version).toBe(1);
  });

  it('leaves a booking that is already cancelled as it is', () => {
    const booking = Booking.create(validInput());
    booking.withdraw(NOW);

    expect(booking.withdraw(beforeStart)).toBe(false);
    expect(booking.version).toBe(2);
    expect(booking.updatedAt).toEqual(NOW);
  });
});

describe('Booking.removeGuest', () => {
  const beforeStart = new Date('2026-12-01T13:59:59Z');

  function bookingWithGuests(): Booking {
    return Booking.create(
      validInput({
        guestIds: ['guest-1', 'guest-2'],
        guestCandidates: [guest('guest-1'), guest('guest-2')],
      }),
    );
  }

  it('takes the guest off an upcoming booking and moves to the next version', () => {
    const booking = bookingWithGuests();

    expect(booking.removeGuest('guest-1', beforeStart)).toBe(true);
    expect(booking.guestIds).toEqual(['guest-2']);
    expect(booking.status).toBe('CONFIRMED');
    expect(booking.version).toBe(2);
    expect(booking.updatedAt).toEqual(beforeStart);
  });

  it('changes nothing when the user is not a guest', () => {
    const booking = bookingWithGuests();

    expect(booking.removeGuest('someone-else', beforeStart)).toBe(false);
    expect(booking.guestIds).toEqual(['guest-1', 'guest-2']);
    expect(booking.version).toBe(1);
  });

  it('leaves a booking that has already started as it is', () => {
    const booking = bookingWithGuests();

    expect(booking.removeGuest('guest-1', new Date('2026-12-01T14:00:00Z'))).toBe(false);
    expect(booking.guestIds).toEqual(['guest-1', 'guest-2']);
  });

  it('leaves a cancelled booking as it is', () => {
    const booking = bookingWithGuests();
    booking.withdraw(NOW);

    expect(booking.removeGuest('guest-1', beforeStart)).toBe(false);
    expect(booking.guestIds).toEqual(['guest-1', 'guest-2']);
  });
});
