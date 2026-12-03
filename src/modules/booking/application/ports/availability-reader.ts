export interface GridRoom {
  id: string;
  name: string;
  capacity: number;
  isActive: boolean;
}

export interface BookingSummary {
  id: string;
  title: string;
  organizer: { id: string; name: string };
  // The guests only: the organizer is not counted.
  guestCount: number;
}

export interface OccupiedInterval {
  roomId: string;
  startTime: Date;
  endTime: Date;
  // null for every booking outside the company the details were asked for.
  booking: BookingSummary | null;
}

// The read side of the occupancy grid. It reads the bookings of every company, so the
// summary of a booking must only ever come back for detailsCompanyId.
export interface AvailabilityReader {
  findRoom(roomId: string): Promise<GridRoom | undefined>;

  // Sorted by name.
  listActiveRooms(): Promise<GridRoom[]>;

  // CONFIRMED bookings of the rooms that overlap [from, to), sorted by start time.
  findOccupancy(
    roomIds: readonly string[],
    from: Date,
    to: Date,
    detailsCompanyId: string | null,
  ): Promise<OccupiedInterval[]>;
}
