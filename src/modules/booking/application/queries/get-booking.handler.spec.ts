import type { BookingActor } from '../../domain/booking-actor';
import { BookingNotFoundError } from '../../domain/errors/booking-not-found.error';
import type { BookingView, BookingViewReader } from '../ports/booking-view-reader';
import { GetBookingHandler } from './get-booking.handler';
import { GetBookingQuery } from './get-booking.query';

const ana: BookingActor = { id: 'ana', companyId: 'acme', role: 'EMPLOYEE' };
const buildingAdmin: BookingActor = { id: 'admin', companyId: null, role: 'BUILDING_ADMIN' };

const PLANNING: BookingView = {
  id: 'planning',
  roomId: 'main',
  title: 'Sprint planning',
  startTime: new Date('2026-12-01T14:00:00Z'),
  endTime: new Date('2026-12-01T15:00:00Z'),
  status: 'CONFIRMED',
  organizer: { id: 'ana', name: 'Ana Souza' },
  guests: [{ id: 'bruno', name: 'Bruno Lima' }],
  allowGuestsToEdit: false,
  version: 1,
  createdAt: new Date('2026-11-30T12:00:00Z'),
  updatedAt: new Date('2026-11-30T12:00:00Z'),
};

// Knows one booking of acme and remembers each company it was asked about.
class SpyBookingViewReader implements BookingViewReader {
  readonly companies: string[] = [];

  findOfCompany(companyId: string, bookingId: string): Promise<BookingView | undefined> {
    this.companies.push(companyId);

    return Promise.resolve(
      companyId === 'acme' && bookingId === PLANNING.id ? PLANNING : undefined,
    );
  }

  listOfCompany(): never {
    throw new Error('not used');
  }
}

function setup() {
  const reader = new SpyBookingViewReader();

  return { reader, handler: new GetBookingHandler(reader) };
}

describe('GetBookingHandler', () => {
  it('returns a booking of the company of the actor', async () => {
    const { reader, handler } = setup();

    const view = await handler.execute(new GetBookingQuery({ actor: ana, bookingId: 'planning' }));

    expect(view).toEqual(PLANNING);
    expect(reader.companies).toEqual(['acme']);
  });

  it('answers a booking it cannot find, or of another company, as not found', async () => {
    const { handler } = setup();
    const outsider: BookingActor = { id: 'eva', companyId: 'beta', role: 'COMPANY_ADMIN' };

    await expect(
      handler.execute(new GetBookingQuery({ actor: ana, bookingId: 'missing' })),
    ).rejects.toBeInstanceOf(BookingNotFoundError);
    await expect(
      handler.execute(new GetBookingQuery({ actor: outsider, bookingId: 'planning' })),
    ).rejects.toBeInstanceOf(BookingNotFoundError);
  });

  it('never shows a booking to the building admin, who belongs to no company', async () => {
    const { reader, handler } = setup();

    await expect(
      handler.execute(new GetBookingQuery({ actor: buildingAdmin, bookingId: 'planning' })),
    ).rejects.toBeInstanceOf(BookingNotFoundError);
    expect(reader.companies).toEqual([]);
  });
});
