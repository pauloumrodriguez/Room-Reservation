import { RuleViolationsError } from '../../../shared/domain/rule-violations-error';
import { TimeSlot } from './time-slot';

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

describe('TimeSlot', () => {
  it('creates a slot from a valid start and end', () => {
    const startTime = new Date('2026-12-01T14:00:00Z');
    const endTime = new Date('2026-12-01T15:00:00Z');

    const slot = TimeSlot.create(startTime, endTime);

    expect(slot.startTime).toEqual(startTime);
    expect(slot.endTime).toEqual(endTime);
  });

  describe('building hours', () => {
    it('rejects a slot that starts before the building opens', () => {
      // 07:00 to 08:00 in Sao Paulo
      const startTime = new Date('2026-12-01T10:00:00Z');
      const endTime = new Date('2026-12-01T11:00:00Z');

      const codes = violationCodesOf(() => TimeSlot.create(startTime, endTime));

      expect(codes).toEqual(['OUTSIDE_BUSINESS_HOURS']);
    });

    it('rejects a slot that ends after the building closes', () => {
      // 22:30 to 23:30 in Sao Paulo
      const startTime = new Date('2026-12-02T01:30:00Z');
      const endTime = new Date('2026-12-02T02:30:00Z');

      const codes = violationCodesOf(() => TimeSlot.create(startTime, endTime));

      expect(codes).toEqual(['OUTSIDE_BUSINESS_HOURS']);
    });

    it('rejects a slot that crosses midnight', () => {
      // 22:00 on day 1 to 00:30 on day 2 in Sao Paulo
      const startTime = new Date('2026-12-02T01:00:00Z');
      const endTime = new Date('2026-12-02T03:30:00Z');

      const codes = violationCodesOf(() => TimeSlot.create(startTime, endTime));

      expect(codes).toEqual(['OUTSIDE_BUSINESS_HOURS']);
    });

    it('accepts a slot from exactly opening to exactly closing time', () => {
      // 08:00 to 23:00 in Sao Paulo
      const startTime = new Date('2026-12-01T11:00:00Z');
      const endTime = new Date('2026-12-02T02:00:00Z');

      const codes = violationCodesOf(() => TimeSlot.create(startTime, endTime));

      expect(codes).toEqual([]);
    });

    it('uses the local day, not the UTC day', () => {
      // 22:00 to 23:00 in Sao Paulo, already the next day in UTC
      const startTime = new Date('2026-12-02T01:00:00Z');
      const endTime = new Date('2026-12-02T02:00:00Z');

      const codes = violationCodesOf(() => TimeSlot.create(startTime, endTime));

      expect(codes).toEqual([]);
    });
  });

  describe('time grid', () => {
    it('rejects a start that is not a multiple of 15 minutes', () => {
      // 11:10 to 12:00 in Sao Paulo
      const startTime = new Date('2026-12-01T14:10:00Z');
      const endTime = new Date('2026-12-01T15:00:00Z');

      const codes = violationCodesOf(() => TimeSlot.create(startTime, endTime));

      expect(codes).toEqual(['INVALID_TIME_GRANULARITY']);
    });

    it('rejects an end that is not a multiple of 15 minutes', () => {
      // 11:00 to 12:10 in Sao Paulo
      const startTime = new Date('2026-12-01T14:00:00Z');
      const endTime = new Date('2026-12-01T15:10:00Z');

      const codes = violationCodesOf(() => TimeSlot.create(startTime, endTime));

      expect(codes).toEqual(['INVALID_TIME_GRANULARITY']);
    });

    it('rejects times with seconds', () => {
      const startTime = new Date('2026-12-01T14:00:30Z');
      const endTime = new Date('2026-12-01T15:00:00Z');

      const codes = violationCodesOf(() => TimeSlot.create(startTime, endTime));

      expect(codes).toEqual(['INVALID_TIME_GRANULARITY']);
    });

    it('accepts start and end on 15-minute marks', () => {
      // 11:15 to 12:45 in Sao Paulo
      const startTime = new Date('2026-12-01T14:15:00Z');
      const endTime = new Date('2026-12-01T15:45:00Z');

      const codes = violationCodesOf(() => TimeSlot.create(startTime, endTime));

      expect(codes).toEqual([]);
    });
  });

  describe('minimum duration', () => {
    it('rejects a slot shorter than 30 minutes', () => {
      const startTime = new Date('2026-12-01T14:00:00Z');
      const endTime = new Date('2026-12-01T14:15:00Z');

      const codes = violationCodesOf(() => TimeSlot.create(startTime, endTime));

      expect(codes).toEqual(['BOOKING_TOO_SHORT']);
    });

    it('accepts a slot of exactly 30 minutes', () => {
      const startTime = new Date('2026-12-01T14:00:00Z');
      const endTime = new Date('2026-12-01T14:30:00Z');

      const codes = violationCodesOf(() => TimeSlot.create(startTime, endTime));

      expect(codes).toEqual([]);
    });

    it('rejects a slot that ends before it starts', () => {
      const startTime = new Date('2026-12-01T15:00:00Z');
      const endTime = new Date('2026-12-01T14:00:00Z');

      const codes = violationCodesOf(() => TimeSlot.create(startTime, endTime));

      expect(codes).toEqual(['BOOKING_TOO_SHORT']);
    });
  });

  it('reports all violations at once', () => {
    // 07:10 to 07:20 in Sao Paulo: before opening, off the grid and too short
    const startTime = new Date('2026-12-01T10:10:00Z');
    const endTime = new Date('2026-12-01T10:20:00Z');

    const codes = violationCodesOf(() => TimeSlot.create(startTime, endTime));

    expect(codes).toEqual([
      'OUTSIDE_BUSINESS_HOURS',
      'INVALID_TIME_GRANULARITY',
      'BOOKING_TOO_SHORT',
    ]);
  });

  describe('overlaps', () => {
    function slotBetween(start: string, end: string): TimeSlot {
      return TimeSlot.create(
        new Date(`2026-12-01T${start}:00Z`),
        new Date(`2026-12-01T${end}:00Z`),
      );
    }

    it('overlaps a slot that starts inside it', () => {
      const slot = slotBetween('14:00', '15:00');
      const other = slotBetween('14:30', '15:30');

      expect(slot.overlaps(other)).toBe(true);
      expect(other.overlaps(slot)).toBe(true);
    });

    it('overlaps a slot that is fully contained in it', () => {
      const slot = slotBetween('14:00', '17:00');
      const other = slotBetween('15:00', '16:00');

      expect(slot.overlaps(other)).toBe(true);
      expect(other.overlaps(slot)).toBe(true);
    });

    it('overlaps an identical slot', () => {
      const slot = slotBetween('14:00', '15:00');
      const other = slotBetween('14:00', '15:00');

      expect(slot.overlaps(other)).toBe(true);
    });

    it('does not overlap a slot that starts exactly when it ends', () => {
      const slot = slotBetween('14:00', '15:00');
      const other = slotBetween('15:00', '16:00');

      expect(slot.overlaps(other)).toBe(false);
      expect(other.overlaps(slot)).toBe(false);
    });

    it('does not overlap a slot that is far apart', () => {
      const slot = slotBetween('14:00', '15:00');
      const other = slotBetween('17:00', '18:00');

      expect(slot.overlaps(other)).toBe(false);
      expect(other.overlaps(slot)).toBe(false);
    });
  });
});
