import { RuleViolationsError } from '../../../../shared/domain/rule-violations-error';
import { RecordingUnitOfWork } from '../../../../shared/testing/recording-unit-of-work';
import { RoomNotFoundError } from '../../../room/domain/errors/room-not-found.error';
import { Booking } from '../../domain/booking';
import type { BookingActor } from '../../domain/booking-actor';
import type { RoomSnapshot, UserSnapshot } from '../../domain/booking-snapshots';
import { BookingCreateForbiddenError } from '../../domain/errors/booking-create-forbidden.error';
import { BookingConflictError } from '../../domain/errors/booking-conflict.error';
import { IdempotencyKeyReusedError } from '../../domain/errors/idempotency-key-reused.error';
import { InMemoryBookingRepository } from '../../infrastructure/in-memory-booking.repository';
import { fingerprintOf } from '../booking-fingerprint';
import type { IdempotencyKeys, KeyReservation, ReservedKey } from '../ports/idempotency-keys';
import type { RoomReader } from '../ports/room-reader';
import { CreateBookingCommand, type CreateBookingData } from './create-booking.command';
import { CreateBookingHandler } from './create-booking.handler';

const NOW = new Date('2026-11-30T12:00:00Z');
const actor: BookingActor = { id: 'organizer-1', companyId: 'company-1', role: 'EMPLOYEE' };
const activeRoom: RoomSnapshot = { id: 'room-1', capacity: 10, isActive: true };

function command(overrides: Partial<CreateBookingData> = {}): CreateBookingCommand {
  return new CreateBookingCommand({
    actor,
    roomId: 'room-1',
    title: 'Sprint planning',
    // 11:00 to 12:00 in Sao Paulo
    startTime: new Date('2026-12-01T14:00:00Z'),
    endTime: new Date('2026-12-01T15:00:00Z'),
    guestIds: [],
    ...overrides,
  });
}

// Holds each user's keys like the table does. Giving the key back when the creation
// fails is the transaction's job, covered by the integration tests.
class InMemoryIdempotencyKeys implements IdempotencyKeys {
  readonly reservations: KeyReservation[] = [];
  private readonly held = new Map<string, { fingerprint: string; bookingId: string }>();

  reserve(reservation: KeyReservation): Promise<ReservedKey> {
    this.reservations.push(reservation);
    const id = `${reservation.userId}/${reservation.key}`;
    const earlier = this.held.get(id);

    if (earlier === undefined) {
      this.held.set(id, { fingerprint: reservation.fingerprint, bookingId: reservation.bookingId });

      return Promise.resolve({ bookingId: reservation.bookingId, sameRequest: true });
    }

    return Promise.resolve({
      bookingId: earlier.bookingId,
      sameRequest: earlier.fingerprint === reservation.fingerprint,
    });
  }
}

function setup(options: { rooms?: RoomSnapshot[]; users?: UserSnapshot[] } = {}) {
  const roomList = options.rooms ?? [activeRoom];
  const userList = options.users ?? [];

  const unitOfWork = new RecordingUnitOfWork();
  const bookings = new InMemoryBookingRepository();
  // Each lock is written down with where it happened: it only holds inside a transaction.
  const locks: string[] = [];
  const rooms: RoomReader = {
    lockForBooking: (roomId) => {
      locks.push(unitOfWork.inside ? roomId : `${roomId} outside a transaction`);

      return Promise.resolve(roomList.find((room) => room.id === roomId));
    },
  };
  const idempotencyKeys = new InMemoryIdempotencyKeys();
  let generated = 0;
  const handler = new CreateBookingHandler(
    unitOfWork,
    bookings,
    rooms,
    { lockForBooking: (ids) => Promise.resolve(userList.filter((user) => ids.includes(user.id))) },
    idempotencyKeys,
    { now: () => NOW },
    { generate: () => `booking-${String((generated += 1))}` },
  );

  return { handler, bookings, unitOfWork, locks, idempotencyKeys };
}

async function violationCodesOf(action: () => Promise<unknown>): Promise<string[]> {
  try {
    await action();
  } catch (error) {
    if (error instanceof RuleViolationsError) {
      return error.violations.map((violation) => violation.code);
    }
    throw error;
  }
  return [];
}

