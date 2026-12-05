import { InMemoryBookingRepository } from '../infrastructure/in-memory-booking.repository';
import { Booking } from './booking';
import { BookingConflictChecker } from './booking-conflict-checker';
import { BookingConflictError } from './errors/booking-conflict.error';
import { TimeSlot } from './time-slot';

const NOW = new Date('2026-11-30T12:00:00Z');

function slotBetween(start: string, end: string): TimeSlot {
  return TimeSlot.create(new Date(`2026-12-01T${start}:00Z`), new Date(`2026-12-01T${end}:00Z`));
}

function confirmedBooking(options: {
  id: string;
  roomId: string;
  companyId?: string;
  start: string;
  end: string;
}): Booking {
  return Booking.create({
    id: options.id,
    actor: {
      id: `organizer-of-${options.id}`,
      companyId: options.companyId ?? 'company-1',
      role: 'EMPLOYEE',
    },
    room: { id: options.roomId, capacity: 10, isActive: true },
    title: 'Weekly sync',
    startTime: new Date(`2026-12-01T${options.start}:00Z`),
    endTime: new Date(`2026-12-01T${options.end}:00Z`),
    guestIds: [],
    guestCandidates: [],
    allowGuestsToEdit: false,
    now: NOW,
  });
}

describe('BookingConflictChecker', () => {
  let repository: InMemoryBookingRepository;
  let checker: BookingConflictChecker;

  beforeEach(async () => {
    repository = new InMemoryBookingRepository();
    checker = new BookingConflictChecker(repository);

    await repository.save(
      confirmedBooking({ id: 'booking-1', roomId: 'room-1', start: '14:00', end: '15:00' }),
    );
  });

  it('accepts a slot in a room with no bookings', async () => {
    const slot = slotBetween('14:00', '15:00');

    await expect(checker.assertNoConflict('room-2', slot)).resolves.toBeUndefined();
  });

  it('rejects a slot that overlaps a confirmed booking in the same room', async () => {
    const slot = slotBetween('14:30', '15:30');

    await expect(checker.assertNoConflict('room-1', slot)).rejects.toBeInstanceOf(
      BookingConflictError,
    );
  });

  it('rejects an identical slot in the same room', async () => {
    const slot = slotBetween('14:00', '15:00');

    await expect(checker.assertNoConflict('room-1', slot)).rejects.toMatchObject({
      code: 'BOOKING_CONFLICT',
    });
  });

  it('accepts a slot that starts exactly when the other booking ends', async () => {
    const slot = slotBetween('15:00', '16:00');

    await expect(checker.assertNoConflict('room-1', slot)).resolves.toBeUndefined();
  });

  it('accepts a slot that ends exactly when the other booking starts', async () => {
    const slot = slotBetween('13:00', '14:00');

    await expect(checker.assertNoConflict('room-1', slot)).resolves.toBeUndefined();
  });

  it('rejects a slot that overlaps a booking from another company', async () => {
    await repository.save(
      confirmedBooking({
        id: 'booking-2',
        roomId: 'room-3',
        companyId: 'company-2',
        start: '17:00',
        end: '18:00',
      }),
    );
    const slot = slotBetween('17:30', '18:30');

    await expect(checker.assertNoConflict('room-3', slot)).rejects.toBeInstanceOf(
      BookingConflictError,
    );
  });

  it('ignores a cancelled booking', async () => {
    const cancelled = confirmedBooking({
      id: 'booking-3',
      roomId: 'room-4',
      start: '14:00',
      end: '15:00',
    });
    cancelled.cancel({
      actor: { id: 'organizer-of-booking-3', companyId: 'company-1', role: 'EMPLOYEE' },
      expectedVersion: 1,
      now: NOW,
    });
    await repository.save(cancelled);
    const slot = slotBetween('14:00', '15:00');

    await expect(checker.assertNoConflict('room-4', slot)).resolves.toBeUndefined();
  });

  describe('when editing a booking', () => {
    it('ignores the booking being edited', async () => {
      const slot = slotBetween('14:00', '15:30');

      await expect(checker.assertNoConflict('room-1', slot, 'booking-1')).resolves.toBeUndefined();
    });

    it('still rejects a slot that overlaps a different booking', async () => {
      await repository.save(
        confirmedBooking({ id: 'booking-2', roomId: 'room-1', start: '16:00', end: '17:00' }),
      );
      const slot = slotBetween('14:00', '16:30');

      await expect(checker.assertNoConflict('room-1', slot, 'booking-1')).rejects.toBeInstanceOf(
        BookingConflictError,
      );
    });
  });
});
