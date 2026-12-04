import type { Page, PageRequest } from '../../../../shared/application/pagination';
import { ForbiddenActionError } from '../../../iam/domain/errors/forbidden-action.error';
import type { BookingActor } from '../../domain/booking-actor';
import type { BookingFilter, BookingView, BookingViewReader } from '../ports/booking-view-reader';
import { GetCompanyBookingsHandler } from './get-company-bookings.handler';
import { GetCompanyBookingsQuery, type GetCompanyBookingsData } from './get-company-bookings.query';

const ana: BookingActor = { id: 'ana', companyId: 'acme', role: 'EMPLOYEE' };
const buildingAdmin: BookingActor = { id: 'admin', companyId: null, role: 'BUILDING_ADMIN' };

const EMPTY_PAGE: Page<BookingView> = { items: [], nextAfterId: null };

// Remembers each list it was asked for.
class SpyBookingViewReader implements BookingViewReader {
  readonly lists: { companyId: string; filter: BookingFilter; page: PageRequest }[] = [];

  findOfCompany(): never {
    throw new Error('not used');
  }

  listOfCompany(
    companyId: string,
    filter: BookingFilter,
    page: PageRequest,
  ): Promise<Page<BookingView>> {
    this.lists.push({ companyId, filter, page });

    return Promise.resolve(EMPTY_PAGE);
  }
}

function setup() {
  const reader = new SpyBookingViewReader();

  return { reader, handler: new GetCompanyBookingsHandler(reader) };
}

function query(overrides: Partial<GetCompanyBookingsData> = {}): GetCompanyBookingsQuery {
  return new GetCompanyBookingsQuery({
    actor: ana,
    from: { year: 2026, month: 12, day: 1 },
    to: { year: 2026, month: 12, day: 7 },
    status: 'CONFIRMED',
    onlyMine: false,
    limit: 20,
    ...overrides,
  });
}

describe('GetCompanyBookingsHandler', () => {
  it('lists the bookings of the company of the actor that start within the days asked', async () => {
    const { reader, handler } = setup();

    const page = await handler.execute(query());

    expect(page).toBe(EMPTY_PAGE);
    expect(reader.lists).toEqual([
      {
        companyId: 'acme',
        // From midnight of Dec 1 to midnight of Dec 8, in Sao Paulo (UTC-3).
        filter: {
          from: new Date('2026-12-01T03:00:00Z'),
          to: new Date('2026-12-08T03:00:00Z'),
          statuses: ['CONFIRMED'],
        },
        page: { limit: 20 },
      },
    ]);
  });

  it('passes the room, the page and the cancelled status on', async () => {
    const { reader, handler } = setup();

    await handler.execute(
      query({ roomId: 'main', status: 'CANCELLED', limit: 5, afterId: 'planning' }),
    );

    expect(reader.lists[0]?.filter).toMatchObject({ roomId: 'main', statuses: ['CANCELLED'] });
    expect(reader.lists[0]?.page).toEqual({ limit: 5, afterId: 'planning' });
  });

  it('reads ALL as both statuses', async () => {
    const { reader, handler } = setup();

    await handler.execute(query({ status: 'ALL' }));

    expect(reader.lists[0]?.filter.statuses).toEqual(['CONFIRMED', 'CANCELLED']);
  });

  it('keeps only the bookings the actor takes part in, when asked', async () => {
    const { reader, handler } = setup();

    await handler.execute(query({ onlyMine: true }));

    expect(reader.lists[0]?.filter.participantId).toBe('ana');
  });

  it('refuses the building admin, who belongs to no company', async () => {
    const { reader, handler } = setup();

    await expect(handler.execute(query({ actor: buildingAdmin }))).rejects.toBeInstanceOf(
      ForbiddenActionError,
    );
    expect(reader.lists).toEqual([]);
  });
});
