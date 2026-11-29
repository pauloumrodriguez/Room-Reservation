import { DomainError } from '../../../shared/domain/domain-error';
import { RuleViolationsError } from '../../../shared/domain/rule-violations-error';
import { BookingTitle } from './booking-title';
import { BookingInPastError } from './errors/booking-in-past.error';
import { InvalidGuestError } from './errors/invalid-guest.error';
import { OrganizerCannotBeGuestError } from './errors/organizer-cannot-be-guest.error';
import { RoomCapacityExceededError } from './errors/room-capacity-exceeded.error';
import { RoomInactiveError } from './errors/room-inactive.error';
import { TimeSlot } from './time-slot';

export type BookingStatus = 'CONFIRMED' | 'CANCELLED';

export interface OrganizerSnapshot {
  id: string;
  companyId: string;
}

export interface RoomSnapshot {
  id: string;
  capacity: number;
  isActive: boolean;
}

export interface UserSnapshot {
  id: string;
  companyId: string;
  isActive: boolean;
}

export interface CreateBookingInput {
  id: string;
  organizer: OrganizerSnapshot;
  room: RoomSnapshot;
  title: string;
  startTime: Date;
  endTime: Date;
  guestIds: readonly string[];
  guestCandidates: readonly UserSnapshot[];
  allowGuestsToEdit: boolean;
  now: Date;
}

interface BookingProps {
  id: string;
  roomId: string;
  organizerId: string;
  companyId: string;
  title: BookingTitle;
  slot: TimeSlot;
  guestIds: readonly string[];
  allowGuestsToEdit: boolean;
  status: BookingStatus;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

export class Booking {
  private constructor(private readonly props: BookingProps) {}

  static create(input: CreateBookingInput): Booking {
    const violations: DomainError[] = [];

    if (!input.room.isActive) {
      violations.push(new RoomInactiveError());
    }

    const slot = attempt(() => TimeSlot.create(input.startTime, input.endTime), violations);

    if (input.startTime.getTime() < input.now.getTime()) {
      violations.push(new BookingInPastError());
    }

    const guestIds = [...new Set(input.guestIds)];
    const organizerIsGuest = guestIds.includes(input.organizer.id);
    const otherGuestIds = guestIds.filter((guestId) => guestId !== input.organizer.id);

    if (otherGuestIds.some((guestId) => !isValidGuest(guestId, input))) {
      violations.push(new InvalidGuestError());
    }

    if (organizerIsGuest) {
      violations.push(new OrganizerCannotBeGuestError());
    }

    if (1 + otherGuestIds.length > input.room.capacity) {
      violations.push(new RoomCapacityExceededError());
    }

    const title = attempt(() => BookingTitle.create(input.title), violations);

    if (violations.length > 0 || slot === undefined || title === undefined) {
      throw new RuleViolationsError(violations);
    }

    return new Booking({
      id: input.id,
      roomId: input.room.id,
      organizerId: input.organizer.id,
      companyId: input.organizer.companyId,
      title,
      slot,
      guestIds,
      allowGuestsToEdit: input.allowGuestsToEdit,
      status: 'CONFIRMED',
      version: 1,
      createdAt: input.now,
      updatedAt: input.now,
    });
  }

  get id(): string {
    return this.props.id;
  }

  get roomId(): string {
    return this.props.roomId;
  }

  get organizerId(): string {
    return this.props.organizerId;
  }

  get companyId(): string {
    return this.props.companyId;
  }

  get title(): BookingTitle {
    return this.props.title;
  }

  get slot(): TimeSlot {
    return this.props.slot;
  }

  get guestIds(): readonly string[] {
    return this.props.guestIds;
  }

  get allowGuestsToEdit(): boolean {
    return this.props.allowGuestsToEdit;
  }

  get status(): BookingStatus {
    return this.props.status;
  }

  get version(): number {
    return this.props.version;
  }

  get createdAt(): Date {
    return this.props.createdAt;
  }

  get updatedAt(): Date {
    return this.props.updatedAt;
  }
}

function isValidGuest(guestId: string, input: CreateBookingInput): boolean {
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
