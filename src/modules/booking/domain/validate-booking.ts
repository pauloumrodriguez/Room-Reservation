import { DomainError } from '../../../shared/domain/domain-error';
import { RuleViolationsError } from '../../../shared/domain/rule-violations-error';
import type { OrganizerSnapshot, RoomSnapshot, UserSnapshot } from './booking-snapshots';
import { BookingTitle } from './booking-title';
import { BookingInPastError } from './errors/booking-in-past.error';
import { InvalidGuestError } from './errors/invalid-guest.error';
import { OrganizerCannotBeGuestError } from './errors/organizer-cannot-be-guest.error';
import { RoomCapacityExceededError } from './errors/room-capacity-exceeded.error';
import { RoomInactiveError } from './errors/room-inactive.error';
import { TimeSlot } from './time-slot';

export interface BookingRulesInput {
  organizer: OrganizerSnapshot;
  room: RoomSnapshot;
  startTime: Date;
  endTime: Date;
  title: string;
  guestIds: readonly string[];
  guestCandidates: readonly UserSnapshot[];
  shouldValidateGuests: boolean;
  now: Date;
}

export interface ValidBookingData {
  slot: TimeSlot;
  title: BookingTitle;
  guestIds: readonly string[];
}

export function validateBooking(input: BookingRulesInput): ValidBookingData {
  const violations: DomainError[] = [];

  if (!input.room.isActive) {
    violations.push(new RoomInactiveError());
  }

  const slot = attempt(() => TimeSlot.create(input.startTime, input.endTime), violations);

  if (input.startTime.getTime() < toWholeSecond(input.now).getTime()) {
    violations.push(new BookingInPastError());
  }

  const guestIds = [...new Set(input.guestIds)];
  const organizerIsGuest = guestIds.includes(input.organizer.id);
  const otherGuestIds = guestIds.filter((guestId) => guestId !== input.organizer.id);

  if (input.shouldValidateGuests) {
    if (otherGuestIds.some((guestId) => !isValidGuest(guestId, input))) {
      violations.push(new InvalidGuestError());
    }

    if (organizerIsGuest) {
      violations.push(new OrganizerCannotBeGuestError());
    }
  }

  if (1 + otherGuestIds.length > input.room.capacity) {
    violations.push(new RoomCapacityExceededError());
  }

  const title = attempt(() => BookingTitle.create(input.title), violations);

  if (violations.length > 0 || slot === undefined || title === undefined) {
    throw new RuleViolationsError(violations);
  }

  return { slot, title, guestIds };
}

// docs/01, rule 5: "now" has second precision. At 14:00:00.999 it is still 14:00:00,
// so a booking that starts at 14:00:00 is not in the past yet.
function toWholeSecond(instant: Date): Date {
  return new Date(Math.floor(instant.getTime() / 1000) * 1000);
}

function isValidGuest(guestId: string, input: BookingRulesInput): boolean {
  const candidate = input.guestCandidates.find((user) => user.id === guestId);

  return (
    candidate !== undefined &&
    candidate.isActive &&
    candidate.companyId === input.organizer.companyId
  );
}

function attempt<T>(build: () => T, violations: DomainError[]): T | undefined {
  try {
    return build();
  } catch (error) {
    if (error instanceof RuleViolationsError) {
      violations.push(...error.violations);
      return undefined;
    }
    if (error instanceof DomainError) {
      violations.push(error);
      return undefined;
    }
    throw error;
  }
}
