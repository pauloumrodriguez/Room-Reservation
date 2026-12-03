import type { UpcomingRoomBookings } from '../application/ports/upcoming-room-bookings';
import { Room } from '../domain/room';

// Test data and fakes shared by the room handler tests. tsconfig.build.json keeps the
// testing folders out of the build.
export const CREATED_AT = new Date('2026-11-30T12:00:00Z');
export const NOW = new Date('2026-12-01T12:00:00Z');

export function room(id: string, name: string, capacity = 8): Room {
  return Room.create({ id, name, capacity, now: CREATED_AT });
}

export function inactiveRoom(id: string, name: string, capacity = 8): Room {
  const inactive = room(id, name, capacity);
  inactive.deactivate(0, CREATED_AT);

  return inactive;
}

// Answers with the counts the test sets, and remembers each question.
export class StubUpcomingRoomBookings implements UpcomingRoomBookings {
  upcoming = 0;
  overCapacity = 0;
  readonly calls: string[] = [];

  countUpcoming(roomId: string, after: Date): Promise<number> {
    this.calls.push(`upcoming in ${roomId} after ${after.toISOString()}`);

    return Promise.resolve(this.upcoming);
  }

  countOverCapacity(roomId: string, capacity: number, after: Date): Promise<number> {
    this.calls.push(`over ${String(capacity)} in ${roomId} after ${after.toISOString()}`);

    return Promise.resolve(this.overCapacity);
  }
}
