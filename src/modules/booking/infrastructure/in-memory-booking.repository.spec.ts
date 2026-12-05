import { Booking } from '../domain/booking';
import { InMemoryBookingRepository } from './in-memory-booking.repository';

const NOW = new Date('2026-11-30T12:00:00Z');

interface BookingOptions {
  id?: string;
  companyId?: string;
  organizerId?: string;
  guestIds?: string[];
  startTime?: Date;
}

function newBooking(options: BookingOptions = {}): Booking {
  const companyId = options.companyId ?? 'company-1';
  const guestIds = options.guestIds ?? [];
  const startTime = options.startTime ?? new Date('2026-12-01T14:00:00Z');

  return Booking.create({
    id: options.id ?? 'booking-1',
    actor: { id: options.organizerId ?? 'organizer-1', companyId, role: 'EMPLOYEE' },
    room: { id: 'room-1', capacity: 10, isActive: true },
    title: 'Sprint planning',
    startTime,
    endTime: new Date(startTime.getTime() + 60 * 60 * 1000),
    guestIds,
    guestCandidates: guestIds.map((id) => ({ id, companyId, isActive: true })),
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

describe('InMemoryBookingRepository upcoming bookings', () => {
  // 2026-12-01 11:00 in Sao Paulo: the 14:00Z booking has not started, the 13:00Z one has.
  const at = new Date('2026-12-01T14:00:00Z');

  async function seeded(): Promise<InMemoryBookingRepository> {
    const repository = new InMemoryBookingRepository();
    const cancelled = newBooking({ id: 'cancelled', startTime: new Date('2026-12-02T14:00:00Z') });
    cancelled.withdraw(NOW);

    await repository.save(
      newBooking({ id: 'upcoming', startTime: new Date('2026-12-01T15:00:00Z') }),
    );
    await repository.save(newBooking({ id: 'starting-now', startTime: at }));
    await repository.save(
      newBooking({ id: 'other-company', companyId: 'company-2', organizerId: 'organizer-9' }),
    );
    await repository.save(cancelled);
    await repository.save(
      newBooking({
        id: 'as-guest',
        organizerId: 'organizer-2',
        guestIds: ['organizer-1'],
        startTime: new Date('2026-12-03T14:00:00Z'),
      }),
    );

    return repository;
  }

  it('finds the confirmed bookings of a company that have not started yet', async () => {
    const repository = await seeded();

    const found = await repository.findUpcomingOfCompany('company-1', at);

    expect(found.map((booking) => booking.id).sort()).toEqual(['as-guest', 'upcoming']);
  });

  it('finds the upcoming bookings a user organizes or is a guest of', async () => {
    const repository = await seeded();

    const found = await repository.findUpcomingInvolving('organizer-1', at);

    expect(found.map((booking) => booking.id).sort()).toEqual(['as-guest', 'upcoming']);
  });
});
