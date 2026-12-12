import type { PrismaClient } from '../../../src/generated/prisma/client';
import type { BookingActor } from '../../../src/modules/booking/domain/booking-actor';
import { Booking } from '../../../src/modules/booking/domain/booking';
import { BookingConflictError } from '../../../src/modules/booking/domain/errors/booking-conflict.error';
import { ConcurrentModificationError } from '../../../src/modules/booking/domain/errors/concurrent-modification.error';
import { TimeSlot } from '../../../src/modules/booking/domain/time-slot';
import { PrismaBookingRepository } from '../../../src/modules/booking/infrastructure/prisma-booking.repository';
import { DatabaseBusyError } from '../../../src/shared/infrastructure/database/database-busy.error';
import {
  TenantContext,
  type Tenant,
} from '../../../src/shared/infrastructure/database/tenant-context';
import { TenantDatabase } from '../../../src/shared/infrastructure/database/tenant-database';
import {
  ACME_EMPLOYEE,
  ACME_GUEST_ID,
  ACME_ID,
  ACME_ORGANIZER_ID,
  ACME_OTHER_GUEST_ID,
  BETA_EMPLOYEE,
  BETA_ID,
  BETA_ORGANIZER_ID,
  MAIN_ROOM_ID,
  SMALL_ROOM_ID,
  seedBuilding,
} from '../seed';
import { clearDatabase, connect, connectAsApi } from '../test-database';
import { gate, sessionsWaitingForALock, waitUntil } from '../waiting';

const NOW = new Date('2026-11-30T12:00:00Z');
const LATER = new Date('2026-11-30T13:00:00Z');
const ACME_ORGANIZER: BookingActor = {
  id: ACME_ORGANIZER_ID,
  companyId: ACME_ID,
  role: 'EMPLOYEE',
};

// Times are UTC; 14:00Z is 11:00 in the building, inside business hours.
function at(time: string): Date {
  return new Date(`2026-12-01T${time}:00Z`);
}

function acmeBooking(options: { id: string; start: string; end: string; guestIds?: string[] }) {
  return Booking.create({
    id: options.id,
    actor: { id: ACME_ORGANIZER_ID, companyId: ACME_ID, role: 'EMPLOYEE' },
    room: { id: MAIN_ROOM_ID, capacity: 8, isActive: true },
    title: 'Weekly sync',
    startTime: at(options.start),
    endTime: at(options.end),
    guestIds: options.guestIds ?? [],
    guestCandidates: [
      { id: ACME_GUEST_ID, companyId: ACME_ID, isActive: true },
      { id: ACME_OTHER_GUEST_ID, companyId: ACME_ID, isActive: true },
    ],
    allowGuestsToEdit: false,
    now: NOW,
  });
}

function betaBooking(options: { id: string; start: string; end: string }) {
  return Booking.create({
    id: options.id,
    actor: { id: BETA_ORGANIZER_ID, companyId: BETA_ID, role: 'EMPLOYEE' },
    room: { id: MAIN_ROOM_ID, capacity: 8, isActive: true },
    title: 'Beta planning',
    startTime: at(options.start),
    endTime: at(options.end),
    guestIds: [],
    guestCandidates: [],
    allowGuestsToEdit: false,
    now: NOW,
  });
}

const BOOKING_1 = '40000000-0000-4000-8000-000000000001';
const BOOKING_2 = '40000000-0000-4000-8000-000000000002';
const BOOKING_3 = '40000000-0000-4000-8000-000000000003';
const BETA_BOOKING = '40000000-0000-4000-8000-000000000004';
const UNKNOWN_BOOKING = '40000000-0000-4000-8000-000000000099';

