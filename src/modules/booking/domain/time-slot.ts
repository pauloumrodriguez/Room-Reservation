import { DomainError } from '../../../shared/domain/domain-error';
import { RuleViolationsError } from '../../../shared/domain/rule-violations-error';
import { toLocalParts } from './building-time';
import { BookingTooShortError } from './errors/booking-too-short.error';
import { InvalidTimeGranularityError } from './errors/invalid-time-granularity.error';
import { OutsideBusinessHoursError } from './errors/outside-business-hours.error';

const OPENING_MINUTE = 8 * 60;
const CLOSING_MINUTE = 23 * 60;
const GRID_MINUTES = 15;
const MINIMUM_DURATION_MS = 30 * 60 * 1000;

export class TimeSlot {
  private constructor(
    readonly startTime: Date,
    readonly endTime: Date,
  ) {}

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
    return (
      this.startTime.getTime() < other.endTime.getTime() &&
      this.endTime.getTime() > other.startTime.getTime()
    );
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
    minute % GRID_MINUTES === 0 &&
    instant.getUTCSeconds() === 0 &&
    instant.getUTCMilliseconds() === 0
  );
}
