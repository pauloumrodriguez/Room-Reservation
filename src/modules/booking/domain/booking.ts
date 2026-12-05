import type { BookingActor } from './booking-actor';
import type { OrganizerSnapshot, RoomSnapshot, UserSnapshot } from './booking-snapshots';
import { BookingTitle } from './booking-title';
import { BookingAlreadyCancelledError } from './errors/booking-already-cancelled.error';
import { BookingAlreadyStartedError } from './errors/booking-already-started.error';
import { BookingCancelForbiddenError } from './errors/booking-cancel-forbidden.error';
import { BookingCreateForbiddenError } from './errors/booking-create-forbidden.error';
import { BookingEditForbiddenError } from './errors/booking-edit-forbidden.error';
import { ConcurrentModificationError } from './errors/concurrent-modification.error';
import { GuestCannotChangeFieldError } from './errors/guest-cannot-change-field.error';
import { TimeSlot } from './time-slot';
import { validateBooking } from './validate-booking';

export type BookingStatus = 'CONFIRMED' | 'CANCELLED';

export interface CreateBookingInput {
  id: string;
  // Whoever creates the booking: they become its organizer.
  actor: BookingActor;
  room: RoomSnapshot;
  title: string;
  startTime: Date;
  endTime: Date;
  guestIds: readonly string[];
  guestCandidates: readonly UserSnapshot[];
  // Left out, guests may not edit: only the organizer or a company admin opens it.
  allowGuestsToEdit?: boolean;
  now: Date;
}

export interface BookingState {
  id: string;
  roomId: string;
  organizerId: string;
  companyId: string;
  title: string;
  startTime: Date;
  endTime: Date;
  guestIds: readonly string[];
  allowGuestsToEdit: boolean;
  status: BookingStatus;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface CancelBookingInput {
  actor: BookingActor;
  expectedVersion: number;
  now: Date;
}

export interface BookingChanges {
  time?: { startTime: Date; endTime: Date };
  title?: string;
  guestIds?: readonly string[];
  allowGuestsToEdit?: boolean;
}

export interface EditBookingInput {
  actor: BookingActor;
  expectedVersion: number;
  now: Date;
  room: RoomSnapshot;
  guestCandidates: readonly UserSnapshot[];
  changes: BookingChanges;
}

type EditAccess = 'FULL' | 'GUEST_ONLY' | 'NONE';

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

  // The organizer is always the user who creates the booking: there is no booking made
  // on behalf of someone else. The building admin belongs to no company and never books.
  static organizerOf(actor: BookingActor): OrganizerSnapshot {
    if (actor.role === 'BUILDING_ADMIN' || actor.companyId === null) {
      throw new BookingCreateForbiddenError();
    }

    return { id: actor.id, companyId: actor.companyId };
  }

  static create(input: CreateBookingInput): Booking {
    const organizer = Booking.organizerOf(input.actor);
    const { slot, title, guestIds } = validateBooking({
      organizer,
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
      organizerId: organizer.id,
      companyId: organizer.companyId,
      title,
      slot,
      guestIds: frozenCopyOf(guestIds),
      allowGuestsToEdit: input.allowGuestsToEdit ?? false,
      status: 'CONFIRMED',
      version: 1,
      createdAt: input.now,
      updatedAt: input.now,
    });
  }

  static restore(state: BookingState): Booking {
    return new Booking({
      id: state.id,
      roomId: state.roomId,
      organizerId: state.organizerId,
      companyId: state.companyId,
      title: BookingTitle.create(state.title),
      slot: TimeSlot.create(state.startTime, state.endTime),
      guestIds: frozenCopyOf(state.guestIds),
      allowGuestsToEdit: state.allowGuestsToEdit,
      status: state.status,
      version: state.version,
      createdAt: state.createdAt,
      updatedAt: state.updatedAt,
    });
  }

  toState(): BookingState {
    return {
      id: this.props.id,
      roomId: this.props.roomId,
      organizerId: this.props.organizerId,
      companyId: this.props.companyId,
      title: this.props.title.value,
      startTime: this.props.slot.startTime,
      endTime: this.props.slot.endTime,
      guestIds: this.props.guestIds,
      allowGuestsToEdit: this.props.allowGuestsToEdit,
      status: this.props.status,
      version: this.props.version,
      createdAt: this.props.createdAt,
      updatedAt: this.props.updatedAt,
    };
  }

  edit(input: EditBookingInput): void {
    const access = this.editAccessOf(input.actor);

    if (access === 'NONE') {
      throw new BookingEditForbiddenError();
    }

    if (access === 'GUEST_ONLY' && input.changes.allowGuestsToEdit !== undefined) {
      throw new GuestCannotChangeFieldError();
    }

    this.assertVersion(input.expectedVersion);
    this.assertStillChangeable(input.now);

    const { changes } = input;
    const { slot, title, guestIds } = validateBooking({
      organizer: { id: this.props.organizerId, companyId: this.props.companyId },
      room: input.room,
      startTime: changes.time?.startTime ?? this.props.slot.startTime,
      endTime: changes.time?.endTime ?? this.props.slot.endTime,
      title: changes.title ?? this.props.title.value,
      guestIds: changes.guestIds ?? this.props.guestIds,
      guestCandidates: input.guestCandidates,
      shouldValidateGuests: changes.guestIds !== undefined,
      now: input.now,
    });

    this.props.roomId = input.room.id;
    this.props.slot = slot;
    this.props.title = title;
    this.props.guestIds = frozenCopyOf(guestIds);
    this.props.allowGuestsToEdit = changes.allowGuestsToEdit ?? this.props.allowGuestsToEdit;
    this.touch(input.now);
  }

  cancel(input: CancelBookingInput): void {
    if (!this.hasFullAccess(input.actor)) {
      throw new BookingCancelForbiddenError();
    }

    this.assertVersion(input.expectedVersion);
    this.assertStillChangeable(input.now);

    this.props.status = 'CANCELLED';
    this.touch(input.now);
  }

  // The system cancels on its own when the organizer or the whole company leaves the
  // building. Only a booking that has not started changes: the rest is history.
  withdraw(now: Date): boolean {
    if (!this.isUpcoming(now)) {
      return false;
    }

    this.props.status = 'CANCELLED';
    this.touch(now);

    return true;
  }

  // Takes a deactivated user off the guest list. It counts as an edit, so a client
  // holding the previous version (ETag) has to read the booking again.
  removeGuest(userId: string, now: Date): boolean {
    if (!this.isUpcoming(now) || !this.props.guestIds.includes(userId)) {
      return false;
    }

    this.props.guestIds = frozenCopyOf(this.props.guestIds.filter((guestId) => guestId !== userId));
    this.touch(now);

    return true;
  }

  private isUpcoming(now: Date): boolean {
    return this.props.status === 'CONFIRMED' && now.getTime() < this.props.slot.startTime.getTime();
  }

  // Every change moves the booking to the next version, which is its ETag.
  private touch(now: Date): void {
    this.props.version += 1;
    this.props.updatedAt = now;
  }

  private editAccessOf(actor: BookingActor): EditAccess {
    if (this.hasFullAccess(actor)) {
      return 'FULL';
    }

    if (this.props.allowGuestsToEdit && this.props.guestIds.includes(actor.id)) {
      return 'GUEST_ONLY';
    }

    return 'NONE';
  }

  private hasFullAccess(actor: BookingActor): boolean {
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

// The guest list is kept as a frozen copy: whoever passed the array in, or reads it
// back, holds a different one and cannot change the booking through it.
function frozenCopyOf(ids: readonly string[]): readonly string[] {
  return Object.freeze([...ids]);
}
