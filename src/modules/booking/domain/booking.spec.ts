import { RuleViolationsError } from '../../../shared/domain/rule-violations-error';
import { Booking, type CreateBookingInput } from './booking';
import type { BookingActor } from './booking-actor';
import { BookingAlreadyCancelledError } from './errors/booking-already-cancelled.error';
import { BookingAlreadyStartedError } from './errors/booking-already-started.error';
import { BookingCancelForbiddenError } from './errors/booking-cancel-forbidden.error';
import { ConcurrentModificationError } from './errors/concurrent-modification.error';

const NOW = new Date('2026-11-30T12:00:00Z');

function validInput(overrides: Partial<CreateBookingInput> = {}): CreateBookingInput {
  return {
    id: 'booking-1',
    organizer: { id: 'organizer-1', companyId: 'company-1' },
    room: { id: 'room-1', capacity: 10, isActive: true },
    title: 'Sprint planning',
    // 11:00 to 12:00 in Sao Paulo
    startTime: new Date('2026-12-01T14:00:00Z'),
    endTime: new Date('2026-12-01T15:00:00Z'),
    guestIds: [],
    guestCandidates: [],
    allowGuestsToEdit: false,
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

  const organizer: BookingActor = { id: 'organizer-1', companyId: 'company-1', role: 'EMPLOYEE' };
  const companyAdmin: BookingActor = {
    id: 'admin-1',
    companyId: 'company-1',
    role: 'COMPANY_ADMIN',
  };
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

  function bookingWithGuest(): Booking {
    return Booking.create(
      validInput({
        guestIds: ['guest-1'],
        guestCandidates: [{ id: 'guest-1', companyId: 'company-1', isActive: true }],
        allowGuestsToEdit: true,
      }),
    );
  }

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
