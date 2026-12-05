import { RecordingUnitOfWork } from '../../../../shared/testing/recording-unit-of-work';
import { Booking } from '../../domain/booking';
import type { BookingActor } from '../../domain/booking-actor';
import { BookingAlreadyStartedError } from '../../domain/errors/booking-already-started.error';
import { BookingCancelForbiddenError } from '../../domain/errors/booking-cancel-forbidden.error';
import { BookingNotFoundError } from '../../domain/errors/booking-not-found.error';
import { InMemoryBookingRepository } from '../../infrastructure/in-memory-booking.repository';
import { CancelBookingCommand, type CancelBookingData } from './cancel-booking.command';
import { CancelBookingHandler } from './cancel-booking.handler';

const CREATED_AT = new Date('2026-11-29T12:00:00Z');
const NOW = new Date('2026-11-30T12:00:00Z');
const organizer: BookingActor = { id: 'organizer-1', companyId: 'company-1', role: 'EMPLOYEE' };

async function setup(now: Date = NOW) {
  const bookings = new InMemoryBookingRepository();
  await bookings.save(
    Booking.create({
      id: 'booking-1',
      actor: { id: 'organizer-1', companyId: 'company-1', role: 'EMPLOYEE' },
      room: { id: 'room-1', capacity: 10, isActive: true },
      title: 'Sprint planning',
      // 11:00 to 12:00 in Sao Paulo
      startTime: new Date('2026-12-01T14:00:00Z'),
      endTime: new Date('2026-12-01T15:00:00Z'),
      guestIds: [],
      guestCandidates: [],
      allowGuestsToEdit: false,
      now: CREATED_AT,
    }),
  );
  const unitOfWork = new RecordingUnitOfWork();
  const handler = new CancelBookingHandler(unitOfWork, bookings, { now: () => now });

  return { handler, bookings, unitOfWork };
}

function command(overrides: Partial<CancelBookingData> = {}): CancelBookingCommand {
  return new CancelBookingCommand({
    actor: organizer,
    bookingId: 'booking-1',
    expectedVersion: 1,
    ...overrides,
  });
}

describe('CancelBookingHandler', () => {
  it('cancels the booking and saves it, inside one transaction', async () => {
    const { handler, bookings, unitOfWork } = await setup();

    await handler.execute(command());

    const saved = await bookings.findById('booking-1');
    expect(saved?.status).toBe('CANCELLED');
    expect(saved?.version).toBe(2);
    expect(saved?.updatedAt).toEqual(NOW);
    expect(unitOfWork.runs).toBe(1);
  });

  it('rejects a booking that does not exist', async () => {
    const { handler } = await setup();

    await expect(handler.execute(command({ bookingId: 'missing' }))).rejects.toBeInstanceOf(
      BookingNotFoundError,
    );
  });

  it('answers as if a booking of another company did not exist', async () => {
    const { handler } = await setup();
    const otherCompanyAdmin: BookingActor = {
      id: 'admin-2',
      companyId: 'company-2',
      role: 'COMPANY_ADMIN',
    };

    await expect(handler.execute(command({ actor: otherCompanyAdmin }))).rejects.toBeInstanceOf(
      BookingNotFoundError,
    );
  });

  it('passes the rules of the booking on and saves nothing', async () => {
    const { handler, bookings } = await setup();
    const colleague: BookingActor = { id: 'employee-2', companyId: 'company-1', role: 'EMPLOYEE' };

    await expect(handler.execute(command({ actor: colleague }))).rejects.toBeInstanceOf(
      BookingCancelForbiddenError,
    );
    expect((await bookings.findById('booking-1'))?.status).toBe('CONFIRMED');
  });

  it('uses the server clock to decide whether the booking has started', async () => {
    const { handler } = await setup(new Date('2026-12-01T14:00:00Z'));

    await expect(handler.execute(command())).rejects.toBeInstanceOf(BookingAlreadyStartedError);
  });
});
