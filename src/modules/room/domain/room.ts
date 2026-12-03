import { RoomHasFutureBookingsError } from './errors/room-has-future-bookings.error';

export interface CreateRoomInput {
  id: string;
  name: string;
  capacity: number;
  now: Date;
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
    return new Room({
      id: input.id,
      name: input.name.trim(),
      capacity: input.capacity,
      isActive: true,
      createdAt: input.now,
      updatedAt: input.now,
    });
  }

  static restore(state: RoomState): Room {
    return new Room({ ...state });
  }

  toState(): RoomState {
    return { ...this.props };
  }

  rename(name: string, now: Date): void {
    this.props.name = name.trim();
    this.props.updatedAt = now;
  }

  // bookingsOverCapacity: how many future bookings have more participants than the
  // new capacity. Any of them would no longer fit in the room.
  changeCapacity(capacity: number, bookingsOverCapacity: number, now: Date): void {
    if (bookingsOverCapacity > 0) {
      throw new RoomHasFutureBookingsError(bookingsOverCapacity, capacity);
    }

    this.props.capacity = capacity;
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
