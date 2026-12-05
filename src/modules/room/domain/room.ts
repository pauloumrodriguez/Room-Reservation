import { DomainError } from '../../../shared/domain/domain-error';
import { RuleViolationsError } from '../../../shared/domain/rule-violations-error';
import { RoomHasFutureBookingsError } from './errors/room-has-future-bookings.error';
import { RoomCapacity } from './room-capacity';
import { RoomName } from './room-name';

export interface CreateRoomInput {
  id: string;
  name: string;
  capacity: number;
  now: Date;
}

// The fields of a room as a request sends them, before the rules.
export interface RoomFields {
  name?: string;
  capacity?: number;
}

export interface ValidRoomFields {
  name?: RoomName;
  capacity?: RoomCapacity;
}

export interface RoomState {
  id: string;
  name: string;
  capacity: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

// A meeting room of the building, changed only by the building admin. A room is never
// deleted: deactivating it keeps its bookings in the history. Counting the bookings
// in the way is a database matter; the room decides what the count means.
export class Room {
  private constructor(private readonly props: RoomState) {}

  static create(input: CreateRoomInput): Room {
    const { name, capacity } = Room.validate({ name: input.name, capacity: input.capacity });

    return new Room({
      id: input.id,
      name: name.value,
      capacity: capacity.value,
      isActive: true,
      createdAt: input.now,
      updatedAt: input.now,
    });
  }

  // Checks the fields that came, all at once, so a request learns every broken rule
  // in one answer. A field left out stays out.
  static validate(fields: Required<RoomFields>): Required<ValidRoomFields>;
  static validate(fields: RoomFields): ValidRoomFields;
  static validate(fields: RoomFields): ValidRoomFields {
    const violations: DomainError[] = [];
    const { name, capacity } = fields;
    const valid: ValidRoomFields = {
      name: name === undefined ? undefined : attempt(() => RoomName.create(name), violations),
      capacity:
        capacity === undefined
          ? undefined
          : attempt(() => RoomCapacity.create(capacity), violations),
    };

    if (violations.length > 0) {
      throw new RuleViolationsError(violations);
    }

    return valid;
  }

  static restore(state: RoomState): Room {
    return new Room({ ...state });
  }

  toState(): RoomState {
    return { ...this.props };
  }

  rename(name: RoomName, now: Date): void {
    this.props.name = name.value;
    this.props.updatedAt = now;
  }

  // bookingsOverCapacity: how many future bookings have more participants than the
  // new capacity. Any of them would no longer fit in the room.
  changeCapacity(capacity: RoomCapacity, bookingsOverCapacity: number, now: Date): void {
    if (bookingsOverCapacity > 0) {
      throw new RoomHasFutureBookingsError(bookingsOverCapacity, capacity.value);
    }

    this.props.capacity = capacity.value;
    this.props.updatedAt = now;
  }

  // Returns false when there was nothing to do, so a repeated call changes nothing.
  deactivate(upcomingBookings: number, now: Date): boolean {
    if (!this.props.isActive) {
      return false;
    }

    if (upcomingBookings > 0) {
      throw new RoomHasFutureBookingsError(upcomingBookings);
    }

    this.props.isActive = false;
    this.props.updatedAt = now;

    return true;
  }

  // Returns false when there was nothing to do, so a repeated call changes nothing.
  activate(now: Date): boolean {
    if (this.props.isActive) {
      return false;
    }

    this.props.isActive = true;
    this.props.updatedAt = now;

    return true;
  }

  get id(): string {
    return this.props.id;
  }

  get isActive(): boolean {
    return this.props.isActive;
  }
}

function attempt<T>(build: () => T, violations: DomainError[]): T | undefined {
  try {
    return build();
  } catch (error) {
    if (error instanceof DomainError) {
      violations.push(error);
      return undefined;
    }
    throw error;
  }
}
