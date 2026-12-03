// Counts the future CONFIRMED bookings of a room, of every company. Only numbers come
// back: the room module never sees whose bookings they are.
export interface UpcomingRoomBookings {
  countUpcoming(roomId: string, after: Date): Promise<number>;

  // Bookings whose participants (the organizer and the guests) exceed the capacity.
  countOverCapacity(roomId: string, capacity: number, after: Date): Promise<number>;
}
