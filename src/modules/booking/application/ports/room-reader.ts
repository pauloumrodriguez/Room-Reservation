import type { RoomSnapshot } from '../../domain/booking-snapshots';

export interface RoomReader {
  findById(roomId: string): Promise<RoomSnapshot | undefined>;
}
