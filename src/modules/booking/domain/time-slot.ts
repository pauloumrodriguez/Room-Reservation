import { DomainError } from '../../../shared/domain/domain-error';
import { RuleViolationsError } from '../../../shared/domain/rule-violations-error';
import { toLocalParts } from './building-time';
import { CLOSING_MINUTE, OPENING_MINUTE, SLOT_MINUTES } from './business-hours';
import { BookingTooShortError } from './errors/booking-too-short.error';
import { InvalidTimeGranularityError } from './errors/invalid-time-granularity.error';
import { OutsideBusinessHoursError } from './errors/outside-business-hours.error';

const MINIMUM_DURATION_MS = 30 * 60 * 1000;

// Date is mutable, so the slot keeps its own copies and hands out new ones: a time
// that passed the rules cannot be changed from outside.
export class TimeSlot {
  private readonly start: Date;
  private readonly end: Date;

  private constructor(startTime: Date, endTime: Date) {
    this.start = new Date(startTime);
    this.end = new Date(endTime);
  }

  get startTime(): Date {
    return new Date(this.start);
  }

  get endTime(): Date {
    return new Date(this.end);
  }

  static create(startTime: Date, endTime: Date): TimeSlot {
    const violations: DomainError[] = [];

    if (!isWithinBuildingHours(startTime, endTime)) {
      violations.push(new OutsideBusinessHoursError());
    }

    if (!isOnTimeGrid(startTime) || !isOnTimeGrid(endTime)) {
      violations.push(new InvalidTimeGranularityError());
    }

    if (endTime.getTime() - startTime.getTime() < MINIMUM_DURATION_MS) {
      violations.push(new BookingTooShortError());
    }

    if (violations.length > 0) {
      throw new RuleViolationsError(violations);
    }

    return new TimeSlot(startTime, endTime);
  }

  overlaps(other: TimeSlot): boolean {
    return this.start.getTime() < other.end.getTime() && this.end.getTime() > other.start.getTime();
  }
}

function isWithinBuildingHours(startTime: Date, endTime: Date): boolean {
  const start = toLocalParts(startTime);
  const end = toLocalParts(endTime);

  const sameLocalDay =
    start.year === end.year && start.month === end.month && start.day === end.day;
  const startMinute = start.hour * 60 + start.minute;
  const endMinute = end.hour * 60 + end.minute;

  return sameLocalDay && startMinute >= OPENING_MINUTE && endMinute <= CLOSING_MINUTE;
}

function isOnTimeGrid(instant: Date): boolean {
  const { minute } = toLocalParts(instant);

  return (
    minute % SLOT_MINUTES === 0 &&
    instant.getUTCSeconds() === 0 &&
    instant.getUTCMilliseconds() === 0
  );
}
