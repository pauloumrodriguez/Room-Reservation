import { Booking } from '../domain/booking';
import { InMemoryBookingRepository } from './in-memory-booking.repository';

const NOW = new Date('2026-11-30T12:00:00Z');

function newBooking(): Booking {
  return Booking.create({
    id: 'booking-1',
    organizer: { id: 'organizer-1', companyId: 'company-1' },
    room: { id: 'room-1', capacity: 10, isActive: true },
    title: 'Sprint planning',
    startTime: new Date('2026-12-01T14:00:00Z'),
    endTime: new Date('2026-12-01T15:00:00Z'),
    guestIds: [],
    guestCandidates: [],
    allowGuestsToEdit: false,
    now: NOW,
  });
}

const cancelInput = {
  actor: { id: 'organizer-1', companyId: 'company-1', role: 'EMPLOYEE' as const },
  expectedVersion: 1,
  now: NOW,
};

describe('InMemoryBookingRepository', () => {
  it('returns undefined for a booking that was never saved', async () => {
    const repository = new InMemoryBookingRepository();

    expect(await repository.findById('missing')).toBeUndefined();
  });

  it('keeps a change only after it is saved, like a database', async () => {
    const repository = new InMemoryBookingRepository();
    await repository.save(newBooking());

    const loaded = await repository.findById('booking-1');
    loaded?.cancel(cancelInput);

    expect((await repository.findById('booking-1'))?.status).toBe('CONFIRMED');
  });

  it('returns the saved change on the next read', async () => {
    const repository = new InMemoryBookingRepository();
    const booking = newBooking();
    await repository.save(booking);

    booking.cancel(cancelInput);
    await repository.save(booking);

    expect((await repository.findById('booking-1'))?.status).toBe('CANCELLED');
  });
});
