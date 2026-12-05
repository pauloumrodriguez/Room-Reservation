import { Booking } from '../domain/booking';
import { InMemoryBookingRepository } from '../infrastructure/in-memory-booking.repository';
import { ReleaseUpcomingBookings } from './release-upcoming-bookings';

const CREATED_AT = new Date('2026-11-29T12:00:00Z');
// 2026-12-01 10:00 in Sao Paulo
const NOW = new Date('2026-12-01T13:00:00Z');

interface BookingOptions {
  id: string;
  organizerId?: string;
  guestIds?: string[];
  startTime?: Date;
}

function booking({ id, organizerId, guestIds = [], startTime }: BookingOptions): Booking {
  const start = startTime ?? new Date('2026-12-01T14:00:00Z');

  return Booking.create({
    id,
    actor: { id: organizerId ?? 'organizer-1', companyId: 'company-1', role: 'EMPLOYEE' },
    room: { id: 'room-1', capacity: 10, isActive: true },
    title: 'Sprint planning',
    startTime: start,
    endTime: new Date(start.getTime() + 60 * 60 * 1000),
    guestIds,
    guestCandidates: guestIds.map((guestId) => ({
      id: guestId,
      companyId: 'company-1',
      isActive: true,
    })),
    allowGuestsToEdit: false,
    now: CREATED_AT,
  });
}

async function setup(...bookings: Booking[]) {
  const repository = new InMemoryBookingRepository();

  for (const item of bookings) {
    await repository.save(item);
  }

  return { repository, release: new ReleaseUpcomingBookings(repository) };
}

describe('ReleaseUpcomingBookings', () => {
  it('cancels every upcoming booking of the company', async () => {
    const { repository, release } = await setup(
      booking({ id: 'b1' }),
      booking({ id: 'b2', organizerId: 'organizer-2' }),
    );

    await release.withdrawUpcomingOfCompany('company-1', NOW);

    expect((await repository.findById('b1'))?.status).toBe('CANCELLED');
    expect((await repository.findById('b2'))?.status).toBe('CANCELLED');
    expect((await repository.findById('b1'))?.updatedAt).toEqual(NOW);
  });

  it('leaves a booking that has already started as it is', async () => {
    const { repository, release } = await setup(booking({ id: 'b1' }));

    await release.withdrawUpcomingOfCompany('company-1', new Date('2026-12-01T14:30:00Z'));

    expect((await repository.findById('b1'))?.status).toBe('CONFIRMED');
  });

  it('cancels the upcoming bookings a user organizes', async () => {
    const { repository, release } = await setup(
      booking({ id: 'mine', organizerId: 'leaving' }),
      booking({ id: 'not-mine', organizerId: 'staying' }),
    );

    await release.releaseUser('leaving', NOW);

    expect((await repository.findById('mine'))?.status).toBe('CANCELLED');
    expect((await repository.findById('not-mine'))?.status).toBe('CONFIRMED');
  });

  it('takes the user off the guest list of the bookings they do not organize', async () => {
    const { repository, release } = await setup(
      booking({ id: 'b1', organizerId: 'staying', guestIds: ['leaving', 'guest-2'] }),
    );

    await release.releaseUser('leaving', NOW);

    const saved = await repository.findById('b1');
    expect(saved?.status).toBe('CONFIRMED');
    expect(saved?.guestIds).toEqual(['guest-2']);
    expect(saved?.version).toBe(2);
  });
});
