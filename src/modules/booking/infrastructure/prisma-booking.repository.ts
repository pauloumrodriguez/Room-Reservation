import { Prisma } from '../../../generated/prisma/client';
import {
  EXCLUSION_VIOLATION,
  postgresErrorCode,
  violatedCheckConstraint,
} from '../../../shared/infrastructure/database/postgres-error-code';
import type {
  TenantDatabase,
  TenantTransaction,
} from '../../../shared/infrastructure/database/tenant-database';
import { Booking, type BookingState } from '../domain/booking';
import type { BookingRepository } from '../domain/booking.repository';
import { BookingConflictError } from '../domain/errors/booking-conflict.error';
import { ConcurrentModificationError } from '../domain/errors/concurrent-modification.error';
import { BookingTooShortError } from '../domain/errors/booking-too-short.error';
import { InvalidBookingTitleError } from '../domain/errors/invalid-booking-title.error';
import { InvalidTimeGranularityError } from '../domain/errors/invalid-time-granularity.error';
import { OutsideBusinessHoursError } from '../domain/errors/outside-business-hours.error';
import type { TimeSlot } from '../domain/time-slot';

// The CHECK constraints keep the same rules as BookingTitle and TimeSlot, which counts an
// end before the start as too short. A booking longer than a day cannot fit the business
// hours of one. One of them failing means a booking skipped the domain: it answers as
// the rule it breaks, not as a 500.
const ERROR_BY_CHECK: Readonly<Record<string, () => Error>> = {
  bookings_title_ck: () => new InvalidBookingTitleError(),
  bookings_time_order_ck: () => new BookingTooShortError(),
  bookings_min_duration_ck: () => new BookingTooShortError(),
  bookings_grid_ck: () => new InvalidTimeGranularityError(),
  bookings_max_duration_ck: () => new OutsideBusinessHoursError(),
};
const CHECKS = Object.keys(ERROR_BY_CHECK);

export class PrismaBookingRepository implements BookingRepository {
  constructor(private readonly database: TenantDatabase) {}

  async save(booking: Booking): Promise<void> {
    const state = booking.toState();

    try {
      await this.database.transaction(async (tx) => {
        await (state.version === 1 ? insert(tx, state) : update(tx, state));
        await replaceGuests(tx, state);
      });
    } catch (error) {
      // The EXCLUDE constraint is the last word on overlaps: it also catches the
      // race between two requests that both passed the conflict check.
      if (postgresErrorCode(error) === EXCLUSION_VIOLATION) {
        throw new BookingConflictError();
      }

      const check = ERROR_BY_CHECK[violatedCheckConstraint(error, CHECKS) ?? ''];

      if (check !== undefined) {
        throw check();
      }

      throw error;
    }
  }

  async findById(bookingId: string): Promise<Booking | undefined> {
    const row = await this.database.transaction((tx) =>
      tx.booking.findUnique({ where: { id: bookingId }, include: WITH_GUESTS }),
    );

    return row === null ? undefined : restore(row);
  }

  async findUpcomingOfCompany(companyId: string, now: Date): Promise<Booking[]> {
    return await this.lockUpcoming(Prisma.sql`b.company_id = ${companyId}::uuid`, now);
  }

  async findUpcomingInvolving(userId: string, now: Date): Promise<Booking[]> {
    return await this.lockUpcoming(
      Prisma.sql`(b.organizer_id = ${userId}::uuid
        OR EXISTS (SELECT 1 FROM booking_guests g
                   WHERE g.booking_id = b.id AND g.user_id = ${userId}::uuid))`,
      now,
    );
  }

  // A cascade changes every booking it finds, so it locks them FOR UPDATE first, in id
  // order. An edit in progress commits before the lock is granted, and READ COMMITTED
  // then reads the row it left; an edit that comes later waits and then finds a new
  // version. Either way the cascade never saves over a version it did not see.
  private async lockUpcoming(involving: Prisma.Sql, now: Date): Promise<Booking[]> {
    return await this.database.transaction(async (tx) => {
      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT b.id
        FROM bookings b
        WHERE ${involving}
          AND b.status = 'CONFIRMED'
          AND b.start_time > ${now}::timestamptz
        ORDER BY b.id
        FOR UPDATE`;

      const rows = await tx.booking.findMany({
        where: { id: { in: locked.map(({ id }) => id) } },
        include: WITH_GUESTS,
        orderBy: { startTime: 'asc' },
      });

      return rows.map(restore);
    });
  }

  // room_has_conflict() looks at every company's bookings but only answers true or false.
  async existsConfirmedOverlapping(
    roomId: string,
    slot: TimeSlot,
    excludedBookingId?: string,
  ): Promise<boolean> {
    const rows = await this.database.transaction(
      (tx) => tx.$queryRaw<{ hasConflict: boolean }[]>`
        SELECT room_has_conflict(${roomId}::uuid, ${slot.startTime}::timestamptz,
                                 ${slot.endTime}::timestamptz,
                                 ${excludedBookingId ?? null}::uuid) AS "hasConflict"`,
    );

    return rows[0]?.hasConflict === true;
  }
}

// Guests in id order, so a booking reads back the same way every time.
const WITH_GUESTS = {
  guests: { select: { userId: true }, orderBy: { userId: 'asc' } },
} satisfies Prisma.BookingInclude;

type BookingRow = Prisma.BookingGetPayload<{ include: typeof WITH_GUESTS }>;

function restore(row: BookingRow): Booking {
  return Booking.restore({
    id: row.id,
    roomId: row.roomId,
    organizerId: row.organizerId,
    companyId: row.companyId,
    title: row.title,
    startTime: row.startTime,
    endTime: row.endTime,
    guestIds: row.guests.map((guest) => guest.userId),
    allowGuestsToEdit: row.allowGuestsToEdit,
    status: row.status,
    version: row.version,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  });
}

function changesOf(state: BookingState) {
  return {
    roomId: state.roomId,
    title: state.title,
    startTime: state.startTime,
    endTime: state.endTime,
    status: state.status,
    allowGuestsToEdit: state.allowGuestsToEdit,
    version: state.version,
    cancelledAt: state.status === 'CANCELLED' ? state.updatedAt : null,
    updatedAt: state.updatedAt,
  };
}

// A booking starts at version 1 and every edit or cancellation adds exactly 1.
async function insert(tx: TenantTransaction, state: BookingState): Promise<void> {
  await tx.booking.create({
    data: {
      ...changesOf(state),
      id: state.id,
      companyId: state.companyId,
      organizerId: state.organizerId,
      createdAt: state.createdAt,
    },
  });
}

// The WHERE on the previous version is the optimistic lock: if another request
// saved first, no row matches and the change is refused instead of overwriting it.
async function update(tx: TenantTransaction, state: BookingState): Promise<void> {
  const { count } = await tx.booking.updateMany({
    where: { id: state.id, version: state.version - 1 },
    data: changesOf(state),
  });

  if (count === 0) {
    throw new ConcurrentModificationError();
  }
}

async function replaceGuests(tx: TenantTransaction, state: BookingState): Promise<void> {
  await tx.bookingGuest.deleteMany({ where: { bookingId: state.id } });
  await tx.bookingGuest.createMany({
    data: state.guestIds.map((userId) => ({
      bookingId: state.id,
      userId,
      companyId: state.companyId,
    })),
  });
}