describe('PrismaBookingRepository', () => {
  let prisma: PrismaClient;
  let api: PrismaClient;
  let context: TenantContext;
  let database: TenantDatabase;
  let repository: PrismaBookingRepository;

  // The repository works inside a unit of work, as it does behind every command.
  const as = <T>(tenant: Tenant, work: () => Promise<T>): Promise<T> =>
    context.run(tenant, () => database.run(work));

  const load = async (bookingId: string): Promise<Booking> => {
    const booking = await as(ACME_EMPLOYEE, () => repository.findById(bookingId));

    if (booking === undefined) {
      throw new Error(`Booking ${bookingId} was not stored.`);
    }

    return booking;
  };

  beforeAll(() => {
    prisma = connect();
    api = connectAsApi();
    context = new TenantContext();
    database = new TenantDatabase(api, context);
    repository = new PrismaBookingRepository(database);
  });

  beforeEach(async () => {
    await clearDatabase(prisma);
    await seedBuilding(prisma);
  });

  afterAll(async () => {
    await api.$disconnect();
    await prisma.$disconnect();
  });

  describe('save and findById', () => {
    it('stores a new booking with its guests', async () => {
      const booking = acmeBooking({
        id: BOOKING_1,
        start: '14:00',
        end: '15:00',
        // Already in id order, which is the order findById returns the guests in.
        guestIds: [ACME_GUEST_ID, ACME_OTHER_GUEST_ID],
      });

      await as(ACME_EMPLOYEE, () => repository.save(booking));

      expect((await load(BOOKING_1)).toState()).toEqual(booking.toState());
    });

    it('stores an edit, including the new guest list', async () => {
      const booking = acmeBooking({
        id: BOOKING_1,
        start: '14:00',
        end: '15:00',
        guestIds: [ACME_GUEST_ID],
      });
      await as(ACME_EMPLOYEE, () => repository.save(booking));

      booking.edit({
        actor: ACME_ORGANIZER,
        expectedVersion: 1,
        now: LATER,
        room: { id: SMALL_ROOM_ID, capacity: 4, isActive: true },
        guestCandidates: [{ id: ACME_OTHER_GUEST_ID, companyId: ACME_ID, isActive: true }],
        changes: {
          title: 'Quarterly review',
          time: { startTime: at('16:00'), endTime: at('17:30') },
          guestIds: [ACME_OTHER_GUEST_ID],
        },
      });
      await as(ACME_EMPLOYEE, () => repository.save(booking));

      expect((await load(BOOKING_1)).toState()).toEqual(booking.toState());
    });

    it('stores a cancellation and records when it happened', async () => {
      const booking = acmeBooking({ id: BOOKING_1, start: '14:00', end: '15:00' });
      await as(ACME_EMPLOYEE, () => repository.save(booking));

      booking.cancel({ actor: ACME_ORGANIZER, expectedVersion: 1, now: LATER });
      await as(ACME_EMPLOYEE, () => repository.save(booking));
      const found = await load(BOOKING_1);
      const row = await prisma.booking.findUniqueOrThrow({ where: { id: BOOKING_1 } });

      expect(found.toState()).toEqual(booking.toState());
      expect(row.cancelledAt).toEqual(LATER);
    });

    it('rejects a change made on top of an outdated version', async () => {
      await as(ACME_EMPLOYEE, () =>
        repository.save(acmeBooking({ id: BOOKING_1, start: '14:00', end: '15:00' })),
      );
      const first = await load(BOOKING_1);
      const second = await load(BOOKING_1);
      const rename = (booking: Booking, title: string): Booking => {
        booking.edit({
          actor: ACME_ORGANIZER,
          expectedVersion: 1,
          now: LATER,
          room: { id: MAIN_ROOM_ID, capacity: 8, isActive: true },
          guestCandidates: [],
          changes: { title },
        });
        return booking;
      };

      await as(ACME_EMPLOYEE, () => repository.save(rename(first, 'First edit')));
      const staleSave = as(ACME_EMPLOYEE, () => repository.save(rename(second, 'Second edit')));

      await expect(staleSave).rejects.toBeInstanceOf(ConcurrentModificationError);
      expect((await load(BOOKING_1)).title.value).toBe('First edit');
    });

    it('rejects an overlapping booking even if nobody checked for conflicts first', async () => {
      await as(ACME_EMPLOYEE, () =>
        repository.save(acmeBooking({ id: BOOKING_1, start: '14:00', end: '15:00' })),
      );

      const overlapping = betaBooking({ id: BOOKING_2, start: '14:30', end: '15:30' });

      await expect(as(BETA_EMPLOYEE, () => repository.save(overlapping))).rejects.toBeInstanceOf(
        BookingConflictError,
      );
    });

    it('asks one of two bookings that wait for each other to try again', async () => {
      // Each transaction inserts a booking over one the other has not committed yet,
      // so each waits for the other to end, until PostgreSQL ends one of the two.
      const firstSaved = gate();
      const secondWaits = gate();
      const first = as(ACME_EMPLOYEE, async () => {
        await repository.save(acmeBooking({ id: BOOKING_1, start: '14:00', end: '15:00' }));
        firstSaved.open();
        await secondWaits.opened;
        await repository.save(acmeBooking({ id: BOOKING_3, start: '15:15', end: '16:00' }));
      });
      await firstSaved.opened;
      const second = as(BETA_EMPLOYEE, () =>
        repository.save(betaBooking({ id: BOOKING_2, start: '14:30', end: '15:30' })),
      );
      await waitUntil(async () => (await sessionsWaitingForALock(prisma)) === 1);
      secondWaits.open();

      const outcomes = await Promise.allSettled([first, second]);

      const reasons = outcomes.flatMap((outcome) =>
        outcome.status === 'rejected' ? [outcome.reason as unknown] : [],
      );
      expect(reasons).toHaveLength(1);
      expect(reasons[0]).toBeInstanceOf(DatabaseBusyError);
      // The transaction that went on stored its bookings, and no two of them overlap.
      const stored = await prisma.booking.findMany({
        select: { id: true },
        orderBy: { id: 'asc' },
      });
      expect([[{ id: BOOKING_1 }, { id: BOOKING_3 }], [{ id: BOOKING_2 }]]).toContainEqual(stored);
    });

    it('rejects an edit that moves a booking onto another one', async () => {
      await as(ACME_EMPLOYEE, () =>
        repository.save(acmeBooking({ id: BOOKING_1, start: '14:00', end: '15:00' })),
      );
      const booking = acmeBooking({ id: BOOKING_2, start: '16:00', end: '17:00' });
      await as(ACME_EMPLOYEE, () => repository.save(booking));

      booking.edit({
        actor: ACME_ORGANIZER,
        expectedVersion: 1,
        now: LATER,
        room: { id: MAIN_ROOM_ID, capacity: 8, isActive: true },
        guestCandidates: [],
        changes: { time: { startTime: at('14:30'), endTime: at('15:30') } },
      });

      await expect(as(ACME_EMPLOYEE, () => repository.save(booking))).rejects.toBeInstanceOf(
        BookingConflictError,
      );
    });

    it('does not find a booking of another company', async () => {
      await as(ACME_EMPLOYEE, () =>
        repository.save(acmeBooking({ id: BOOKING_1, start: '14:00', end: '15:00' })),
      );

      const found = await as(BETA_EMPLOYEE, () => repository.findById(BOOKING_1));

      expect(found).toBeUndefined();
    });

    it('returns undefined for an unknown booking', async () => {
      const found = await as(ACME_EMPLOYEE, () => repository.findById(UNKNOWN_BOOKING));

      expect(found).toBeUndefined();
    });
  });

  describe('existsConfirmedOverlapping', () => {
    const slot = (start: string, end: string) => TimeSlot.create(at(start), at(end));

    beforeEach(async () => {
      await as(ACME_EMPLOYEE, () =>
        repository.save(acmeBooking({ id: BOOKING_1, start: '14:00', end: '15:00' })),
      );
    });

    it('sees an overlapping booking of another company', async () => {
      const exists = await as(BETA_EMPLOYEE, () =>
        repository.existsConfirmedOverlapping(MAIN_ROOM_ID, slot('14:30', '15:30')),
      );

      expect(exists).toBe(true);
    });

    it('ignores a booking that only touches the slot', async () => {
      const exists = await as(BETA_EMPLOYEE, () =>
        repository.existsConfirmedOverlapping(MAIN_ROOM_ID, slot('15:00', '16:00')),
      );

      expect(exists).toBe(false);
    });

    it('ignores bookings of other rooms', async () => {
      const exists = await as(ACME_EMPLOYEE, () =>
        repository.existsConfirmedOverlapping(SMALL_ROOM_ID, slot('14:00', '15:00')),
      );

      expect(exists).toBe(false);
    });

    it('ignores the booking being edited', async () => {
      const exists = await as(ACME_EMPLOYEE, () =>
        repository.existsConfirmedOverlapping(MAIN_ROOM_ID, slot('14:00', '15:30'), BOOKING_1),
      );

      expect(exists).toBe(false);
    });

    it('ignores a cancelled booking', async () => {
      const booking = await load(BOOKING_1);
      booking.cancel({ actor: ACME_ORGANIZER, expectedVersion: 1, now: LATER });
      await as(ACME_EMPLOYEE, () => repository.save(booking));

      const exists = await as(BETA_EMPLOYEE, () =>
        repository.existsConfirmedOverlapping(MAIN_ROOM_ID, slot('14:00', '15:00')),
      );

      expect(exists).toBe(false);
    });
  });

  describe('upcoming bookings', () => {
    // 13:00Z is before the 14:00Z booking and after the one at 12:00Z.
    const now = at('13:00');

    beforeEach(async () => {
      const started = acmeBooking({ id: BOOKING_2, start: '12:00', end: '13:00' });
      const cancelled = acmeBooking({ id: BOOKING_3, start: '18:00', end: '19:00' });

      await as(ACME_EMPLOYEE, async () => {
        await repository.save(
          acmeBooking({ id: BOOKING_1, start: '14:00', end: '15:00', guestIds: [ACME_GUEST_ID] }),
        );
        await repository.save(started);
        await repository.save(cancelled);
        cancelled.withdraw(NOW);
        await repository.save(cancelled);
      });
      await as(BETA_EMPLOYEE, () =>
        repository.save(betaBooking({ id: BETA_BOOKING, start: '16:00', end: '17:00' })),
      );
    });

    const idsOf = (bookings: Booking[]) => bookings.map((booking) => booking.id);

    it('finds the confirmed bookings of the company that have not started', async () => {
      const found = await as(ACME_EMPLOYEE, () => repository.findUpcomingOfCompany(ACME_ID, now));

      expect(idsOf(found)).toEqual([BOOKING_1]);
      expect(found[0]?.guestIds).toEqual([ACME_GUEST_ID]);
    });

    it('sees nothing of another company, even when asked for it', async () => {
      const found = await as(ACME_EMPLOYEE, () => repository.findUpcomingOfCompany(BETA_ID, now));

      expect(found).toEqual([]);
    });

    it('finds the upcoming bookings a user organizes', async () => {
      const found = await as(ACME_EMPLOYEE, () =>
        repository.findUpcomingInvolving(ACME_ORGANIZER_ID, now),
      );

      expect(idsOf(found)).toEqual([BOOKING_1]);
    });

    it('finds the upcoming bookings a user is a guest of', async () => {
      const found = await as(ACME_EMPLOYEE, () =>
        repository.findUpcomingInvolving(ACME_GUEST_ID, now),
      );

      expect(idsOf(found)).toEqual([BOOKING_1]);
    });

    // A cascade changes what it finds. Holding the rows makes an edit in progress commit
    // first and the next one wait, so the cascade never saves over a version it did not see.
    it.each<[string, () => Promise<Booking[]>]>([
      ['of the company', () => repository.findUpcomingOfCompany(ACME_ID, now)],
      ['involving a user', () => repository.findUpcomingInvolving(ACME_GUEST_ID, now)],
    ])('holds the upcoming bookings %s until the transaction ends', async (_case, find) => {
      const findDone = gate();
      let found = false;

      const cascade = as(ACME_EMPLOYEE, () =>
        database.run(async () => {
          await find();
          found = true;
          await findDone.opened;
        }),
      );
      await waitUntil(() => found);

      const edit = (async () => {
        await prisma.booking.update({ where: { id: BOOKING_1 }, data: { title: 'Moved' } });
      })();
      await waitUntil(async () => (await sessionsWaitingForALock(prisma)) === 1);

      findDone.open();
      await cascade;
      await edit;
    });
  });
});