describe('CreateBookingHandler', () => {
  it('refuses the building admin before any key is reserved or any room is locked', async () => {
    const { handler, locks, idempotencyKeys } = setup();
    const buildingAdmin: BookingActor = { id: 'admin', companyId: null, role: 'BUILDING_ADMIN' };

    await expect(
      handler.execute(command({ actor: buildingAdmin, idempotencyKey: 'key-1' })),
    ).rejects.toThrow(BookingCreateForbiddenError);
    expect(idempotencyKeys.reservations).toEqual([]);
    expect(locks).toEqual([]);
  });

  it('creates a confirmed booking for the organizer, saves it and returns its id', async () => {
    const { handler, bookings } = setup();

    const bookingId = await handler.execute(command());

    const saved = await bookings.findById(bookingId);
    expect(bookingId).toBe('booking-1');
    expect(saved?.status).toBe('CONFIRMED');
    expect(saved?.roomId).toBe('room-1');
    expect(saved?.organizerId).toBe('organizer-1');
    expect(saved?.companyId).toBe('company-1');
    expect(saved?.createdAt).toEqual(NOW);
  });

  it('locks the room and writes the booking inside one transaction', async () => {
    const { handler, unitOfWork, locks } = setup();

    await handler.execute(command());

    expect(locks).toEqual(['room-1']);
    expect(unitOfWork.runs).toBe(1);
  });

  it('saves the guests, who are looked up in the user directory', async () => {
    const guest = { id: 'guest-1', companyId: 'company-1', isActive: true };
    const { handler, bookings } = setup({ users: [guest] });

    const bookingId = await handler.execute(command({ guestIds: ['guest-1'] }));

    const saved = await bookings.findById(bookingId);
    expect(saved?.guestIds).toEqual(['guest-1']);
  });

  it('rejects a room that does not exist and saves nothing', async () => {
    const { handler, bookings } = setup({ rooms: [] });

    await expect(handler.execute(command())).rejects.toBeInstanceOf(RoomNotFoundError);
    expect(await bookings.findById('booking-1')).toBeUndefined();
  });

  it('reports every broken rule at once and saves nothing', async () => {
    const inactiveRoom = { ...activeRoom, isActive: false };
    const { handler, bookings } = setup({ rooms: [inactiveRoom] });

    const codes = await violationCodesOf(() => handler.execute(command({ title: 'ab' })));

    expect(codes).toEqual(['ROOM_INACTIVE', 'INVALID_BOOKING_TITLE']);
    expect(await bookings.findById('booking-1')).toBeUndefined();
  });

  it('rejects a guest from another company', async () => {
    const outsider = { id: 'outsider', companyId: 'company-2', isActive: true };
    const { handler } = setup({ users: [outsider] });

    const codes = await violationCodesOf(() =>
      handler.execute(command({ guestIds: ['outsider'] })),
    );

    expect(codes).toEqual(['INVALID_GUEST']);
  });

  it('rejects a booking that overlaps a confirmed one and saves nothing', async () => {
    const { handler, bookings } = setup();
    await bookings.save(
      Booking.create({
        id: 'existing-booking',
        actor: { id: 'organizer-2', companyId: 'company-2', role: 'EMPLOYEE' },
        room: activeRoom,
        title: 'Other meeting',
        startTime: new Date('2026-12-01T14:30:00Z'),
        endTime: new Date('2026-12-01T15:30:00Z'),
        guestIds: [],
        guestCandidates: [],
        allowGuestsToEdit: false,
        now: NOW,
      }),
    );

    await expect(handler.execute(command())).rejects.toBeInstanceOf(BookingConflictError);
    expect(await bookings.findById('booking-1')).toBeUndefined();
  });

  describe('with an idempotency key', () => {
    it('reserves the key for 24 hours, for the booking this request creates', async () => {
      const { handler, idempotencyKeys } = setup();

      const bookingId = await handler.execute(command({ idempotencyKey: 'key-1' }));

      expect(bookingId).toBe('booking-1');
      expect(idempotencyKeys.reservations).toEqual([
        {
          userId: 'organizer-1',
          companyId: 'company-1',
          key: 'key-1',
          fingerprint: fingerprintOf(command().data),
          bookingId: 'booking-1',
          now: NOW,
          expiresAt: new Date('2026-12-01T12:00:00Z'),
        },
      ]);
    });

    it('answers a repeated request with the booking it already created', async () => {
      const { handler, bookings, locks } = setup();
      await handler.execute(command({ idempotencyKey: 'key-1' }));

      const repeated = await handler.execute(command({ idempotencyKey: 'key-1' }));

      expect(repeated).toBe('booking-1');
      expect(await bookings.findById('booking-2')).toBeUndefined();
      expect(locks).toEqual(['room-1']);
    });

    it('refuses a key already used for another booking, before anything else', async () => {
      const { handler, bookings, locks } = setup();
      await handler.execute(command({ idempotencyKey: 'key-1' }));

      await expect(
        handler.execute(command({ idempotencyKey: 'key-1', title: 'Retro' })),
      ).rejects.toBeInstanceOf(IdempotencyKeyReusedError);
      expect(await bookings.findById('booking-2')).toBeUndefined();
      expect(locks).toEqual(['room-1']);
    });

    it('reserves nothing when the request comes without a key', async () => {
      const { handler, idempotencyKeys } = setup();

      await handler.execute(command());

      expect(idempotencyKeys.reservations).toEqual([]);
    });
  });
});
