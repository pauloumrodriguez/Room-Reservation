import type { BookingActor } from './booking-actor';
import type { OrganizerSnapshot, RoomSnapshot, UserSnapshot } from './booking-snapshots';
import type { BookingTitle } from './booking-title';
import { BookingAlreadyCancelledError } from './errors/booking-already-cancelled.error';
import { BookingAlreadyStartedError } from './errors/booking-already-started.error';
import { BookingCancelForbiddenError } from './errors/booking-cancel-forbidden.error';
import { ConcurrentModificationError } from './errors/concurrent-modification.error';
import type { TimeSlot } from './time-slot';
import { validateBooking } from './validate-booking';

export type BookingStatus = 'CONFIRMED' | 'CANCELLED';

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

export interface CancelBookingInput {
  actor: BookingActor;
  expectedVersion: number;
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
    const { slot, title, guestIds } = validateBooking({
      organizer: input.organizer,
      room: input.room,
      startTime: input.startTime,
      endTime: input.endTime,
      title: input.title,
      guestIds: input.guestIds,
      guestCandidates: input.guestCandidates,
      shouldValidateGuests: true,
      now: input.now,
    });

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

  cancel(input: CancelBookingInput): void {
    if (!this.canBeCancelledBy(input.actor)) {
      throw new BookingCancelForbiddenError();
    }

    this.assertVersion(input.expectedVersion);
    this.assertStillChangeable(input.now);

    this.props.status = 'CANCELLED';
    this.props.version += 1;
    this.props.updatedAt = input.now;
  }

  private canBeCancelledBy(actor: BookingActor): boolean {
    const isOrganizer = actor.id === this.props.organizerId;
    const isAdminOfTheCompany =
      actor.role === 'COMPANY_ADMIN' && actor.companyId === this.props.companyId;

    return isOrganizer || isAdminOfTheCompany;
  }

  private assertVersion(expectedVersion: number): void {
    if (expectedVersion !== this.props.version) {
      throw new ConcurrentModificationError();
    }
  }

  private assertStillChangeable(now: Date): void {
    if (this.props.status === 'CANCELLED') {
      throw new BookingAlreadyCancelledError();
    }

    if (now.getTime() >= this.props.slot.startTime.getTime()) {
      throw new BookingAlreadyStartedError();
    }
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
