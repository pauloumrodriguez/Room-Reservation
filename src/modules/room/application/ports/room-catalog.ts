export interface RoomView {
  id: string;
  name: string;
  capacity: number;
  isActive: boolean;
}

export interface RoomFilter {
  minCapacity?: number;
  includeInactive: boolean;
}

// The read side of rooms: answers in the shape of the API, with no aggregate. Rooms
// belong to no company, so every user reads the same catalog. The booking module has
// its own RoomReader, which only answers what a booking needs to know.
export interface RoomCatalog {
  findById(roomId: string): Promise<RoomView | undefined>;

  // Sorted by name. A floor has few rooms, so there are no pages.
  list(filter: RoomFilter): Promise<RoomView[]>;
}
