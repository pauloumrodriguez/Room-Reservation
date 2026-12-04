import type { Page, PageRequest } from '../../../shared/application/pagination';
import type { Prisma } from '../../../generated/prisma/client';
import { toPage } from '../../../shared/infrastructure/database/page';
import type {
  TenantDatabase,
  TenantTransaction,
} from '../../../shared/infrastructure/database/tenant-database';
import type {
  BookingFilter,
  BookingView,
  BookingViewReader,
} from '../application/ports/booking-view-reader';

const PERSON = { select: { id: true, name: true } } as const;

const BOOKING_VIEW = {
  id: true,
  roomId: true,
  title: true,
  startTime: true,
  endTime: true,
  status: true,
  allowGuestsToEdit: true,
  version: true,
  createdAt: true,
  updatedAt: true,
  organizer: PERSON,
  guests: { select: { user: PERSON }, orderBy: [{ user: { name: 'asc' } }, { userId: 'asc' }] },
} satisfies Prisma.BookingSelect;

type BookingViewRow = Prisma.BookingGetPayload<{ select: typeof BOOKING_VIEW }>;

// Every query names the company on top of the RLS policy, which already limits the
// rows to the caller's company: two walls between a user and another company's data.
export class PrismaBookingViewReader implements BookingViewReader {
  constructor(private readonly database: TenantDatabase) {}

  async findOfCompany(companyId: string, bookingId: string): Promise<BookingView | undefined> {
    const row = await this.database.transaction((tx) =>
      tx.booking.findFirst({ where: { id: bookingId, companyId }, select: BOOKING_VIEW }),
    );

    return row === null ? undefined : toView(row);
  }

  async listOfCompany(
    companyId: string,
    filter: BookingFilter,
    page: PageRequest,
  ): Promise<Page<BookingView>> {
    const rows = await this.database.transaction(async (tx) => {
      const after = await afterCondition(tx, companyId, page.afterId);

      if (after === undefined) {
        return [];
      }

      return await tx.booking.findMany({
        where: {
          companyId,
          startTime: { gte: filter.from, lt: filter.to },
          status: { in: [...filter.statuses] },
          ...(filter.roomId === undefined ? {} : { roomId: filter.roomId }),
          AND: [participantCondition(filter.participantId), after],
        },
        select: BOOKING_VIEW,
        orderBy: [{ startTime: 'asc' }, { id: 'asc' }],
        take: page.limit + 1,
      });
    });

    return toPage(rows.map(toView), page.limit);
  }
}

// The list is sorted by start time, so the cursor alone (an id) does not say where the
// next page starts: the booking it names does. A cursor whose booking cannot be found
// here, such as one of another company, gives undefined and an empty page.
async function afterCondition(
  tx: TenantTransaction,
  companyId: string,
  afterId: string | undefined,
): Promise<Prisma.BookingWhereInput | undefined> {
  if (afterId === undefined) {
    return {};
  }

  const anchor = await tx.booking.findFirst({
    where: { id: afterId, companyId },
    select: { id: true, startTime: true },
  });

  if (anchor === null) {
    return undefined;
  }

  return {
    OR: [
      { startTime: { gt: anchor.startTime } },
      { startTime: anchor.startTime, id: { gt: anchor.id } },
    ],
  };
}

function participantCondition(userId: string | undefined): Prisma.BookingWhereInput {
  return userId === undefined
    ? {}
    : { OR: [{ organizerId: userId }, { guests: { some: { userId } } }] };
}

function toView(row: BookingViewRow): BookingView {
  return { ...row, guests: row.guests.map((guest) => guest.user) };
}
