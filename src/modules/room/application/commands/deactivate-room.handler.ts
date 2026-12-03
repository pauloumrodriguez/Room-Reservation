import type { Clock } from '../../../../shared/application/clock';
import type { UnitOfWork } from '../../../../shared/application/unit-of-work';
import type { RoomRepository } from '../../domain/room.repository';
import { lockRoom } from '../lock-room';
import type { UpcomingRoomBookings } from '../ports/upcoming-room-bookings';
import type { DeactivateRoomCommand } from './deactivate-room.command';

// The room stays locked from the read to the save, and the future bookings are counted
// inside that lock. A room that is already inactive is left as it is.
export class DeactivateRoomHandler {
  constructor(
    private readonly unitOfWork: UnitOfWork,
    private readonly rooms: RoomRepository,
    private readonly bookings: UpcomingRoomBookings,
    private readonly clock: Clock,
  ) {}

  async execute(command: DeactivateRoomCommand): Promise<void> {
    const { roomId } = command.data;
    const now = this.clock.now();

    await this.unitOfWork.run(async () => {
      const room = await lockRoom(this.rooms, roomId);

      const upcoming = await this.bookings.countUpcoming(roomId, now);

      if (room.deactivate(upcoming, now)) {
        await this.rooms.save(room);
      }
    });
  }
}
