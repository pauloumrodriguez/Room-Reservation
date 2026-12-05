import { RuleViolationsError } from '../../../shared/domain/rule-violations-error';
import { type BookingRulesInput, validateBooking } from './validate-booking';

// 11:00 to 12:00 in São Paulo.
const START = new Date('2026-12-01T14:00:00Z');
const END = new Date('2026-12-01T15:00:00Z');

function inputAt(now: string): BookingRulesInput {
  return {
    organizer: { id: 'organizer-1', companyId: 'company-1' },
    room: { id: 'room-1', capacity: 8, isActive: true },
    startTime: START,
    endTime: END,
    title: 'Sprint planning',
    guestIds: [],
    guestCandidates: [],
    shouldValidateGuests: true,
    now: new Date(now),
  };
}

function violationCodesOf(action: () => unknown): string[] {
  try {
    action();
  } catch (error) {
    if (error instanceof RuleViolationsError) {
      return error.violations.map((violation) => violation.code);
    }
    throw error;
  }
  return [];
}

// docs/01, rule 5: "now" counts in whole seconds. At 14:00:00, a booking that starts
// at 14:00:00 is still valid; at 14:00:01 it is in the past.
describe('validateBooking, no past', () => {
  it('accepts a start at the current second, before the milliseconds count', () => {
    expect(violationCodesOf(() => validateBooking(inputAt('2026-12-01T14:00:00.000Z')))).toEqual(
      [],
    );
    expect(violationCodesOf(() => validateBooking(inputAt('2026-12-01T14:00:00.999Z')))).toEqual(
      [],
    );
  });

  it('refuses a start one second in the past', () => {
    expect(violationCodesOf(() => validateBooking(inputAt('2026-12-01T14:00:01.000Z')))).toEqual([
      'BOOKING_IN_PAST',
    ]);
  });
});
