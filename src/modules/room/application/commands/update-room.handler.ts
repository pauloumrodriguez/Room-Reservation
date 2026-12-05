import type { Clock } from '../../../../shared/application/clock';
import type { UnitOfWork } from '../../../../shared/application/unit-of-work';
import { Room } from '../../domain/room';
import type { RoomRepository } from '../../domain/room.repository';
import { lockRoom } from '../lock-room';
import type { UpcomingRoomBookings } from '../ports/upcoming-room-bookings';
import type { UpdateRoomCommand } from './update-room.command';

// The room stays locked from the read to the save, and the bookings above the new
// capacity are counted inside that lock. Name and capacity change together, or not at all.
export class UpdateRoomHandler {
  constructor(
    private readonly unitOfWork: UnitOfWork,
    private readonly rooms: RoomRepository,
    private readonly bookings: UpcomingRoomBookings,
    private readonly clock: Clock,
  ) {}

  async execute(command: UpdateRoomCommand): Promise<void> {
    const { roomId } = command.data;
    // The rules of the fields need no database: a broken field is refused before any
    // lock or count, with every broken rule in the same answer.
    const { name, capacity } = Room.validate(command.data);
    const now = this.clock.now();

    await this.unitOfWork.run(async () => {
      const room = await lockRoom(this.rooms, roomId);

      if (capacity !== undefined) {
        const overCapacity = await this.bookings.countOverCapacity(roomId, capacity.value, now);
        room.changeCapacity(capacity, overCapacity, now);
      }

      if (name !== undefined) {
        room.rename(name, now);
      }

      await this.rooms.save(room);
    });
  }
}
