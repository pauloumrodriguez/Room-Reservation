import type { CreateBookingData } from './commands/create-booking.command';
import { fingerprintOf } from './booking-fingerprint';

const request: CreateBookingData = {
  actor: { id: 'ana', companyId: 'acme', role: 'EMPLOYEE' },
  roomId: 'main',
  title: 'Sprint planning',
  startTime: new Date('2026-12-01T14:00:00Z'),
  endTime: new Date('2026-12-01T15:00:00Z'),
  guestIds: ['bruno', 'carla'],
  allowGuestsToEdit: false,
};

describe('fingerprintOf', () => {
  it('is the same for the same booking, written another way', () => {
    const sameBooking: CreateBookingData = {
      ...request,
      title: '  Sprint planning ',
      // 11:00 in Sao Paulo, sent with -03:00 instead of Z: the same instant.
      startTime: new Date('2026-12-01T11:00:00-03:00'),
      guestIds: ['carla', 'bruno', 'carla'],
    };

    expect(fingerprintOf(sameBooking)).toBe(fingerprintOf(request));
  });

  it('reads a missing guest edit flag as false, its default', () => {
    const withoutTheFlag: CreateBookingData = { ...request, allowGuestsToEdit: undefined };

    expect(fingerprintOf(withoutTheFlag)).toBe(fingerprintOf(request));
  });

  it('ignores the idempotency key itself', () => {
    expect(fingerprintOf({ ...request, idempotencyKey: 'key-1' })).toBe(fingerprintOf(request));
  });

  it.each<[string, Partial<CreateBookingData>]>([
    ['room', { roomId: 'small' }],
    ['title', { title: 'Retro' }],
    ['start', { startTime: new Date('2026-12-01T14:15:00Z') }],
    ['end', { endTime: new Date('2026-12-01T15:15:00Z') }],
    ['guests', { guestIds: ['bruno'] }],
    ['guest edit flag', { allowGuestsToEdit: true }],
  ])('changes with the %s', (_field, change) => {
    expect(fingerprintOf({ ...request, ...change })).not.toBe(fingerprintOf(request));
  });
});
