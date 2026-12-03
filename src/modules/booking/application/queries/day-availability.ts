import type { BookingSummary } from '../ports/availability-reader';

// The occupancy grid of one day, in the shape of GET /availability (docs/03, 4.4).
// The client works out the free slots from the business hours, the slot size and
// the occupied intervals.
export interface DayAvailability {
  date: string;
  timezone: string;
  businessHours: { opensAt: string; closesAt: string };
  slotMinutes: number;
  rooms: RoomAvailability[];
}

export interface RoomAvailability {
  roomId: string;
  name: string;
  capacity: number;
  occupied: OccupiedSlot[];
}

export interface OccupiedSlot {
  startTime: Date;
  endTime: Date;
  availability: 'OCCUPIED';
  booking: BookingSummary | null;
}
